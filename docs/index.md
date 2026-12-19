---
name: ai-devel-lab
description: Use when creating/updating an AI dev environment project. Provides scripts for server configuration, container management, backup, knowledge sync, CI/CD, LLM providers, and IDE access.
tags:
  - ai
  - devops
  - docker
  - llm
  - ci-cd
categories:
  - devops
keywords:
  - ai development
  - llm
  - docker compose
  - backup
  - knowledge management
  - ci/cd
  - ide access
---

# ai-devel-lab - Ambiente di sviluppo AI completamente configurabile

Progetto per gestire l'intero ciclo di vita dell'ambiente di sviluppo server-based con supporto AI.

## Quando usare

- Creazione di nuovo ambiente di sviluppo AI su VPS
- Aggiornamento componenti dell'ambiente
- Generazione di scripts di gestione per server AI dev
- Parametrizzazione di percorsi, nomi, tools, organizzazione container

## Struttura del progetto

```
ai-devel-lab/
├── README.md                          # Panoramica progetto
├── LICENSE                            # Licenza MIT
├── AGENTS.md                          # Istruzioni per assistenti AI
├── config/
│   ├── config.example.env            # Template configurazione
│   ├── config.schema.conf            # Schema .env per `ai-devel-lab config`
│   ├── modules.conf                  # Catalogo moduli (priorità, dipendenze, passi, servizi)
│   ├── lab-state.example.json        # Schema dello state
│   └── lab-state.json                # Stato corrente (generato da ai-devel-lab)
├── bin/
│   ├── ai-devel-lab                  # CLI unica
│   ├── ai-devel-lab.ps1 / .cmd       # Wrapper Windows
├── scripts/
│   ├── 01-config-iniziale.sh         # Prima configurazione del server
│   ├── 02-creazione-containers.sh    # Deploy stack Docker
│   ├── 03-config-finale.sh           # Configurazione post-deploy
│   ├── 04-aggiornamenti.sh           # Aggiorna tutti i componenti
│   ├── 05-backup.sh                  # Sistema backup completo
│   ├── 06-knowledge-shared.sh        # Sincronizza knowledge condivisa
│   ├── 07-cd-ci-pipeline.sh          # Gestione pipeline CI/CD
│   ├── 08-llm-providers.sh           # Gestione provider LLM
│   ├── 09-ide-permesi.sh             # Configurazione IDE/ADE remoti
│   ├── 10-observability.sh           # Stack osservabilità
│   ├── 11-ci-runner.sh               # Runner Gitea Actions
│   └── utils.sh                      # Funzioni di utilità condivise
├── templates/                        # Stack (observability, gitea-runner) e 13 template CI/CD
├── docs/
│   ├── ARCHITTETTURA.md              # Architettura del progetto
│   ├── DEPLOYMENT.md                 # Guida al deployment
│   ├── PARAMETRIZZAZIONE.md          # Documentazione parametri
│   ├── CLIENT-SETUP.md               # Uso da Linux, macOS, Windows
│   ├── MODULI.md                     # Moduli concettuali e priorità
│   ├── OBSERVABILITY.md              # Prometheus/Grafana/Loki
│   ├── CI-CD.md                      # Pipeline e runner
│   ├── TEMPLATES.md                  # Template per stack
│   ├── SKILLS.md                     # Indice skill
│   └── TROUBLESHOOTING.md            # Risoluzione problemi
├── .agents/skills/                   # Skill per agenti AI (ai-lab-dm + altre 13 famiglie)
├── docs/SKILLS.md                    # Indice completo delle skill
└── .github/
    ├── workflows/ci.yml
    ├── ISSUE_TEMPLATE/
    ├── PULL_REQUEST_TEMPLATE.md
    └── dependabot.yml
```

## Uso rapido

