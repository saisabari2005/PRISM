# PRISM Interview Agent - ECS Fargate Deployment Script
# ------------------------------------------------------
#
# Default behavior (just run .\deploy.ps1):
# - Build Docker image
# - Push to ECR
# - Register a new ECS task definition revision from current service config
# - Update ECS service with force new deployment
#
# Notes:
# - GROQ_API_KEY is stored as a plain container environment variable.
# - This script does NOT use Secrets Manager for GROQ.

param(
	[string]$AWS_REGION = "ap-south-1",
	[string]$AWS_ACCOUNT_ID = "762313886437",
	[string]$REPO_NAME = "prism-interview-agent",
	[string]$IMAGE_TAG = "latest",

	[string]$ClusterName = "prism-interview-cluster",
	[string]$ServiceName = "prism-interview-agent-service",
	[string]$TaskFamily = "prism-interview-agent",
	[string]$ContainerName = "prism-interview-agent",

	# Optional overrides. If omitted, current ECS task-definition values are reused.
	[string]$ExecutionRoleArn = "",
	[string]$TaskRoleArn = "",
	[string]$TaskCpu = "",
	[string]$TaskMemory = "",

	[string]$LivekitUrl = "",
	[string]$LivekitApiKey = "",
	[string]$LivekitApiSecret = "",
	[string]$AgentName = "",
	[string]$PostgresDsn = "",
	[string]$GroqApiKey = "",
	[string]$DeepgramApiKey = "",
	[string]$BeyApiKey = "",
	[string]$BeyAvatarId = "",
	[string]$BeyApiSecret = "",

	[switch]$RegisterTaskDefinition,
	[switch]$UpdateService,
	[switch]$PushOnly,
	[switch]$NoWait
)

$ErrorActionPreference = "Stop"

function Write-Section {
	param([string]$Text)
	Write-Host "`n--- $Text ---" -ForegroundColor Cyan
}

function Require-Value {
	param(
		[string]$Name,
		[string]$Value
	)
	if ([string]::IsNullOrWhiteSpace($Value)) {
		throw "Missing required value: $Name"
	}
}

function Test-CommandExists {
	param([string]$CommandName)
	if (-not (Get-Command $CommandName -ErrorAction SilentlyContinue)) {
		throw "Required command not found: $CommandName"
	}
}

function Invoke-AwsCommand {
	param([string[]]$Arguments)

	$rawOutput = @()
	$exitCode = 1
	$oldErrorActionPreference = $ErrorActionPreference

	try {
		# Keep stderr non-terminating and capture all output for error handling.
		$ErrorActionPreference = "Continue"
		$rawOutput = & aws @Arguments 2>&1
		$exitCode = $LASTEXITCODE
	}
	finally {
		$ErrorActionPreference = $oldErrorActionPreference
	}

	[PSCustomObject]@{
		ExitCode = $exitCode
		Output = ($rawOutput | Out-String).Trim()
	}
}

function Get-ContainerByName {
	param(
		[object[]]$ContainerDefinitions,
		[string]$Name
	)

	$found = $ContainerDefinitions | Where-Object { $_.name -eq $Name } | Select-Object -First 1
	if ($null -ne $found) {
		return $found
	}

	if ($ContainerDefinitions.Count -gt 0) {
		return $ContainerDefinitions[0]
	}

	return $null
}

function Get-ContainerEnvVar {
	param(
		[object]$Container,
		[string]$Name
	)

	if ($null -eq $Container -or $null -eq $Container.environment) {
		return ""
	}

	$entry = $Container.environment | Where-Object { $_.name -eq $Name } | Select-Object -First 1
	if ($null -eq $entry) {
		return ""
	}

	return "$($entry.value)"
}

function Get-ContainerSecretValueFrom {
	param(
		[object]$Container,
		[string]$Name
	)

	if ($null -eq $Container -or $null -eq $Container.secrets) {
		return ""
	}

	$entry = $Container.secrets | Where-Object { $_.name -eq $Name } | Select-Object -First 1
	if ($null -eq $entry) {
		return ""
	}

	return "$($entry.valueFrom)"
}

