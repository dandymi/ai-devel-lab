FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# Model credentials arrive at runtime via env (never in the repo)
#   LLM_BASE_URL (e.g. http://litellm:3050/v1 in the lab) and LLM_API_KEY
ENV LLM_BASE_URL=http://litellm:3050/v1
ENTRYPOINT ["python", "-m", "harness"]
