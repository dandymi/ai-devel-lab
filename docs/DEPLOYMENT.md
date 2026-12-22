# DEPLOYMENT - Deployment Guide

## Prerequisites

### 1. VPS Server

- Ubuntu 24.04 LTS
- Minimum 2 vCPU, 8 GB RAM, 100 GB SSD
- SSH key access (`agent` user in the `docker` group)
- Domain with a subzone delegated to deSEC
- Server access: direct SSH is fine (`NETWORK_MODE=direct`); Tailscale (`NETWORK_MODE=tailscale`, recommended) is optional

### 2. Service Accounts

| Service | Description | Where to get it |
|----------|-------------|---------------|
| deSEC API Token | For ACME certificates | https://desec.io |
| Tailscale Auth Key | (Optional, recommended) only with `NETWORK_MODE=tailscale` | https://tailscale.com |
| FreeLLMAPI Key | (Optional) LLM provider | https://freellmapi.co |
| LLM API Keys | OpenAI, Groq, Google, Anthropic | Respective portals |

### 3. Directory Structure

```bash
/opt/arch/
├── secrets/           # Secret files (600)
├── backups/           # Backup folder
├── devel/
│   └── workspace/
│       └── myrepos/
│           └── ai-devel-lab/
└── infra/             # Caddy, vault, roundcube
```

## Deployment Process

### Phase 1: Initial Configuration

```bash
# 1. Log in to the server
ssh -i ~/.ssh/ed25519.hostinger.agent vps-agent

# 2. Navigate to the project
cd /opt/arch/devel/workspace/myrepos/ai-devel-lab

# 3. Configure variables
cp config/config.example.env .env
nano .env  # Edit with your values

# 4. Run initial configuration
source .env && ./scripts/01-config-iniziale.sh
```

### Phase 2: Container Creation

```bash
# Generate Docker secrets
source .env && ./scripts/02-creazione-containers.sh generate-secrets

# Deploy containers
source .env && ./scripts/02-creazione-containers.sh deploy

# Verify
docker compose ps
docker compose logs -f
```

### Phase 3: Final Configuration

```bash
# Post-deploy configuration
source .env && ./scripts/03-config-finale.sh

# Verify services
curl -I http://localhost:3000  # Gitea
curl -I http://localhost:3050  # LiteLLM
curl -I http://localhost:8081  # Dev Box

# Configure initial Gitea
# Visit: http://<IP>:3000/setup
```

## DNS Configuration

### Required Subdomains

| Subdomain | Service | Port |
|--------------|----------|-------|
| lab.        | Dev Box | 8081 |
| git.        | Gitea | 3000 |
| vault.      | Vaultwarden | 80 |
| mail.       | Roundcube | variable |

### deSEC Configuration

```bash
# 1. Log in to the deSEC dashboard
# 2. Go to Zones → lab.danielemaraschi.it
# 3. Add a TXT record for ACME:
#    _acme-challenge.lab.danielemaraschi.it
# 4. (only if NETWORK_MODE=tailscale) Configure Tailscale
```

## Updating

### Automatic update

```bash
# Update all components
source .env && ./scripts/04-aggiornamenti.sh
```

### Partial update

```bash
# Docker images only
docker compose pull
docker compose up -d --remove-orphans

# Dev tools only
docker exec dev bash -c "pip install --upgrade <tool>"
```

## Backup

### Running a backup

```bash
# Full backup
source .env && ./scripts/05-backup.sh --full

# Configurations only
source .env && ./scripts/05-backup.sh --configs

# Data only
source .env && ./scripts/05-backup.sh --data
```

### Restoring a backup

```bash
# Extract backup
tar -xzf /opt/arch/backups/full/latest.tar.gz -C /

# Restore database
docker exec -i postgres pg_restore -U gitea gitea < /path/to/gitea.sql
```

## IDE/ADE Access

### VS Code Remote SSH

```bash
# SSH configuration
Host dev-lab
    HostName 100.89.99.65
    User agent
    Port 22
    ForwardAgent yes
```

### Orca AppImage

1. Open Orca (AppImage)
2. Configure Remote Dev:
   - Host: dev-lab
   - Workspace: /opt/arch/devel/workspace

### Manual tunnel

```bash
# Create tunnel
ssh -L 8081:localhost:8081 -i ~/.ssh/ed25519.hostinger.agent agent@100.89.99.65

# Access
# Dev Box: http://localhost:8081
# Gitea: http://localhost:3000
# Vaultwarden: http://localhost:8200
```

## Troubleshooting

### Container does not start

```bash
# Check logs
docker compose logs <service>

# Check ports
netstat -tlnp | grep <port>

# Restart service
docker compose restart <service>
```

### Gitea not reachable

```bash
# Check DB
docker exec db-postgres pg_isready -U gitea

# Logs
docker compose logs gitea

# Restart
docker compose restart gitea
```

### LiteLLM error

```bash
# Check config
docker exec litellm cat /app/config.yaml

# Logs
docker compose logs litellm

# Test endpoint
curl http://localhost:3050/health/liveliness
# Catalog (wildcard + Model Discovery): it must list ~1420 models
curl -s http://127.0.0.1:3050/v1/models -H "Authorization: Bearer $LITELLM_MASTER_KEY" | head -c 200
```
The mounted config is `/opt/arch/gateway/config.yaml` → `/app/config.yaml`: it is re-read only on restart
(`docker compose restart litellm`). Wildcard routes `provider/*` and discovery are described in
`docs/TROUBLESHOOTING.md` §"Model not found or empty /v1/models".

### Backup failed

```bash
# Check disk space
df -h /opt/arch

# Check permissions
ls -la /opt/arch/backups/
ls -la /opt/arch/secrets/

# Create manually
mkdir -p /opt/arch/backups/{configs,data,knowledge}
```

## Monitoring

### Portainer

Dashboard: http://localhost:9000

```bash
# Container state
docker compose ps

# Resource usage
docker stats

# Recent logs
docker compose logs --tail=100
```

### Health checks

```bash
# Check all services
for svc in caddy gitea db-postgres litellm dev vaultwarden; do
    echo "=== $svc ==="
    docker inspect $svc --format='{{.State.Status}}'
done
```

## Security

### Critical file permissions

```bash
# Secrets
chmod 600 /opt/arch/secrets/*

# .env config
chmod 600 .env

# SSH keys
chmod 600 ~/.ssh/id_*
chmod 644 ~/.ssh/*.pub
```

### Update regularly

```bash
# Update images
docker image prune -a

# Clean old backups
find /opt/arch/backups -name "*.tar.gz" -mtime +30 -delete
```