function Set-ContainerEnvVar {
	param(
		[object]$Container,
		[string]$Name,
		[string]$Value
	)

	if ($null -eq $Container.environment) {
		$Container | Add-Member -NotePropertyName environment -NotePropertyValue @() -Force
	}

	$entry = $Container.environment | Where-Object { $_.name -eq $Name } | Select-Object -First 1
	if ($null -ne $entry) {
		$entry.value = $Value
	}
	else {
		$Container.environment += [PSCustomObject]@{ name = $Name; value = $Value }
	}
}

function Remove-ContainerSecretByName {
	param(
		[object]$Container,
		[string]$Name
	)

	if ($null -eq $Container.secrets) {
		return
	}

	$filtered = @($Container.secrets | Where-Object { $_.name -ne $Name })
	if ($filtered.Count -gt 0) {
		$Container.secrets = $filtered
	}
	else {
		$Container.PSObject.Properties.Remove("secrets")
	}
}

function Get-TaskDefinitionObject {
	param(
		[string]$TaskDefinitionArn,
		[string]$Region
	)

	$result = Invoke-AwsCommand -Arguments @("--no-cli-pager", "ecs", "describe-task-definition", "--task-definition", $TaskDefinitionArn, "--region", $Region)
	if ($result.ExitCode -ne 0) {
		throw "Failed to describe task definition $TaskDefinitionArn`n$($result.Output)"
	}

	$json = $result.Output | ConvertFrom-Json
	return $json.taskDefinition
}

function Resolve-SecretStringFromReference {
	param(
		[string]$SecretReference,
		[string]$Region
	)

	if ([string]::IsNullOrWhiteSpace($SecretReference)) {
		return ""
	}

	# ECS may store valueFrom as full ARN plus optional json-key/stage/version suffix.
	$secretId = $SecretReference
	$jsonKey = ""

	if ($SecretReference -match "^arn:aws:secretsmanager:") {
		$parts = $SecretReference -split ":"
		if ($parts.Length -gt 6 -and $parts[5] -eq "secret") {
			$secretId = ($parts[0..6] -join ":")
			if ($parts.Length -gt 7) {
				$jsonKey = "$($parts[7])"
			}
		}
	}

	$result = Invoke-AwsCommand -Arguments @("--no-cli-pager", "secretsmanager", "get-secret-value", "--secret-id", $secretId, "--region", $Region)
	if ($result.ExitCode -ne 0) {
		Write-Host "Warning: unable to read secret value from $secretId" -ForegroundColor Yellow
		return ""
	}

	try {
		$secretJson = $result.Output | ConvertFrom-Json
		$secretString = "$($secretJson.SecretString)"

		if ([string]::IsNullOrWhiteSpace($secretString)) {
			return ""
		}

		if (-not [string]::IsNullOrWhiteSpace($jsonKey)) {
			try {
				$secretObj = $secretString | ConvertFrom-Json
				if ($null -ne $secretObj.PSObject.Properties[$jsonKey]) {
					return "$($secretObj.$jsonKey)"
				}
			}
			catch {
				# If JSON parsing fails, fall through to raw string.
			}
		}

		return $secretString
	}
	catch {
		return ""
	}
}

function Resolve-EnvFromServiceDeployments {
	param(
		[object]$Service,
		[string]$VarName,
		[string]$Region,
		[string]$ContainerNameHint
	)

	foreach ($dep in @($Service.deployments)) {
		if ([string]::IsNullOrWhiteSpace($dep.taskDefinition)) {
			continue
		}

		try {
			$taskDef = Get-TaskDefinitionObject -TaskDefinitionArn $dep.taskDefinition -Region $Region
			$containers = @($taskDef.containerDefinitions)
			$container = Get-ContainerByName -ContainerDefinitions $containers -Name $ContainerNameHint
			if ($null -eq $container) {
				continue
			}

			$val = Get-ContainerEnvVar -Container $container -Name $VarName
			if (-not [string]::IsNullOrWhiteSpace($val)) {
				return $val
			}
		}
		catch {
			# Ignore one failed lookup and continue.
		}
	}

	return ""
}

