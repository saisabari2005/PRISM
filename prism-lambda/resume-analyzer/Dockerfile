# Use the official AWS Lambda Python 3.12 image
FROM public.ecr.aws/lambda/python:3.12

# Copy requirements.txt FIRST for better caching
COPY requirements.txt ${LAMBDA_TASK_ROOT}

# Install PyTorch CPU ONLY first to save ~2.5GB of space (Lambda doesn't have GPUs)
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

# Install remaining dependencies
# We use --no-cache-dir to keep the image smaller
RUN pip install --no-cache-dir -r requirements.txt

# Copy the download script
COPY download_models.py ${LAMBDA_TASK_ROOT}

# Pre-download NLP models
# 1. Spacy model
RUN python -m spacy download en_core_web_sm

# 2. Hugging Face BERT model (uses the script we copied)
ENV HF_HOME=/opt/huggingface
RUN mkdir -p /opt/huggingface && chmod 777 /opt/huggingface
RUN python download_models.py

# Copy the rest of the application code
COPY . ${LAMBDA_TASK_ROOT}

# Remove the download script to clean up
RUN rm ${LAMBDA_TASK_ROOT}/download_models.py

# Set the CMD to the Mangum handler in main.py
CMD [ "main.handler" ]
