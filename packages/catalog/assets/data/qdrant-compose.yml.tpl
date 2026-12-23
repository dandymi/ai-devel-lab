services:
  qdrant:
    image: qdrant/qdrant:latest
    container_name: qdrant
    restart: unless-stopped
    ports:
      - "127.0.0.1:{{http_port}}:6333"
      - "127.0.0.1:{{grpc_port}}:6334"
    volumes:
      - "{{lab_root}}/data/qdrant/storage:/qdrant/storage"
