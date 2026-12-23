services:
  vllm:
    image: vllm/vllm-openai:latest
    container_name: vllm
    restart: unless-stopped
    ports:
      - "127.0.0.1:{{port}}:8000"
    volumes:
      - "{{lab_root}}/llm/vllm/hf:/root/.cache/huggingface"
    command:
      - --model
      - "{{model}}"
      - --port
      - "8000"
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all
              capabilities: [gpu]
