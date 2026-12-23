services:
  ollama:
    image: ollama/ollama:latest
    container_name: ollama
    restart: unless-stopped
    ports:
      - "127.0.0.1:{{port}}:11434"
    volumes:
      - "{{lab_root}}/llm/ollama/data:/root/.ollama"
