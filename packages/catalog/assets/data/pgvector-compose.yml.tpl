services:
  pgvector:
    image: pgvector/pgvector:pg17
    container_name: pgvector
    restart: unless-stopped
    env_file:
      - "{{lab_root}}/data/pgvector/.env"
    ports:
      - "127.0.0.1:{{port}}:5432"
    volumes:
      - "{{lab_root}}/data/pgvector/data:/var/lib/postgresql/data"
