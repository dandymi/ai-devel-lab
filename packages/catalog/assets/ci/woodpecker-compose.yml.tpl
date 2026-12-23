services:
  woodpecker-server:
    image: woodpeckerci/woodpecker-server:latest
    container_name: woodpecker-server
    restart: unless-stopped
    env_file:
      - "{{lab_root}}/ci/woodpecker/woodpecker.env"
    ports:
      - "127.0.0.1:{{port}}:8000"
    volumes:
      - "{{lab_root}}/ci/woodpecker/server-data:/var/lib/woodpecker"
  woodpecker-agent:
    image: woodpeckerci/woodpecker-agent:latest
    container_name: woodpecker-agent
    restart: unless-stopped
    depends_on:
      - woodpecker-server
    env_file:
      - "{{lab_root}}/ci/woodpecker/woodpecker.env"
    environment:
      - WOODPECKER_SERVER=woodpecker-server:9000
      - WOODPECKER_MAX_WORKFLOWS=2
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
