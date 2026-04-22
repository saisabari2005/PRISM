# PRISM Resume Analyser - AWS Lambda Container Deployment Script
# ----------------------------------------------------------------
# This script builds the Docker image and pushes it to Amazon ECR.

# --- Configuration (UPDATE THESE) ---
$AWS_REGION = "ap-south-1"                             # Change to your AWS region
$AWS_ACCOUNT_ID = "762313886437"                    # Run 'aws sts get-caller-identity' to find it
$REPO_NAME = "prism-resume-analyzer"
$IMAGE_TAG = "latest"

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
Write-Host "Next Steps:"
Write-Host "1. Go to AWS Lambda Console"
Write-Host "2. Create Function -> Container Image"
Write-Host "3. Select the image: $FULL_REPO_URL"
Write-Host "4. Set Architecture to x86_64"
Write-Host "5. Set Timeout to 2-3 minutes (initial cold start for ML can be slow)"
Write-Host "6. Set Memory to 2GB or more (needed for torch/spacy)"
Write-Host "7. Add Environment Variable: GROQ_API_KEY"