function Resolve-EnvFromTaskFamilyHistory {
	param(
		[string]$TaskFamilyName,
		[string]$VarName,
		[string]$Region,
		[string]$ContainerNameHint,
		[int]$MaxTaskDefs = 20
	)

	if ([string]::IsNullOrWhiteSpace($TaskFamilyName)) {
		return ""
	}

	$listResult = Invoke-AwsCommand -Arguments @("--no-cli-pager", "ecs", "list-task-definitions", "--family-prefix", $TaskFamilyName, "--sort", "DESC", "--region", $Region)
	if ($listResult.ExitCode -ne 0) {
		return ""
	}

	try {
		$listJson = $listResult.Output | ConvertFrom-Json
		$arns = @($listJson.taskDefinitionArns)
	}
	catch {
		return ""
	}

	if ($arns.Count -eq 0) {
		return ""
	}

	$scanArns = $arns | Select-Object -First $MaxTaskDefs
	foreach ($arn in $scanArns) {
		try {
			$taskDef = Get-TaskDefinitionObject -TaskDefinitionArn $arn -Region $Region
			$containers = @($taskDef.containerDefinitions)
			$container = Get-ContainerByName -ContainerDefinitions $containers -Name $ContainerNameHint
			if ($null -eq $container) {
				continue
			}

			$val = Get-ContainerEnvVar -Container $container -Name $VarName
			if (-not [string]::IsNullOrWhiteSpace($val)) {
				return $val
			}
		}
		catch {
			# Ignore one failed lookup and continue.
		}
	}

	return ""
}

function Resolve-SecretReferenceFromServiceDeployments {
	param(
		[object]$Service,
		[string]$VarName,
		[string]$Region,
		[string]$ContainerNameHint
	)

	foreach ($dep in @($Service.deployments)) {
		if ([string]::IsNullOrWhiteSpace($dep.taskDefinition)) {
			continue
		}

		try {
			$taskDef = Get-TaskDefinitionObject -TaskDefinitionArn $dep.taskDefinition -Region $Region
			$containers = @($taskDef.containerDefinitions)
			$container = Get-ContainerByName -ContainerDefinitions $containers -Name $ContainerNameHint
			if ($null -eq $container) {
				continue
			}

			$valueFrom = Get-ContainerSecretValueFrom -Container $container -Name $VarName
			if (-not [string]::IsNullOrWhiteSpace($valueFrom)) {
				return $valueFrom
			}
		}
		catch {
			# Ignore one failed lookup and continue.
		}
	}

	return ""
}

function Resolve-SecretReferenceFromTaskFamilyHistory {
	param(
		[string]$TaskFamilyName,
		[string]$VarName,
		[string]$Region,
		[string]$ContainerNameHint,
		[int]$MaxTaskDefs = 20
	)

	if ([string]::IsNullOrWhiteSpace($TaskFamilyName)) {
		return ""
	}

	$listResult = Invoke-AwsCommand -Arguments @("--no-cli-pager", "ecs", "list-task-definitions", "--family-prefix", $TaskFamilyName, "--sort", "DESC", "--region", $Region)
	if ($listResult.ExitCode -ne 0) {
		return ""
	}

	try {
		$listJson = $listResult.Output | ConvertFrom-Json
		$arns = @($listJson.taskDefinitionArns)
	}
	catch {
		return ""
	}

	if ($arns.Count -eq 0) {
		return ""
	}

	$scanArns = $arns | Select-Object -First $MaxTaskDefs
	foreach ($arn in $scanArns) {
		try {
			$taskDef = Get-TaskDefinitionObject -TaskDefinitionArn $arn -Region $Region
			$containers = @($taskDef.containerDefinitions)
			$container = Get-ContainerByName -ContainerDefinitions $containers -Name $ContainerNameHint
			if ($null -eq $container) {
				continue
			}

			$valueFrom = Get-ContainerSecretValueFrom -Container $container -Name $VarName
			if (-not [string]::IsNullOrWhiteSpace($valueFrom)) {
				return $valueFrom
			}
		}
		catch {
			# Ignore one failed lookup and continue.
		}
	}

	return ""
}

Test-CommandExists "docker"
Test-CommandExists "aws"

$FULL_REPO_URL = "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO_NAME"
$IMAGE_URI = "${FULL_REPO_URL}:$IMAGE_TAG"
$TASKDEF_PATH = Join-Path $env:TEMP "prism-interview-agent-taskdef.generated.json"

