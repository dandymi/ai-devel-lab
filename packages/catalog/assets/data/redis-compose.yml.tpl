services:
  redis:
    image: redis:8-alpine
    container_name: redis
    restart: unless-stopped
    env_file:
      - "{{lab_root}}/data/redis/.env"
    ports:
      - "127.0.0.1:{{port}}:6379"
    volumes:
      - "{{lab_root}}/data/redis/data:/data"
    command:
      - sh
      - -c
      - "exec redis-server --appendonly yes --requirepass \"$$REDIS_PASSWORD\""
