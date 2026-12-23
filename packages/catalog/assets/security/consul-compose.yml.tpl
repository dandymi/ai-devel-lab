services:
  consul:
    image: hashicorp/consul:latest
    container_name: consul
    restart: unless-stopped
    command: agent -server -bootstrap-expect=1 -ui -client 0.0.0.0
    ports:
      - "127.0.0.1:{{port}}:8500"
    volumes:
      - "{{lab_root}}/security/consul/data:/consul/data"
