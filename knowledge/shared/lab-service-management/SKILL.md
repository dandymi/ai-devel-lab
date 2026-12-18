---
name: lab-service-management
description: Use when managing Docker containers and services in the AI dev lab. Handles deploy, update, health check, and monitoring operations.
tags:
  - docker
  - service
  - deploy
  - monitor
categories:
  - ops
---

# lab-service-management - Docker Service Management

## Triggers

- `deploy` command
- Container update operations
- Service health checks

## Usage

```bash
source .env && ./scripts/02-creazione-containers.sh deploy

# Or individual services
source .env && docker compose up -d gitea
source .env && docker compose restart litellm
```

## Available Actions

| Script | Purpose |
|--------|---------|
| 01-config-iniziale.sh | First server configuration |
| 02-creazione-containers.sh | Deploy Docker stack |
| 03-config-finale.sh | Post-deploy configuration |
| 04-aggiornamenti.sh | Update all components |

## Commands

```bash
# View services
docker compose ps

# View logs
docker compose logs -f caddy

# Health check
curl http://localhost:3000  # Gitea
curl http://localhost:3050  # LiteLLM
curl http://localhost:8081  # Dev Box

# Restart service
docker compose restart gitea

# Pull latest images
docker compose pull

# Deploy
docker compose up -d
```

## Service Matrix

| Service | Network | Ports | Health Endpoint |
|---------|---------|-------|-----------------|
| caddy | infra | 4430 | N/A |
| gitea | devel | 3000 | http://localhost:3000 |
| db-postgres | common | - | pg_isready |
| litellm | agents | 3050 | http://localhost:3050/health |
| freellmapi | agents | 3040 | http://localhost:3040/health |
| dev | agents,devel | 8081 | http://localhost:8081/health |
| vaultwarden | infra | 8200 | http://localhost:8200 |
| multica-backend | agents,devel | 8080 | http://localhost:8080/health |
| multica-db | common | - | pg_isready |
| portainer | infra | 9000 | http://localhost:9000 |

## Network Commands

```bash
# List networks
docker network ls | grep ai-devel-lab

# Inspect network
docker network inspect ai-devel-lab_devel

# Connect container to network
docker network connect ai-devel-lab_agents new_container
```

## Related Skills

- `lab-bootstrap` - Initial setup
- `lab-troubleshooting` - Debugging services