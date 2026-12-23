services:
  oracle:
    image: gvenzl/oracle-free:23-slim
    container_name: oracle
    restart: unless-stopped
    env_file:
      - "{{lab_root}}/data/oracle/.env"
    ports:
      - "127.0.0.1:{{port}}:1521"
    volumes:
      - "{{lab_root}}/data/oracle/data:/opt/oracle/oradata"
