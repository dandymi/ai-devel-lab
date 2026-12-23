services:
  mariadb:
    image: mariadb:11
    container_name: mariadb
    restart: unless-stopped
    env_file:
      - "{{lab_root}}/data/mariadb/.env"
    ports:
      - "127.0.0.1:{{port}}:3306"
    volumes:
      - "{{lab_root}}/data/mariadb/data:/var/lib/mysql"