# Default mode: one-command end-to-end deployment.
if (-not $PushOnly -and -not $RegisterTaskDefinition -and -not $UpdateService) {
	$RegisterTaskDefinition = $true
	$UpdateService = $true
}

# Updating service always needs a task definition revision.
if ($UpdateService -and -not $RegisterTaskDefinition) {
	$RegisterTaskDefinition = $true
}

Write-Section "1. Building Docker Image"
docker build --provenance=false -t $REPO_NAME .
if ($LASTEXITCODE -ne 0) {
	throw "Docker build failed"
}

Write-Section "2. Creating ECR Repository (if not exists)"
$createRepo = Invoke-AwsCommand -Arguments @("--no-cli-pager", "ecr", "create-repository", "--repository-name", $REPO_NAME, "--region", $AWS_REGION)
if ($createRepo.ExitCode -eq 0) {
	Write-Host "ECR repository created." -ForegroundColor Green
}
elseif ($createRepo.Output -match "RepositoryAlreadyExistsException") {
	Write-Host "ECR repository already exists." -ForegroundColor Yellow
}
else {
	throw "ECR repository setup failed.`n$($createRepo.Output)"
}

Write-Section "3. Authenticating Docker to ECR"
aws --no-cli-pager ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"
if ($LASTEXITCODE -ne 0) {
	throw "Docker login to ECR failed"
}

Write-Section "4. Tagging Image"
docker tag "$($REPO_NAME):$IMAGE_TAG" $IMAGE_URI
if ($LASTEXITCODE -ne 0) {
	throw "Docker tag failed"
}

Write-Section "5. Pushing Image to ECR"
docker push $IMAGE_URI
if ($LASTEXITCODE -ne 0) {
	throw "Docker push failed"
}

if ($PushOnly) {
	Write-Host "`n--- DONE! ---" -ForegroundColor Green
	Write-Host "Image pushed to ECR: $IMAGE_URI"
	return
}

$registeredTaskArn = ""

