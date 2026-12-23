services:
  localai:
    image: "localai/localai:{{variant}}"
    container_name: localai
    restart: unless-stopped
    ports:
      - "127.0.0.1:{{port}}:8080"
    volumes:
      - "{{lab_root}}/llm/localai/models:/models"
