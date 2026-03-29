# PRISM Interview Agent - ECS Fargate Spot Deployment Script
# -----------------------------------------------------------

# --- Configuration ---
$AWS_REGION     = "ap-south-1"
$AWS_ACCOUNT_ID = "762313886437"
$REPO_NAME      = "prism-interview-agent"
$IMAGE_TAG      = "latest"

$FULL_REPO_URL = "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO_NAME"

Write-Host "--- 1. Building Docker Image ---" -ForegroundColor Cyan
docker build --provenance=false -t $REPO_NAME .

Write-Host "`n--- 2. Creating ECR Repository (if not exists) ---" -ForegroundColor Cyan
aws ecr create-repository --repository-name $REPO_NAME --region $AWS_REGION 2>$null

Write-Host "`n--- 3. Authenticating Docker to ECR ---" -ForegroundColor Cyan
aws ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"

Write-Host "`n--- 4. Tagging Image ---" -ForegroundColor Cyan
docker tag "$($REPO_NAME):$IMAGE_TAG" "$($FULL_REPO_URL):$IMAGE_TAG"

Write-Host "`n--- 5. Pushing Image to ECR ---" -ForegroundColor Cyan
docker push "$($FULL_REPO_URL):$IMAGE_TAG"

Write-Host "`n--- DONE! ---" -ForegroundColor Green
Write-Host ""
Write-Host "Next Steps (ECS Fargate Spot Setup):"
Write-Host "1. Go to AWS ECS Console -> Clusters -> Create Cluster"
Write-Host "   Name: prism-interview-cluster | Infrastructure: AWS Fargate"
Write-Host ""
Write-Host "2. Create Task Definition:"
Write-Host "   Name: prism-interview-agent"
Write-Host "   Launch type: Fargate | CPU: 0.25 vCPU | Memory: 0.5 GB"
Write-Host "   Container: prism-interview-agent | Image: $FULL_REPO_URL"
Write-Host "   Environment Variables:"
Write-Host "     LIVEKIT_URL          = <wss://...livekit.cloud>"
Write-Host "     LIVEKIT_API_KEY      = <key>"
Write-Host "     LIVEKIT_API_SECRET   = <secret>"
Write-Host "     AGENT_NAME           = simple-interviewer"
Write-Host "     GROQ_API_KEY         = <key>"
Write-Host "     POSTGRES_DSN         = <postgresql://...>"
Write-Host ""
Write-Host "3. Create Service from Task Definition:"
Write-Host "   Cluster: prism-interview-cluster"
Write-Host "   Capacity provider: FARGATE_SPOT"
Write-Host "   Desired tasks: 1 (set to 0 when interviews aren't running)"
Write-Host ""
Write-Host "4. No load balancer needed - agent connects outbound to LiveKit Cloud"
