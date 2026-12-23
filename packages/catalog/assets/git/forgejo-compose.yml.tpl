services:
  forgejo:
    image: codeberg.org/forgejo/forgejo:11
    container_name: forgejo
    restart: unless-stopped
    environment:
      - USER_UID=1000
      - USER_GID=1000
    ports:
      - "127.0.0.1:{{git_port}}:3000"
      - "127.0.0.1:{{git_ssh_port}}:22"
    volumes:
      - "{{lab_root}}/git/forgejo:/data"
      - /etc/timezone:/etc/timezone:ro
      - /etc/localtime:/etc/localtime:ro
