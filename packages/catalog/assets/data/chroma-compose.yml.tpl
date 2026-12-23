services:
  chroma:
    image: chromadb/chroma:latest
    container_name: chroma
    restart: unless-stopped
    environment:
      - IS_PERSISTENT=TRUE
      - PERSIST_DIRECTORY=/data
    ports:
      - "127.0.0.1:{{port}}:8000"
    volumes:
      - "{{lab_root}}/data/chroma/data:/data"
