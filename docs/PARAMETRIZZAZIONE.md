# PARAMETRIZZAZIONE - Guida ai Parametri

Questo documento descrive tutti i parametri configurabili per il progetto `ai-devel-lab`.

## Variabili Principali

### Configurazione Base

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `PROJECT_NAME` | string | `ai-devel-lab` | Nome del progetto/i stack Docker |
| `PROJECT_PATH` | path | `/opt/arch/devel/workspace/myrepos/ai-devel-lab` | Percorso assoluto del progetto |
| `DOMAIN` | string | `lab.danielemaraschi.it` | Dominio principale |
| `SUBDOMAINS` | string | `git,vault,mail,lab` | Sottodomini separati da virgola |
| `SERVER_IP` | ip | `100.89.99.65` | IP del server (tailnet) |
| `TAILNET_NAME` | string | `jackalope-inanga` | Nome del tailnet Tailscale |

### Container

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `DEV_BOX_NAME` | string | `dev` | Nome container dev box |
| `DEV_BOX_IMAGE` | string | `node:20-bullseye` | Immagine Docker dev box |
| `CADDY_NAME` | string | `caddy` | Nome container Caddy |
| `CADDY_PORT` | porta | `4430` | Porta interna Caddy |
| `GITEA_PORT` | porta | `3000` | Porta interna Gitea |
| `LITELLM_PORT` | porta | `3050` | Porta interna LiteLLM |
| `FREEMAPPI_PORT` | porta | `3040` | Porta interna FreeLLMAPI |
| `VAULTWARDEN_PORT` | porta | `8200` | Porta interna Vaultwarden |

### Reti Docker

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `DOCKER_NETWORK_INFRA` | string | `ai-devel-lab_infra` | Rete infrastrutture |
| `DOCKER_NETWORK_COMMON` | string | `ai-devel-lab_common` | Rete servizi comuni |
| `DOCKER_NETWORK_DEVEL` | string | `ai-devel-lab_devel` | Rete sviluppo |
| `DOCKER_NETWORK_AGENTS` | string | `ai-devel-lab_agents` | Rete agenti |

### Tool Container

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `CONTAINER_TOOLS` | string | `docker docker-compose git curl wget unzip zip rsync tmux htop tree jq ripgrep python3 python3-pip uv npm node openjdk-17-jdk` | Tool nel dev box |
| `DEV_BOX_PACKAGES` | string | `build-essential libssl-dev libffi-dev` | Pacchetti aggiuntivi |

### Provider LLM

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `LLM_PROVIDERS` | string | `openai,groq,google,anthropic` | Provider separati da virgola |
| `OPENAI_API_KEY` | secret | vuoto | Chiave API OpenAI |
| `GROQ_API_KEY` | secret | vuoto | Chiave API Groq |
| `GOOGLE_API_KEY` | secret | vuoto | Chiave API Google Gemini |
| `ANTHROPIC_API_KEY` | secret | vuoto | Chiave API Anthropic |
| `OLLAMA_HOST` | string | `http://localhost:11434` | Host Ollama locale |

### IDE/ADE Access

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `IDE_ACCESS` | boolean | `true` | Abilita tunneling IDE |
| `ADE_PORT` | porta | `8081` | Porta ADE desktop |
| `VS_CODE_PORT` | porta | `9222` | Porta VS Code server |

### Backup e Data

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `BACKUP_PATH` | path | `/opt/arch/backups` | Cartella backup |
| `BACKUP_RETENTION_DAYS` | int | `30` | Giorni retention backup |
| `KNOWLEDGE_PATH` | path | `/opt/arch/devel/workspace/.agents/skills/ai-lab-dm` | Knowledge condivisa |

### Logging

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `LOG_LEVEL` | string | `info` | Livello log (debug, info, warn, error) |
| `LOG_RETENTION_DAYS` | int | `30` | Giorni retention log |

### Git

| Variabile | Tipo | Default | Descrizione |
|-----------|------|---------|-------------|
| `GIT_SERVER_NAME` | string | `gitea` | Nome server Git locale |
| `GIT_LOCAL_URL` | url | `http://gitea:3000` | URL Git locale |
| `GIT_PUBLIC_URL` | url | `https://github.com` | URL Git pubblico |
| `GIT_AUTHOR_NAME` | string | `AI Lab Agent` | Nome autore commit |
| `GIT_AUTHOR_EMAIL` | string | `agent@lab.danielemaraschi.it` | Email autore commit |

## Formato Parametri

### Path
```bash
# Usa path assoluti
PROJECT_PATH="/opt/arch/devel/workspace/myrepos/ai-devel-lab"

# Path con variabili d'ambiente
KNOWLEDGE_PATH="${PROJECT_PATH}/../.agents/skills/ai-lab-dm"
```

### Stringhe con Divisori
```bash
# Virgola per liste
SUBDOMAINS="git,vault,mail,lab"
LLM_PROVIDERS="openai,groq,google,anthropic"
```

### Booleani
```bash
# true/false (lowercase)
IDE_ACCESS=true
```

