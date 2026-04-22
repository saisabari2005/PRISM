# Slim Python base — no Lambda base needed (this is a long-running ECS container, not Lambda)
FROM python:3.12-slim

WORKDIR /app

# Install system dependencies required by audio/ML plugins (silero uses libc)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements FIRST for Docker layer caching
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy only the agent script
COPY db_based.py .

# LiveKit agent workers are started with the 'start' command
CMD ["python", "db_based.py", "start"]
