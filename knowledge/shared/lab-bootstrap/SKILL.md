---
name: lab-bootstrap
description: Use when bootstrapping a new AI dev environment. Handles initial server setup, dependency installation, and environment configuration.
tags:
  - bootstrap
  - setup
  - initialization
categories:
  - foundational
---

# lab-bootstrap - Bootstrap AI Dev Environment

## Triggers

- `bootstrap` command
- Initial server setup
- New VPS provisioning

## Usage

```bash
source .env && ./scripts/01-config-iniziale.sh
```

## Steps

1. **Check prerequisites** - OS, kernel, tools
2. **Setup Docker user** - Add to docker group
3. **Install dependencies** - curl, git, python3, etc.
4. **Create directories** - Project structure
5. **Configure firewall** - UFW rules
6. **Verify Tailscale** - Connection status
7. **Setup DNS** - deSEC configuration

## Variables

| Variable | Required | Default |
|----------|----------|---------|
| PROJECT_PATH | Yes | /opt/arch/... |
| DOMAIN | Yes | lab.danielemaraschi.it |
| SERVER_IP | Yes | 100.89.99.65 |

## Commands

```bash
# Verify prerequisites
./scripts/01-config-iniziale.sh check-prereq

# Show status
./scripts/01-config-iniziale.sh status
```

## Common Pitfalls

1. Missing deSEC token - ACME will fail
2. Wrong USER_ID/GID for Gitea
3. Port conflicts on start
4. SSH key permissions (600)

## Related Skills

- `lab-service-management` - Deploy containers after bootstrap
- `lab-network-frontdoor` - Caddy configuration