if ($RegisterTaskDefinition -or $UpdateService) {
	Write-Section "6. Registering ECS Task Definition (Plain Env Vars)"

	Require-Value "ClusterName" $ClusterName
	Require-Value "ServiceName" $ServiceName

	$svcResult = Invoke-AwsCommand -Arguments @("--no-cli-pager", "ecs", "describe-services", "--cluster", $ClusterName, "--services", $ServiceName, "--region", $AWS_REGION)
	if ($svcResult.ExitCode -ne 0) {
		throw "Failed to describe ECS service $ServiceName in cluster $ClusterName.`n$($svcResult.Output)"
	}

	$svcJson = $svcResult.Output | ConvertFrom-Json
	if ($svcJson.failures.Count -gt 0 -or $svcJson.services.Count -eq 0) {
		throw "ECS service not found or inaccessible: cluster=$ClusterName service=$ServiceName"
	}

	$service = $svcJson.services[0]
	$deployments = @($service.deployments)

	$baseDeployment = $deployments | Where-Object { $_.rolloutState -eq "COMPLETED" -and $_.runningCount -gt 0 } | Select-Object -First 1
	if ($null -eq $baseDeployment) {
		$baseDeployment = $deployments | Where-Object { $_.runningCount -gt 0 } | Select-Object -First 1
	}
	if ($null -eq $baseDeployment) {
		$baseDeployment = $deployments | Select-Object -First 1
	}

	$baseTaskDefArn = ""
	if ($null -ne $baseDeployment -and -not [string]::IsNullOrWhiteSpace($baseDeployment.taskDefinition)) {
		$baseTaskDefArn = $baseDeployment.taskDefinition
	}
	else {
		$baseTaskDefArn = $service.taskDefinition
	}

	Require-Value "BaseTaskDefinitionArn" $baseTaskDefArn
	Write-Host "Using base task definition: $baseTaskDefArn" -ForegroundColor Yellow

	$baseTaskDef = Get-TaskDefinitionObject -TaskDefinitionArn $baseTaskDefArn -Region $AWS_REGION
	$containerDefs = @($baseTaskDef.containerDefinitions)
	if ($containerDefs.Count -eq 0) {
		throw "Base task definition has no containerDefinitions"
	}

	$targetContainer = Get-ContainerByName -ContainerDefinitions $containerDefs -Name $ContainerName
	if ($null -eq $targetContainer) {
		throw "Could not select a target container from task definition"
	}
	$ContainerName = $targetContainer.name

	# Keep existing container settings and only update image + selected env overrides.
	$targetContainer.image = $IMAGE_URI

	if (-not [string]::IsNullOrWhiteSpace($LivekitUrl)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "LIVEKIT_URL" -Value $LivekitUrl
	}
	if (-not [string]::IsNullOrWhiteSpace($LivekitApiKey)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "LIVEKIT_API_KEY" -Value $LivekitApiKey
	}
	if (-not [string]::IsNullOrWhiteSpace($LivekitApiSecret)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "LIVEKIT_API_SECRET" -Value $LivekitApiSecret
	}
	if (-not [string]::IsNullOrWhiteSpace($AgentName)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "AGENT_NAME" -Value $AgentName
	}
	if (-not [string]::IsNullOrWhiteSpace($PostgresDsn)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "POSTGRES_DSN" -Value $PostgresDsn
	}

	# Resolve GROQ key from explicit arg, shell env, current env, or other running deployments.
	$resolvedGroqApiKey = $GroqApiKey
	if ([string]::IsNullOrWhiteSpace($resolvedGroqApiKey)) {
		$resolvedGroqApiKey = $env:GROQ_API_KEY
	}
	if ([string]::IsNullOrWhiteSpace($resolvedGroqApiKey)) {
		$resolvedGroqApiKey = Get-ContainerEnvVar -Container $targetContainer -Name "GROQ_API_KEY"
	}
	if ([string]::IsNullOrWhiteSpace($resolvedGroqApiKey)) {
		$resolvedGroqApiKey = Resolve-EnvFromServiceDeployments -Service $service -VarName "GROQ_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedGroqApiKey)) {
		$resolvedGroqApiKey = Resolve-EnvFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "GROQ_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedGroqApiKey)) {
		$groqSecretRef = Get-ContainerSecretValueFrom -Container $targetContainer -Name "GROQ_API_KEY"
		if ([string]::IsNullOrWhiteSpace($groqSecretRef)) {
			$groqSecretRef = Resolve-SecretReferenceFromServiceDeployments -Service $service -VarName "GROQ_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
		}
		if ([string]::IsNullOrWhiteSpace($groqSecretRef)) {
			$groqSecretRef = Resolve-SecretReferenceFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "GROQ_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
		}
		if (-not [string]::IsNullOrWhiteSpace($groqSecretRef)) {
			Write-Host "Migrating GROQ_API_KEY from existing ECS secret reference to plain environment variable." -ForegroundColor Yellow
			$resolvedGroqApiKey = Resolve-SecretStringFromReference -SecretReference $groqSecretRef -Region $AWS_REGION
		}
	}
	if ([string]::IsNullOrWhiteSpace($resolvedGroqApiKey)) {
		throw "GROQ_API_KEY could not be resolved. Pass -GroqApiKey <key> or set shell variable GROQ_API_KEY and rerun .\deploy.ps1"
	}
	Set-ContainerEnvVar -Container $targetContainer -Name "GROQ_API_KEY" -Value $resolvedGroqApiKey

	# Optional DEEPGRAM override, with fallback discovery from current deployments.
	$resolvedDeepgram = $DeepgramApiKey
	if ([string]::IsNullOrWhiteSpace($resolvedDeepgram)) {
		$resolvedDeepgram = Get-ContainerEnvVar -Container $targetContainer -Name "DEEPGRAM_API_KEY"
	}
	if ([string]::IsNullOrWhiteSpace($resolvedDeepgram)) {
		$resolvedDeepgram = Resolve-EnvFromServiceDeployments -Service $service -VarName "DEEPGRAM_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedDeepgram)) {
		$resolvedDeepgram = Resolve-EnvFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "DEEPGRAM_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedDeepgram)) {
		$deepgramSecretRef = Get-ContainerSecretValueFrom -Container $targetContainer -Name "DEEPGRAM_API_KEY"
		if ([string]::IsNullOrWhiteSpace($deepgramSecretRef)) {
			$deepgramSecretRef = Resolve-SecretReferenceFromServiceDeployments -Service $service -VarName "DEEPGRAM_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
		}
		if ([string]::IsNullOrWhiteSpace($deepgramSecretRef)) {
			$deepgramSecretRef = Resolve-SecretReferenceFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "DEEPGRAM_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
		}
		if (-not [string]::IsNullOrWhiteSpace($deepgramSecretRef)) {
			Write-Host "Migrating DEEPGRAM_API_KEY from existing ECS secret reference to plain environment variable." -ForegroundColor Yellow
			$resolvedDeepgram = Resolve-SecretStringFromReference -SecretReference $deepgramSecretRef -Region $AWS_REGION
		}
	}
	if (-not [string]::IsNullOrWhiteSpace($resolvedDeepgram)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "DEEPGRAM_API_KEY" -Value $resolvedDeepgram
	}

	# Optional BEY avatar settings. If omitted, try to preserve from
	# current deployments or task-family history.
	$resolvedBeyApiKey = $BeyApiKey
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiKey)) {
		$resolvedBeyApiKey = $env:BEY_API_KEY
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiKey)) {
		$resolvedBeyApiKey = Get-ContainerEnvVar -Container $targetContainer -Name "BEY_API_KEY"
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiKey)) {
		$resolvedBeyApiKey = Resolve-EnvFromServiceDeployments -Service $service -VarName "BEY_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiKey)) {
		$resolvedBeyApiKey = Resolve-EnvFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "BEY_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiKey)) {
		$beyApiKeySecretRef = Get-ContainerSecretValueFrom -Container $targetContainer -Name "BEY_API_KEY"
		if ([string]::IsNullOrWhiteSpace($beyApiKeySecretRef)) {
			$beyApiKeySecretRef = Resolve-SecretReferenceFromServiceDeployments -Service $service -VarName "BEY_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
		}
		if ([string]::IsNullOrWhiteSpace($beyApiKeySecretRef)) {
			$beyApiKeySecretRef = Resolve-SecretReferenceFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "BEY_API_KEY" -Region $AWS_REGION -ContainerNameHint $ContainerName
		}
		if (-not [string]::IsNullOrWhiteSpace($beyApiKeySecretRef)) {
			Write-Host "Migrating BEY_API_KEY from existing ECS secret reference to plain environment variable." -ForegroundColor Yellow
			$resolvedBeyApiKey = Resolve-SecretStringFromReference -SecretReference $beyApiKeySecretRef -Region $AWS_REGION
		}
	}
	if (-not [string]::IsNullOrWhiteSpace($resolvedBeyApiKey)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "BEY_API_KEY" -Value $resolvedBeyApiKey
	}

	$resolvedBeyAvatarId = $BeyAvatarId
	if ([string]::IsNullOrWhiteSpace($resolvedBeyAvatarId)) {
		$resolvedBeyAvatarId = $env:BEY_AVATAR_ID
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyAvatarId)) {
		$resolvedBeyAvatarId = Get-ContainerEnvVar -Container $targetContainer -Name "BEY_AVATAR_ID"
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyAvatarId)) {
		$resolvedBeyAvatarId = Resolve-EnvFromServiceDeployments -Service $service -VarName "BEY_AVATAR_ID" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyAvatarId)) {
		$resolvedBeyAvatarId = Resolve-EnvFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "BEY_AVATAR_ID" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if (-not [string]::IsNullOrWhiteSpace($resolvedBeyAvatarId)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "BEY_AVATAR_ID" -Value $resolvedBeyAvatarId
	}

	# Backward-compatibility only: current runtime does not consume BEY_API_SECRET,
	# but preserve it if it exists in older revisions.
	$resolvedBeyApiSecret = $BeyApiSecret
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiSecret)) {
		$resolvedBeyApiSecret = $env:BEY_API_SECRET
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiSecret)) {
		$resolvedBeyApiSecret = Get-ContainerEnvVar -Container $targetContainer -Name "BEY_API_SECRET"
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiSecret)) {
		$resolvedBeyApiSecret = Resolve-EnvFromServiceDeployments -Service $service -VarName "BEY_API_SECRET" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiSecret)) {
		$resolvedBeyApiSecret = Resolve-EnvFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "BEY_API_SECRET" -Region $AWS_REGION -ContainerNameHint $ContainerName
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiSecret)) {
		$beyApiSecretRef = Get-ContainerSecretValueFrom -Container $targetContainer -Name "BEY_API_SECRET"
		if ([string]::IsNullOrWhiteSpace($beyApiSecretRef)) {
			$beyApiSecretRef = Resolve-SecretReferenceFromServiceDeployments -Service $service -VarName "BEY_API_SECRET" -Region $AWS_REGION -ContainerNameHint $ContainerName
		}
		if ([string]::IsNullOrWhiteSpace($beyApiSecretRef)) {
			$beyApiSecretRef = Resolve-SecretReferenceFromTaskFamilyHistory -TaskFamilyName $TaskFamily -VarName "BEY_API_SECRET" -Region $AWS_REGION -ContainerNameHint $ContainerName
		}
		if (-not [string]::IsNullOrWhiteSpace($beyApiSecretRef)) {
			Write-Host "Migrating BEY_API_SECRET from existing ECS secret reference to plain environment variable." -ForegroundColor Yellow
			$resolvedBeyApiSecret = Resolve-SecretStringFromReference -SecretReference $beyApiSecretRef -Region $AWS_REGION
		}
	}
	if (-not [string]::IsNullOrWhiteSpace($resolvedBeyApiSecret)) {
		Set-ContainerEnvVar -Container $targetContainer -Name "BEY_API_SECRET" -Value $resolvedBeyApiSecret
	}

	if ((-not [string]::IsNullOrWhiteSpace($resolvedBeyApiKey)) -and [string]::IsNullOrWhiteSpace($resolvedBeyAvatarId)) {
		Write-Host "Warning: BEY_API_KEY is set but BEY_AVATAR_ID is missing. Avatar video may not appear." -ForegroundColor Yellow
	}
	if ([string]::IsNullOrWhiteSpace($resolvedBeyApiKey) -and (-not [string]::IsNullOrWhiteSpace($resolvedBeyAvatarId))) {
		Write-Host "Warning: BEY_AVATAR_ID is set but BEY_API_KEY is missing. Avatar will run in voice-only mode." -ForegroundColor Yellow
	}

	# Remove only GROQ secret mapping if present (user requested plain env var mode).
	Remove-ContainerSecretByName -Container $targetContainer -Name "GROQ_API_KEY"
	Remove-ContainerSecretByName -Container $targetContainer -Name "DEEPGRAM_API_KEY"
	Remove-ContainerSecretByName -Container $targetContainer -Name "BEY_API_KEY"
	Remove-ContainerSecretByName -Container $targetContainer -Name "BEY_AVATAR_ID"
	Remove-ContainerSecretByName -Container $targetContainer -Name "BEY_API_SECRET"

	# Validate critical env vars used by runtime startup path.
	foreach ($requiredEnv in @("LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "GROQ_API_KEY", "DEEPGRAM_API_KEY")) {
		$v = Get-ContainerEnvVar -Container $targetContainer -Name $requiredEnv
		if ([string]::IsNullOrWhiteSpace($v)) {
			throw "Required environment variable '$requiredEnv' is missing in task definition. Set it and rerun .\deploy.ps1"
		}
	}

	# Build register payload from base task definition, preserving existing settings.
	$taskDefPayload = @{}
	$copyProps = @(
		"family",
		"taskRoleArn",
		"executionRoleArn",
		"networkMode",
		"containerDefinitions",
		"volumes",
		"placementConstraints",
		"requiresCompatibilities",
		"cpu",
		"memory",
		"runtimePlatform",
		"proxyConfiguration",
		"inferenceAccelerators",
		"pidMode",
		"ipcMode",
		"ephemeralStorage"
	)

	foreach ($p in $copyProps) {
		if ($null -ne $baseTaskDef.$p) {
			$taskDefPayload[$p] = $baseTaskDef.$p
		}
	}

	$taskDefPayload["containerDefinitions"] = $containerDefs

	if (-not [string]::IsNullOrWhiteSpace($TaskFamily)) {
		$taskDefPayload["family"] = $TaskFamily
	}
	if (-not [string]::IsNullOrWhiteSpace($ExecutionRoleArn)) {
		$taskDefPayload["executionRoleArn"] = $ExecutionRoleArn
	}
	if (-not [string]::IsNullOrWhiteSpace($TaskRoleArn)) {
		$taskDefPayload["taskRoleArn"] = $TaskRoleArn
	}
	if (-not [string]::IsNullOrWhiteSpace($TaskCpu)) {
		$taskDefPayload["cpu"] = $TaskCpu
	}
	if (-not [string]::IsNullOrWhiteSpace($TaskMemory)) {
		$taskDefPayload["memory"] = $TaskMemory
	}

	$taskDefJson = $taskDefPayload | ConvertTo-Json -Depth 60

	try {
		$null = $taskDefJson | ConvertFrom-Json
	}
	catch {
		throw "Generated task definition JSON is invalid before AWS call.`n$($_.Exception.Message)"
	}

	# Write JSON as UTF-8 without BOM for AWS CLI compatibility.
	[System.IO.File]::WriteAllText($TASKDEF_PATH, $taskDefJson, (New-Object System.Text.UTF8Encoding($false)))

	$registerResult = Invoke-AwsCommand -Arguments @("--no-cli-pager", "ecs", "register-task-definition", "--cli-input-json", "file://$TASKDEF_PATH", "--region", $AWS_REGION)
	if ($registerResult.ExitCode -ne 0) {
		throw "Task definition registration failed.`n$($registerResult.Output)"
	}

	$registerOut = $registerResult.Output | ConvertFrom-Json
	$registeredTaskArn = $registerOut.taskDefinition.taskDefinitionArn

	Write-Host "Registered task definition: $registeredTaskArn" -ForegroundColor Green

	if (Test-Path $TASKDEF_PATH) {
		Remove-Item -Path $TASKDEF_PATH -Force
	}
}

