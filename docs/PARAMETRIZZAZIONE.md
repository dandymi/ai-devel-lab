# PARAMETRIZZAZIONE - Parameter Guide

This document describes all configurable parameters for the `ai-devel-lab` project.

## Main Variables

### Base Configuration

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `PROJECT_NAME` | string | `ai-devel-lab` | Project/Docker stack name |
| `PROJECT_PATH` | path | `/opt/arch/devel/workspace/myrepos/ai-devel-lab` | Absolute project path |
| `DOMAIN` | string | `lab.danielemaraschi.it` | Main domain |
| `SUBDOMAINS` | string | `git,vault,mail,lab` | Comma-separated subdomains |
| `NETWORK_MODE` | enum | `tailscale` | Server access: `tailscale` (recommended, private network only) or `direct` (direct SSH on public IP/hostname, no Tailscale) |
| `SERVER_IP` | string | (mandatory) | Server address for SSH and URLs: tailnet IP with `NETWORK_MODE=tailscale`, public IP or hostname with `direct` |
| `TAILNET_NAME` | string | — (optional) | Tailscale tailnet name, used only with `NETWORK_MODE=tailscale` |

### Network and Tailscale (optional)

Tailscale is **not mandatory**: it is the recommended way to access the server, but the lab also
works with direct access. You choose with `NETWORK_MODE`:

| `NETWORK_MODE` | What changes |
|---|---|
| `tailscale` (default, recommended) | `SERVER_IP` = tailnet IP; `01` installs/checks Tailscale and opens UFW 443 tcp/udp; `03` configures Tailscale; `SSH_*` travel over the tailnet; `doctor` checks that Tailscale is connected on the client. |
| `direct` | No Tailscale dependency: `SERVER_IP` = public IP or hostname of the server; `01` skips Tailscale check/installation and does not add UFW rules for Tailscale (only `ufw allow ssh` remains, plus any published ports); `03` skips Tailscale configuration; `doctor` does not require tailscale; SSH error message oriented toward firewall/port/key. |

The mode is read by all scripts (`NETWORK_MODE="${NETWORK_MODE:-tailscale}"`) and by the CLI;
service ports remain bound to `127.0.0.1`/private network, so in `direct` only what is needed
(e.g. Caddy on 443) must be exposed, with a firewall/NAT upstream.

### Containers

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `DEV_BOX_NAME` | string | `dev` | Dev box container name |
| `DEV_BOX_IMAGE` | string | `node:20-bullseye` | Dev box Docker image |
| `CADDY_NAME` | string | `caddy` | Caddy container name |
| `CADDY_PORT` | port | `4430` | Caddy internal port |
| `GITEA_PORT` | port | `3000` | Gitea internal port |
| `LITELLM_PORT` | port | `3050` | LiteLLM internal port |
| `FREEMAPPI_PORT` | port | `3040` | FreeLLMAPI internal port |
| `VAULTWARDEN_PORT` | port | `8200` | Vaultwarden internal port |

### Docker Networks

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `DOCKER_NETWORK_INFRA` | string | `ai-devel-lab_infra` | Infrastructure network |
| `DOCKER_NETWORK_COMMON` | string | `ai-devel-lab_common` | Common services network |
| `DOCKER_NETWORK_DEVEL` | string | `ai-devel-lab_devel` | Development network |
| `DOCKER_NETWORK_AGENTS` | string | `ai-devel-lab_agents` | Agents network |

### Container Tools

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `CONTAINER_TOOLS` | string | `docker docker-compose git curl wget unzip zip rsync tmux htop tree jq ripgrep python3 python3-pip uv npm node openjdk-17-jdk` | Tools in the dev box |
| `DEV_BOX_PACKAGES` | string | `build-essential libssl-dev libffi-dev` | Additional packages |

