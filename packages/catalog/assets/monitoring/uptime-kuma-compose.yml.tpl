services:
  uptime-kuma:
    image: louislam/uptime-kuma:1
    container_name: uptime-kuma
    restart: unless-stopped
    ports:
      - "127.0.0.1:{{port}}:3001"
    volumes:
      - "{{lab_root}}/monitoring/uptime-kuma/data:/app/data"
