# PRISM Engine — Orchestration Layer Deployment Script
# -----------------------------------------------------------

# --- Configuration ---
$AWS_REGION = "ap-south-1"
$AWS_ACCOUNT_ID = "762313886437"
$REPO_NAME = "prism-engine"
$IMAGE_TAG = "latest"

$FULL_REPO_URL = "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO_NAME"

Write-Host "--- 1. Building Docker Image ---" -ForegroundColor Cyan
docker build --provenance=false -t $REPO_NAME .

Write-Host "`n--- 2. Creating ECR Repository ---" -ForegroundColor Cyan
aws ecr create-repository --repository-name $REPO_NAME --region $AWS_REGION 2>$null

Write-Host "`n--- 3. Creating DynamoDB Sessions Table (if not exists) ---" -ForegroundColor Cyan
aws dynamodb create-table `
    --table-name PrismSessions `
    --attribute-definitions AttributeName=session_id, AttributeType=S `
    --key-schema AttributeName=session_id, KeyType=HASH `
    --billing-mode PAY_PER_REQUEST `
    --region $AWS_REGION 2>$null

Write-Host "`n--- 4. Updating TTL for Sessions Table ---" -ForegroundColor Cyan
aws dynamodb update-time-to-live `
    --table-name PrismSessions `
    --time-to-live-specification "Enabled=true, AttributeName=ttl" `
    --region $AWS_REGION 2>$null

Write-Host "`n--- 5. Authenticating Docker to ECR ---" -ForegroundColor Cyan
aws ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"

Write-Host "`n--- 6. Tagging Image ---" -ForegroundColor Cyan
docker tag "$($REPO_NAME):$IMAGE_TAG" "$($FULL_REPO_URL):$IMAGE_TAG"

Write-Host "`n--- 7. Pushing Image to ECR ---" -ForegroundColor Cyan
docker push "$($FULL_REPO_URL):$IMAGE_TAG"

Write-Host "`n--- DONE! ---" -ForegroundColor Green
Write-Host ""
Write-Host "Next Steps (ECS Fargate Deployment):"
Write-Host "1. Create Task Definition: 'prism-engine'"
Write-Host "   - Image: $FULL_REPO_URL"
Write-Host "   - Port mappings: 9000 (TCP)"
Write-Host "   - Environment Variables:"
Write-Host "       GROQ_API_KEY          = <your_key>"
Write-Host "       RESUME_ANALYZER_URL   = <lambda_endpoint_or_other>"
Write-Host "       INTERVIEW_TOKEN_URL   = <interview_agent_endpoint>"
Write-Host "       CORS_ALLOWED_ORIGINS = 'https://prism-ai.in,https://www.prism-ai.in, http://localhost:5173'"
Write-Host ""
Write-Host "2. Create Service in 'prism-interview-cluster'"
Write-Host "   - Use FARGATE or FARGATE_SPOT"
Write-Host "   - Ensure security group allows ingress on port 9000"