### LLM Providers

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `LLM_PROVIDERS` | string | `openai,groq,google,anthropic` | Comma-separated providers |
| `OPENAI_API_KEY` | secret | empty | OpenAI API key |
| `GROQ_API_KEY` | secret | empty | Groq API key |
| `GOOGLE_API_KEY` | secret | empty | Google Gemini API key |
| `ANTHROPIC_API_KEY` | secret | empty | Anthropic API key |
| `OLLAMA_HOST` | string | `http://localhost:11434` | Local Ollama host |

### IDE/ADE Access

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `IDE_ACCESS` | boolean | `true` | Enables IDE tunneling |
| `ADE_PORT` | port | `8081` | ADE desktop port |
| `VS_CODE_PORT` | port | `9222` | VS Code server port |

### Backup and Data

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `BACKUP_PATH` | path | `/opt/arch/backups` | Backup folder |
| `BACKUP_RETENTION_DAYS` | int | `30` | Backup retention days |
| `KNOWLEDGE_PATH` | path | `/opt/arch/devel/workspace/.agents/skills/ai-lab-dm` | Shared knowledge |

### Logging

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `LOG_LEVEL` | string | `info` | Log level (debug, info, warn, error) |
| `LOG_RETENTION_DAYS` | int | `30` | Log retention days |

### Git

| Variable | Type | Default | Description |
|-----------|------|---------|-------------|
| `GIT_SERVER_NAME` | string | `gitea` | Local Git server name |
| `GIT_LOCAL_URL` | url | `http://gitea:3000` | Local Git URL |
| `GIT_PUBLIC_URL` | url | `https://github.com` | Public Git URL |
| `GIT_AUTHOR_NAME` | string | `AI Lab Agent` | Commit author name |
| `GIT_AUTHOR_EMAIL` | string | `agent@lab.danielemaraschi.it` | Commit author email |

## Parameter Format

### Path
```bash
# Use absolute paths
PROJECT_PATH="/opt/arch/devel/workspace/myrepos/ai-devel-lab"

# Path with environment variables
KNOWLEDGE_PATH="${PROJECT_PATH}/../.agents/skills/ai-lab-dm"
```

### Strings with Separators
```bash
# Comma for lists
SUBDOMAINS="git,vault,mail,lab"
LLM_PROVIDERS="openai,groq,google,anthropic"
```

### Booleans
```bash
# true/false (lowercase)
IDE_ACCESS=true
```

### Ports
```bash
# Integers
DEV_BOX_PORT=8081
CADDY_PORT=4430
```

### Secrets
```bash
# Never commit to a shared .env
OPENAI_API_KEY="sk-xxx-..."
GROQ_API_KEY="gsk-xxx-..."
```

## Command-Line Override

Many scripts accept overrides:

```bash
# Use an environment variable
PROJECT_PATH="/other/path" source .env && ./scripts/01-config-iniziale.sh

# Parameter override
./scripts/08-llm-providers.sh test openai
./scripts/05-backup.sh --full --retention 7
```

## Complete Configuration Example

```bash
# .env
PROJECT_NAME="ai-devel-lab"
PROJECT_PATH="/opt/arch/devel/workspace/myrepos/ai-devel-lab"
DOMAIN="lab.danielemaraschi.it"
SUBDOMAINS="git,vault,mail,lab"
NETWORK_MODE="tailscale"      # tailscale (recommended) | direct
SERVER_IP="100.89.99.65"      # tailnet IP (tailscale) or public IP/hostname (direct)
TAILNET_NAME="jackalope-inanga"   # optional, only with NETWORK_MODE=tailscale

DEV_BOX_NAME="dev"
DEV_BOX_IMAGE="node:20-bullseye"
DEV_BOX_PORT=8081
ADE_PORT=8081

CONTAINER_TOOLS="docker docker-compose git curl wget unzip zip rsync tmux htop tree jq ripgrep python3 python3-pip uv npm node openjdk-17-jdk"

LLM_PROVIDERS="openai,groq,google,anthropic"
OPENAI_API_KEY="sk-xxx"

BACKUP_PATH="/opt/arch/backups"
BACKUP_RETENTION_DAYS=30
KNOWLEDGE_PATH="/opt/arch/devel/workspace/.agents/skills/ai-lab-dm"

LOG_LEVEL="info"
LOG_RETENTION_DAYS=30

IDE_ACCESS=true
VS_CODE_PORT=9222
```

