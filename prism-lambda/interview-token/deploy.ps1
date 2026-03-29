# PRISM Interview Token Server - AWS Lambda Deployment Script
# -----------------------------------------------------------

# --- Configuration ---
$AWS_REGION     = "ap-south-1"
$AWS_ACCOUNT_ID = "762313886437"
$REPO_NAME      = "prism-interview-token"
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
Write-Host "Next Steps:"
Write-Host "1. Go to AWS Lambda Console -> Create Function -> Container Image"
Write-Host "2. Select image: $FULL_REPO_URL"
Write-Host "3. Architecture: x86_64"
Write-Host "4. Timeout: 30 seconds (token generation is fast)"
Write-Host "5. Memory: 512 MB"
Write-Host "6. Add Environment Variables:"
Write-Host "   - LIVEKIT_URL"
Write-Host "   - LIVEKIT_API_KEY"
Write-Host "   - LIVEKIT_API_SECRET"
Write-Host "   - AGENT_NAME (default: simple-interviewer)"
Write-Host "7. Enable Function URL (Auth: NONE)"
Write-Host "8. Update prism-ui/src/api/interview.ts -> INTERVIEW_BASE = '<Function URL>'"
