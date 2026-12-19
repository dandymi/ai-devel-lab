# ARCHITETTURA - AI Dev Lab

## Panoramica

Progetto `ai-devel-lab` per la gestione completa di un ambiente di sviluppo server-based con supporto AI.

**Posizione:** `/opt/arch/devel/workspace/myrepos/ai-devel-lab`

## Struttura Componenti

```
┌─────────────────────────────────────────────────────────────────┐
│           FRONT DOOR (rete privata: Tailscale o direct)         │
│  100.89.99.65:443 → TCP → Caddy:4430 (HTTPS ACME deSEC)       │
│  100.89.99.65:9119 → TCP → Hermes Gateway:9120              │
└────────────────────────┬────────────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────────────┐
│                           CADDY                                  │
│                    (Reverse Proxy TLS)                           │
├─────────────────────────────────────────────────────────────────┤
│  Siti:                                                           │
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
│ Git Server   │ │ LLM Router   │ │ Segreti      │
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
       │ - Strumenti sviluppo         │
       │ - Workspace montato           │
       │ - Skill condivise           │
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
       │ Orchestrazione  │
       │ Agenti          │
       └────────┬────────┘
                │
       ┌────────▼────────┐
       │   PORTAINER     │
       │   Port 9000     │
       │ Monitoraggio    │
       └─────────────────┘
```

## Reti Docker

| Rete | Nome | Uso |
|------|------|-----|
| infra | ai-devel-lab_infra | Caddy, Vaultwarden, Portainer |
| common | ai-devel-lab_common | DB comuni (PostgreSQL) |
| devel | ai-devel-lab_devel | Gitea, Dev Box, Multica |
| agents | ai-devel-lab_agents | LiteLLM, FreeLLMAPI, Dev Box, Multica |

## Script Principali

| Script | Descrizione |
|--------|-------------|
| 01-config-iniziale.sh | Configurazione iniziale server |
| 02-creazione-containers.sh | Deploy stack Docker |
| 03-config-finale.sh | Configurazione post-deploy |
| 04-aggiornamenti.sh | Aggiorna componenti |
| 05-backup.sh | Backup completo |
| 06-knowledge-shared.sh | Sync knowledge condivisa |
| 07-cd-ci-pipeline.sh | Configurazione pipeline CI/CD |
| 08-llm-providers.sh | Gestione provider LLM |
| 09-ide-permesi.sh | Configurazione IDE/ADE |

## Variabili di Configurazione

Vedi `config/config.example.env`

Principale:
- `PROJECT_PATH` - Percorso progetto
- `PROJECT_NAME` - Nome progetto
- `DOMAIN` - Dominio principale
- `SUBDOMAINS` - Sottodomini separati da virgola
- `NETWORK_MODE` - `tailscale` (consigliato) o `direct` (SSH diretto, nessun Tailscale)
- `SERVER_IP` - IP/hostname del server per SSH e URL (tailnet o pubblico secondo `NETWORK_MODE`)
- `TAILNET_NAME` - opzionale, solo con `NETWORK_MODE=tailscale`
- `DEV_BOX_NAME` - Nome container dev
- `LLM_PROVIDERS` - Provider LLM separati da virgola
- `IDE_ACCESS` - Abilita tunneling IDE

## Knowledge Condivisa

Posizione: `/opt/arch/devel/workspace/.agents/skills/ai-lab-dm/`

Skill principali:
- `lab-bootstrap` - Avvio ambiente
- `lab-service-management` - Gestione container
- `lab-llm-access` - Provider LLM
- `lab-ide-permits` - Tunneling IDE
- `lab-cd-ci-pipeline` - CI/CD
- `lab-data-protection` - Backup
- `lab-network-frontdoor` - Caddy/Tailscale
- `lab-security-and-access` - Permessi
- `lab-tool-updates` - Aggiornamenti
- `lab-hosted-memory` - Memory persistenza
- `lab-troubleshooting` - Risoluzione problemi

## Accessi

| Servizio | URL | Porta |
|----------|-----|-------|
| Caddy HTTPS | https://lab.danielemaraschi.it | 443 |
| Gitea | https://git.lab.danielemaraschi.it | 3000 |
| Vaultwarden | https://vault.lab.danielemaraschi.it | 8200 |
| Dev Box | https://lab.lab.danielemaraschi.it | 8081 |
| Portainer | http://<IP>:9000 | 9000 |
| Hermes Gateway | http://<IP>:9120 | 9120 |

## Configurazione iniziale

```bash
cd /opt/arch/devel/workspace/myrepos/ai-devel-lab

# 1. Copia config
cp config/config.example.env .env

# 2. Modifica .env
nano .env

# 3. Esegui in ordine
source .env && ./scripts/01-config-iniziale.sh
source .env && ./scripts/02-creazione-containers.sh
source .env && ./scripts/03-config-finale.sh
```

## Aggiornamenti

```bash
# Aggiorna tutto
source .env && ./scripts/04-aggiornamenti.sh

# Solo backup
source .env && ./scripts/05-backup.sh --full

# Solo knowledge
source .env && ./scripts/06-knowledge-shared.sh

# Solo LLM providers
source .env && ./scripts/08-llm-providers.sh status
```

## Tunneling IDE

```bash
# Usa SSH config
ssh -F config/ssh-config dev-tunnel

# VS Code Remote SSH
# Host: dev-vscode

# Orca AppImage tunnel
./config/orca-setup.sh
```