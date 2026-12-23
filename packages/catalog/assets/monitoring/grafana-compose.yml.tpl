services:
  grafana:
    image: grafana/grafana-oss:latest
    container_name: grafana
    restart: unless-stopped
    ports:
      - "127.0.0.1:{{port}}:3000"
    volumes:
      - "{{lab_root}}/monitoring/grafana/data:/var/lib/grafana"
      - "{{lab_root}}/monitoring/grafana/provisioning:/etc/grafana/provisioning"
    environment:
      - GF_USERS_ALLOW_SIGN_UP=false
