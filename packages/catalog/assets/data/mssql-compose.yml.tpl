services:
  mssql:
    image: mcr.microsoft.com/mssql/server:2022-latest
    container_name: mssql
    restart: unless-stopped
    environment:
      - ACCEPT_EULA=Y
      - MSSQL_PID=Express
    env_file:
      - "{{lab_root}}/data/mssql/.env"
    ports:
      - "127.0.0.1:{{port}}:1433"
    volumes:
      - "{{lab_root}}/data/mssql/data:/var/opt/mssql"