## Interactive management: `ai-devel-lab config`

All `.env` parameters are managed from the CLI, without opening the file by hand.
The schema (modules, keys, types, defaults, descriptions) is in `config/config.schema.conf`;
the menu is generated from it, so adding a parameter = adding a line to the schema
(and an entry in `config/config.example.env`).

```bash
ai-devel-lab config                 # interactive module-based menu (default)
ai-devel-lab config list            # list modules with number of parameters
ai-devel-lab config show            # all parameters (secrets masked ***)
ai-devel-lab config get <KEY>    # prints the value
ai-devel-lab config set <KEY> <VALUE>
ai-devel-lab config reset <KEY>  # resets to the schema default
ai-devel-lab config validate        # checks types (int/bool/enum) and mandatory keys
ai-devel-lab config edit            # opens .env in the editor ($EDITOR, nano, vim, notepad)
ai-devel-lab config interactive     # like `config` with no arguments
```

Configuration modules (interactive menu: choose the module, then the key):

| Module | ID | Parameters |
|---|---|---|
| Base, domain and paths | `base` | PROJECT_NAME, LAB_ROOT, WORKSPACE_PATH, PROJECT_PATH, DOMAIN, SUBDOMAINS, NETWORK_MODE, TAILNET_NAME, SERVER_IP |
| Access, SSH and mode | `access` | LAB_MODE, SERVER_NAME, SSH_USER, SSH_HOST, SSH_PORT, SSH_KEY |
| Containers and services | `containers` | COMPOSE_FILE, DEV_BOX_NAME, GIT_SERVER_*, LLM_ROUTER_*, FREEMAPPI_*, CADDY_*, PORTAINER_PORT |
| Observability and CI/CD | `observability` | MONITORING_DIR, CI_DIR, GITEA_API |
| Dev box | `devbox` | CONTAINER_TOOLS |
| LLM providers | `llm` | LLM_PROVIDERS, OPENAI_API_KEY, GROQ_API_KEY, GOOGLE_API_KEY, ANTHROPIC_API_KEY |
| IDE/ADE | `ide` | IDE_ACCESS, ADE_PORT |
| Backup, secrets and knowledge | `backup` | BACKUP_PATH, SECRETS_PATH, KNOWLEDGE_PATH |
| Git and registry | `git` | GIT_LOCAL_URL, GIT_PUBLIC_URL |
| Logging | `logging` | LOG_LEVEL, LOG_RETENTION_DAYS |

Notes:
- keys of type `secret` (API key) are shown as `***` and the input is not echoed;
  in the menu, `-` clears a value, ENTER cancels;
- on every write a backup is made in `.env.bak` and the file stays `600`;
- `config set` validates the type: `int` (number), `bool` (`true|false`), `enum` (`LAB_MODE` =
  `auto|local|remote`, `LOG_LEVEL` = `debug|info|warn|error`); unknown key → error rc=2;
- `AI_DEVEL_LAB_ENV=/path/.env ai-devel-lab config ...` operates on a different file (also used in CI tests);
- the modified `.env` is the one of the repo the CLI runs from: on the VPS it is the operating configuration
  of the scripts; on the desktop it contains the connection parameters (`SSH_*`, `LAB_MODE`). To align it
  with the server, copy it by hand (never paste it into chat/logs).

## Parameter Validation

The scripts automatically validate:

```bash
# Check required variables
source .env && ./scripts/utils.sh check-required PROJECT_PATH DOMAIN SERVER_IP

# Check paths
./scripts/utils.sh validate-path "$PROJECT_PATH"
./scripts/utils.sh validate-path "/opt/arch/secrets"
```

## Configuration Template

Use the template as a base:

```bash
# Generate config from template
envsubst < config/config.example.env > .env

# Or copy manually
cp config/config.example.env .env
```
