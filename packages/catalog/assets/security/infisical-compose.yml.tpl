services:
  infisical-db:
    image: postgres:16-alpine
    container_name: infisical-db
    restart: unless-stopped
    env_file:
      - "{{lab_root}}/security/infisical/infisical.env"
    volumes:
      - infisical-db-data:/var/lib/postgresql/data
  infisical:
    image: infisical/infisical:latest-postgres
    container_name: infisical
    restart: unless-stopped
    depends_on:
      - infisical-db
    env_file:
      - "{{lab_root}}/security/infisical/infisical.env"
    ports:
      - "127.0.0.1:{{port}}:8080"
volumes:
  infisical-db-data: {}
