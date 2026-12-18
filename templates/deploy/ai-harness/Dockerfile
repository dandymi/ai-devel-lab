FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# Le credenziali del modello arrivano a runtime via env (mai nel repo)
#   LLM_BASE_URL (es. http://litellm:3050/v1 nel lab) e LLM_API_KEY
ENV LLM_BASE_URL=http://litellm:3050/v1
ENTRYPOINT ["python", "-m", "harness"]