### Porte
```bash
# Numeri interi
DEV_BOX_PORT=8081
CADDY_PORT=4430
```

### Secrets
```bash
# Mai committare in .env condiviso
OPENAI_API_KEY="sk-xxx-..."
GROQ_API_KEY="gsk-xxx-..."
```

## Override da Riga di Comando

Molti script accettano override:

```bash
# Usa variabile d'ambiente
PROJECT_PATH="/altro/percorso" source .env && ./scripts/01-config-iniziale.sh

# Override parametri
./scripts/08-llm-providers.sh test openai
./scripts/05-backup.sh --full --retention 7
```

## Esempio Configurazione Completa

```bash
# .env
PROJECT_NAME="ai-devel-lab"
PROJECT_PATH="/opt/arch/devel/workspace/myrepos/ai-devel-lab"
DOMAIN="lab.danielemaraschi.it"
SUBDOMAINS="git,vault,mail,lab"
SERVER_IP="100.89.99.65"
TAILNET_NAME="jackalope-inanga"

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

## Gestione interattiva: `ai-devel-lab config`

Tutti i parametri di `.env` si gestiscono dalla CLI, senza aprire il file a mano.
Lo schema (moduli, chiavi, tipi, default, descrizioni) sta in `config/config.schema.conf`;
il menu si genera da lì, quindi aggiungere un parametro = aggiungere una riga allo schema
(e una voce in `config/config.example.env`).

```bash
ai-devel-lab config                 # menu interattivo a moduli (default)
ai-devel-lab config list            # elenco moduli con numero di parametri
ai-devel-lab config show            # tutti i parametri (segreti mascherati ***)
ai-devel-lab config get <CHIAVE>    # stampa il valore
ai-devel-lab config set <CHIAVE> <VALORE>
ai-devel-lab config reset <CHIAVE>  # riporta al default dello schema
ai-devel-lab config validate        # controlla tipi (int/bool/enum) e obbligatorie
ai-devel-lab config edit            # apre .env nell'editor ($EDITOR, nano, vim, notepad)
ai-devel-lab config interactive     # come `config` senza argomenti
```

Moduli di configurazione (menu interattivo: scegli il modulo, poi la chiave):

| Modulo | ID | Parametri |
|---|---|---|
| Base, dominio e percorsi | `base` | PROJECT_NAME, LAB_ROOT, WORKSPACE_PATH, PROJECT_PATH, DOMAIN, SUBDOMAINS, TAILNET_NAME, SERVER_IP |
| Accesso, SSH e modalità | `access` | LAB_MODE, SERVER_NAME, SSH_USER, SSH_HOST, SSH_PORT, SSH_KEY |
| Container e servizi | `containers` | COMPOSE_FILE, DEV_BOX_NAME, GIT_SERVER_*, LLM_ROUTER_*, FREEMAPPI_*, CADDY_*, PORTAINER_PORT |
| Osservabilità e CI/CD | `observability` | MONITORING_DIR, CI_DIR, GITEA_API |
| Dev box | `devbox` | CONTAINER_TOOLS |
| Provider LLM | `llm` | LLM_PROVIDERS, OPENAI_API_KEY, GROQ_API_KEY, GOOGLE_API_KEY, ANTHROPIC_API_KEY |
| IDE/ADE | `ide` | IDE_ACCESS, ADE_PORT |
| Backup, segreti e knowledge | `backup` | BACKUP_PATH, SECRETS_PATH, KNOWLEDGE_PATH |
| Git e registry | `git` | GIT_LOCAL_URL, GIT_PUBLIC_URL |
| Logging | `logging` | LOG_LEVEL, LOG_RETENTION_DAYS |

Note:
- le chiavi di tipo `secret` (API key) sono mostrate come `***` e l'input non fa eco;
  nel menu, `-` svuota un valore, INVIO annulla;
- a ogni scrittura viene fatto un backup in `.env.bak` e il file resta `600`;
- `config set` valida il tipo: `int` (numero), `bool` (`true|false`), `enum` (`LAB_MODE` =
  `auto|local|remote`, `LOG_LEVEL` = `debug|info|warn|error`); chiave sconosciuta → errore rc=2;
- `AI_DEVEL_LAB_ENV=/path/.env ai-devel-lab config ...` opera su un file diverso (usato anche nei test CI);
- il `.env` modificato è quello del repo su cui gira la CLI: sul VPS è la configurazione operativa
  degli script; sul desktop contiene i parametri di connessione (`SSH_*`, `LAB_MODE`). Per allinearlo
  al server copialo a mano (mai incollarlo in chat/log).

## Validazione Parametri

Gli script validano automaticamente:

```bash
# Verifica variabili richieste
source .env && ./scripts/utils.sh check-required PROJECT_PATH DOMAIN SERVER_IP

# Verifica percorsi
./scripts/utils.sh validate-path "$PROJECT_PATH"
./scripts/utils.sh validate-path "/opt/arch/secrets"
```

## Template di Configurazione

Usa il template come base:

```bash
# Genera config da template
envsubst < config/config.example.env > .env

# Oppure copia manuale
cp config/config.example.env .env
```