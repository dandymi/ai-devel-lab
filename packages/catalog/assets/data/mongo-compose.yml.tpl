services:
  mongodb:
    image: mongo:8.0
    container_name: mongodb
    restart: unless-stopped
    env_file:
      - "{{lab_root}}/data/mongo/.env"
    ports:
      - "127.0.0.1:{{port}}:27017"
    volumes:
      - "{{lab_root}}/data/mongo/data:/data/db"