if ($UpdateService) {
	Write-Section "7. Updating ECS Service"

	Require-Value "ClusterName" $ClusterName
	Require-Value "ServiceName" $ServiceName

	if ([string]::IsNullOrWhiteSpace($registeredTaskArn)) {
		throw "No task definition ARN available for service update"
	}

	$updateResult = Invoke-AwsCommand -Arguments @("--no-cli-pager", "ecs", "update-service", "--cluster", $ClusterName, "--service", $ServiceName, "--task-definition", $registeredTaskArn, "--force-new-deployment", "--region", $AWS_REGION)
	if ($updateResult.ExitCode -ne 0) {
		throw "ECS service update failed.`n$($updateResult.Output)"
	}

	Write-Host "Service deployment started: cluster=$ClusterName service=$ServiceName" -ForegroundColor Green

	if (-not $NoWait) {
		Write-Section "8. Waiting For Service Stability"
		$waitResult = Invoke-AwsCommand -Arguments @("--no-cli-pager", "ecs", "wait", "services-stable", "--cluster", $ClusterName, "--services", $ServiceName, "--region", $AWS_REGION)
		if ($waitResult.ExitCode -eq 0) {
			Write-Host "Service reached steady state." -ForegroundColor Green
		}
		else {
			Write-Host "Service still stabilizing or wait command timed out." -ForegroundColor Yellow
		}
	}
}

Write-Host "`n--- DONE! ---" -ForegroundColor Green
Write-Host ""

if ($UpdateService) {
	Write-Host "Verification commands:"
	Write-Host "  aws ecs describe-services --cluster $ClusterName --services $ServiceName --region $AWS_REGION"
	Write-Host "  aws ecs describe-task-definition --task-definition $TaskFamily --region $AWS_REGION"
	Write-Host "  aws logs tail /ecs/$TaskFamily --since 10m --region $AWS_REGION --follow"
}
elseif ($RegisterTaskDefinition) {
	Write-Host "Next step: update ECS service to the new task definition revision"
	Write-Host "  aws ecs update-service --cluster $ClusterName --service $ServiceName --task-definition $registeredTaskArn --force-new-deployment --region $AWS_REGION"
}
else {
	Write-Host "Image pushed to ECR: $IMAGE_URI"
}
