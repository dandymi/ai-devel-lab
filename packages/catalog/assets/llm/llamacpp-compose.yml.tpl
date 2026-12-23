services:
  llamacpp:
    image: ghcr.io/ggml-org/llama.cpp:server
    container_name: llamacpp
    restart: unless-stopped
    ports:
      - "127.0.0.1:{{port}}:8080"
    volumes:
      - "{{lab_root}}/llm/llamacpp/models:/root/.cache/llama.cpp"
    command:
      - -hf
      - "{{model_hf}}"
      - -c
      - "{{ctx_size}}"
      - -ngl
      - "{{n_gpu_layers}}"
      - --host
      - 0.0.0.0
      - --port
      - "8080"
