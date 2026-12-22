# ARCHITETTURA - AI Dev Lab

## Overview

`ai-devel-lab` project for the complete management of a server-based AI development environment.

**Location:** `/opt/arch/devel/workspace/myrepos/ai-devel-lab`

## Component Structure

```
┌─────────────────────────────────────────────────────────────────┐
│           FRONT DOOR (private network: Tailscale or direct)     │
│  100.89.99.65:443 → TCP → Caddy:4430 (HTTPS ACME deSEC)       │
│  100.89.99.65:9119 → TCP → Hermes Gateway:9120              │
└────────────────────────┬────────────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────────────┐
│                           CADDY                                  │
│                    (Reverse Proxy TLS)                           │
├─────────────────────────────────────────────────────────────────┤
│  Sites:                                                          │
│  - lab.danielemaraschi.it        → dev:8081                      │
│  - git.lab.danielemaraschi.it    → gitea:3000                    │
│  - vault.lab.danielemaraschi.it  → vaultwarden:80               │
│  - mail.lab.danielemaraschi.it   → roundcube (infra)             │
└────────────────────────┬────────────────────────────────────────┘
                         │
        ┌───────────────┼───────────────┐
        ▼               ▼               ▼
┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│    GITEA     │ │   LITELLM    │ │   VAULTWARDEN│
│  Port 3000   │ │  Port 3050   │ │  Port 8200   │
│ Git Server   │ │ LLM Router   │ │ Secrets      │
└──────┬───────┘ └──────┬───────┘ └──────┬───────┘
       │                │                │
       │       ┌────────▼────────┐       │
       │       │    FREEMAPPI    │       │
       │       │   Port 3040     │       │
       │       │ LLM API Proxy   │       │
       │       └────────┬────────┘       │
       │                │                │
       └────────┬───────┴───────┬────────┘
                ▼               ▼
       ┌───────────────────────────────┐
       │          DEV BOX               │
       │        Port 8081             │
       │ - ADE (AI Development Env)   │
       │ - Development tools          │
       │ - Mounted workspace          │
       │ - Shared skills              │
       └───────────────────────────────┘
                │
       ┌────────▼────────┐
       │   MULTICA DB    │
       │   PostgreSQL    │
       │   multica:5432  │
       └────────┬────────┘
                │
       ┌────────▼────────┐
       │  MULTICA BACK   │
       │   Port 8080     │
       │ Agent           │
       │ Orchestration   │
       └────────┬────────┘
                │
       ┌────────▼────────┐
       │   PORTAINER     │
       │   Port 9000     │
       │ Monitoring      │
       └─────────────────┘
```

## Docker Networks

| Network | Name | Usage |
|------|------|-----|
| infra | ai-devel-lab_infra | Caddy, Vaultwarden, Portainer |
| common | ai-devel-lab_common | Shared DBs (PostgreSQL) |
| devel | ai-devel-lab_devel | Gitea, Dev Box, Multica |
| agents | ai-devel-lab_agents | LiteLLM, FreeLLMAPI, Dev Box, Multica |

## Main Scripts

| Script | Description |
|--------|-------------|
| 01-config-iniziale.sh | Initial server configuration |
| 02-creazione-containers.sh | Docker stack deployment |
| 03-config-finale.sh | Post-deploy configuration |
| 04-aggiornamenti.sh | Updates components |
| 05-backup.sh | Full backup |
| 06-knowledge-shared.sh | Shared knowledge sync |
| 07-cd-ci-pipeline.sh | CI/CD pipeline configuration |
| 08-llm-providers.sh | LLM provider management |
| 09-ide-permesi.sh | IDE/ADE configuration |

## Configuration Variables

See `config/config.example.env`

Main:
- `PROJECT_PATH` - Project path
- `PROJECT_NAME` - Project name
- `DOMAIN` - Main domain
- `SUBDOMAINS` - Comma-separated subdomains
- `NETWORK_MODE` - `tailscale` (recommended) or `direct` (direct SSH, no Tailscale)
- `SERVER_IP` - Server IP/hostname for SSH and URLs (tailnet or public depending on `NETWORK_MODE`)
- `TAILNET_NAME` - optional, only with `NETWORK_MODE=tailscale`
- `DEV_BOX_NAME` - Dev container name
- `LLM_PROVIDERS` - Comma-separated LLM providers
- `IDE_ACCESS` - Enables IDE tunneling

## Shared Knowledge

Location: `/opt/arch/devel/workspace/.agents/skills/ai-lab-dm/`

Main skills:
- `lab-bootstrap` - Environment startup
- `lab-service-management` - Container management
- `lab-llm-access` - LLM providers
- `lab-ide-permits` - IDE tunneling
- `lab-cd-ci-pipeline` - CI/CD
- `lab-data-protection` - Backup
- `lab-network-frontdoor` - Caddy/Tailscale
- `lab-security-and-access` - Permissions
- `lab-tool-updates` - Updates
- `lab-hosted-memory` - Persistent memory
- `lab-troubleshooting` - Troubleshooting

## Access

| Service | URL | Port |
|----------|-----|-------|
| Caddy HTTPS | https://lab.danielemaraschi.it | 443 |
| Gitea | https://git.lab.danielemaraschi.it | 3000 |
| Vaultwarden | https://vault.lab.danielemaraschi.it | 8200 |
| Dev Box | https://lab.lab.danielemaraschi.it | 8081 |
| Portainer | http://<IP>:9000 | 9000 |
| Hermes Gateway | http://<IP>:9120 | 9120 |

## Initial configuration

```bash
cd /opt/arch/devel/workspace/myrepos/ai-devel-lab

# 1. Copy config
cp config/config.example.env .env

# 2. Edit .env
nano .env

# 3. Run in order
source .env && ./scripts/01-config-iniziale.sh
source .env && ./scripts/02-creazione-containers.sh
source .env && ./scripts/03-config-finale.sh
```

## Updates

```bash
# Update everything
source .env && ./scripts/04-aggiornamenti.sh

# Backup only
source .env && ./scripts/05-backup.sh --full

# Knowledge only
source .env && ./scripts/06-knowledge-shared.sh

# LLM providers only
source .env && ./scripts/08-llm-providers.sh status
```

## IDE Tunneling

```bash
# Use SSH config
ssh -F config/ssh-config dev-tunnel

# VS Code Remote SSH
# Host: dev-vscode

# Orca AppImage tunnel
./config/orca-setup.sh
```
