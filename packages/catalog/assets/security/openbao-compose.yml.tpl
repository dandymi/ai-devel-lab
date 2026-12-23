services:
  openbao:
    image: quay.io/openbao/openbao:latest
    container_name: openbao
    restart: unless-stopped
    cap_add:
      - IPC_LOCK
    ports:
      - "127.0.0.1:{{port}}:8200"
    volumes:
      - "{{lab_root}}/security/openbao/config:/vault/config"
      - "{{lab_root}}/security/openbao/data:/vault/data"
    command: server -config=/vault/config/vault.hcl
