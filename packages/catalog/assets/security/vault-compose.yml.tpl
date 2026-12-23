services:
  vault:
    image: hashicorp/vault:latest
    container_name: vault
    restart: unless-stopped
    cap_add:
      - IPC_LOCK
    ports:
      - "127.0.0.1:{{port}}:8200"
    volumes:
      - "{{lab_root}}/security/vault/config:/vault/config"
      - "{{lab_root}}/security/vault/data:/vault/data"
    command: server -config=/vault/config/vault.hcl
