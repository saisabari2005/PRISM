# Use the official AWS Lambda Python 3.12 image
FROM public.ecr.aws/lambda/python:3.12

# Copy requirements FIRST (layer cache — only invalidated if requirements change)
COPY requirements.txt ${LAMBDA_TASK_ROOT}

# Install dependencies
RUN pip install --no-cache-dir -r requirements.txt

# Copy only the token server file
COPY token_server.py ${LAMBDA_TASK_ROOT}

# Lambda entry point: token_server.py → handler()
CMD ["token_server.handler"]