```bash
cd "$PROJECT_PATH"   # default: $LAB_ROOT/devel/workspace/myrepos/ai-devel-lab

# 1. Copia config
cp config/config.example.env .env

# 2. Modifica .env
nano .env

# 3. Avvia il CLI (tutte le operazioni, stato aggiornato)
./bin/ai-devel-lab          # oppure: make install && ai-devel-lab

# Moduli concettuali con priorità e dipendenze:
ai-devel-lab modules
ai-devel-lab plan
ai-devel-lab apply --only llm,git

# Non interattivo:
ai-devel-lab status
ai-devel-lab run 03
ai-devel-lab json
```

## Componenti principali

| Componente | Porta | Descrizione |
|------------|-------|-------------|
| Caddy | 4430 | Reverse proxy con TLS ACME |
| Gitea | 3000 | Registry Git (sviluppo) |
| LiteLLM | 3050 | Router provider LLM |
| FreeLLMAPI | 3040 | Proxy API provider LLM |
| Dev Box | 8081 | ADE + strumenti sviluppo |
| Vaultwarden | 8200 | Gestione segreti |

## Variabili principali da parametrizzare

- `LAB_ROOT` - Radice dell'infrastruttura sul server (default `/opt/arch`)
- `WORKSPACE_PATH`, `PROJECT_PATH`, `BACKUP_PATH`, `KNOWLEDGE_PATH`, `SECRETS_PATH` - percorsi derivati
- `SERVER_NAME`, `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_KEY` - connessione al server
- `PROJECT_NAME` - Nome del progetto (default: ai-devel-lab)
- `DEV_BOX_NAME` - Nome container dev box
- `DOMAIN` - Dominio principale
- `SUBDOMAINS` - Sottodomini separati da virgola
- `LLM_PROVIDERS` - Provider LLM separati da virgola
- `IDE_ACCESS` - Abilita tunneling IDE (true/false)
- `LAB_MODE` - auto | local | remote
- `SSH_USER`, `SSH_HOST`, `SSH_PORT`, `SSH_KEY` - accesso remoto al VPS

## State e menu

- `config/lab-state.json` - aggiornato da `ai-devel-lab` a ogni apertura del menu e
  dopo ogni azione: client, modalità, raggiungibilità, Docker, container, ultimo backup, passi 01..09.
- Menu: 1..9 passi, 10 shell SSH, 11 modifica .env, 12 doctor, 0 esci.
- Agenti: usano `--json` / `--status` / `--run <id> [args]`.

## Scripts a disposizione

Ogni script può essere eseguito indipendentemente con `source .env`:

```bash
# Tutti gli script
source .env && ./scripts/{numero}-{nome}.sh [argomenti]

# Esempio: test provider LLM
source .env && ./scripts/08-llm-providers.sh test openai

# Esempio: backup solo config
source .env && ./scripts/05-backup.sh --configs
```

## Piattaforme supportate

Linux, macOS e Windows (WSL o Git Bash). Wrapper PowerShell `scripts/ai-devel-lab.ps1`
e `scripts/ai-devel-lab.cmd`; dettagli in `docs/CLIENT-SETUP.md`.

## Knowledge condivisa

La knowledge condivisa degli agenti si sincronizza automaticamente in:
- `.agents/skills/ai-lab-dm/` - Skill per agenti del lab
- Gitea repository `admin/knowledge.git`

## Pitfall comuni

1. **Mai committare .env** - Contiene segreti
2. **Permessi 600** sui file segreti
3. **Controlla porte** prima del deploy
4. **Backup prima di modifiche** importanti
5. **Aggiorna DOCUMENTAZIONE** dopo ogni modifica

## Riferimenti

- `docs/ARCHITTETTURA.md` - Dettaglio componenti
- `docs/DEPLOYMENT.md` - Guida passo-passo
- `docs/PARAMETRIZZAZIONE.md` - Tutti i parametri
- `docs/CLIENT-SETUP.md` - Uso da postazione
- `docs/TROUBLESHOOTING.md` - Problemi e soluzioni
- `docs/SKILLS.md` - Indice delle skill in `.agents/skills/`
- `docs/MODULI.md` - Moduli concettuali, priorità e comandi
