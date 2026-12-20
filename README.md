# ai-devel-lab - Ambiente di sviluppo AI completamente configurabile

Progetto per gestire l'intero ciclo di vita dell'ambiente di sviluppo server-based con supporto AI.
Tutto e' parametrizzato in `.env`: **radice del lab** (`LAB_ROOT`, default `/opt/arch`), percorsi
(`WORKSPACE_PATH`, `PROJECT_PATH`, `BACKUP_PATH`, `KNOWLEDGE_PATH`, `SECRETS_PATH`) e
**connessione al server** (`SERVER_NAME`, `SERVER_IP`, `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_KEY`).

## Struttura del progetto

```
ai-devel-lab/
├── README.md                      # Questo file
├── LICENSE                        # Licenza MIT
├── AGENTS.md                      # Istruzioni per assistenti AI
├── config/
│   ├── config.example.env         # Template configurazione
│   ├── config.schema.conf         # Schema .env per `ai-devel-lab config` (moduli, tipi, default)
│   ├── modules.conf               # Catalogo moduli (priorità, dipendenze, passi, servizi)
│   ├── modules.local.conf         # Override priorità locali (non versionato)
│   ├── lab-state.example.json     # Schema dello state
│   └── lab-state.json             # Stato corrente (generato da ai-devel-lab)
├── bin/
│   ├── ai-devel-lab               # CLI unica (Linux/macOS/Git Bash)
│   ├── ai-devel-lab.ps1 / .cmd    # Wrapper Windows (PowerShell / cmd)
├── Makefile                       # make install | lint | test | status
├── scripts/
│   ├── 01-config-iniziale.sh      # Prima configurazione del server
│   ├── 02-creazione-containers.sh # Deploy stack Docker
│   ├── 03-config-finale.sh        # Configurazione post-deploy
│   ├── 04-aggiornamenti.sh        # Aggiorna tutti i componenti
│   ├── 05-backup.sh               # Sistema backup completo
│   ├── 06-knowledge-shared.sh     # Sincronizza knowledge condivisa
│   ├── 07-cd-ci-pipeline.sh       # Gestione pipeline CI/CD
│   ├── 08-llm-providers.sh        # Gestione provider LLM
│   ├── 09-ide-permesi.sh          # Configurazione IDE/ADE remoti
│   ├── 10-observability.sh        # Stack Prometheus+Grafana+Loki+Alloy+cAdvisor
│   ├── 11-ci-runner.sh            # Runner Gitea Actions (act_runner) — stack ci
│   └── utils.sh                   # Funzioni di utilità condivise
├── docs/
│   ├── ARCHITTETTURA.md           # Architettura del progetto
│   ├── DEPLOYMENT.md              # Guida al deployment
│   ├── PARAMETRIZZAZIONE.md       # Documentazione parametri
│   ├── CLIENT-SETUP.md            # Uso da Linux, macOS, Windows
│   ├── MODULI.md                  # Moduli concettuali, priorità, comandi
│   ├── OBSERVABILITY.md           # Metriche, log, dashboard (Prometheus/Grafana/Loki)
│   ├── CI-CD.md                   # Pipeline, runner Gitea Actions, deploy
│   ├── TEMPLATES.md               # Template CI/CD per stack (13)
│   ├── SKILLS.md                  # Indice skill in .agents/skills
│   └── TROUBLESHOOTING.md         # Risoluzione problemi
├── templates/
│   ├── stacks/observability/      # compose+config Prometheus/Grafana/Loki/Alloy/cAdvisor
│   ├── stacks/gitea-runner/       # compose+config act_runner
│   ├── deploy/                    # 13 template CI/CD: 10 linguaggi + electron + cli + ai-harness
│   ├── maintenance/               # cleanup-monthly.sh: pulizia mensile VPS (cron) + README
│   └── backups/                   # backup-daily.sh + backup-offsite.sh (copia versionata) + README
├── .agents/skills/                # Skill per agenti AI (costruite e aggiornate ad oggi)
│   ├── ai-lab-dm/                 # Router del lab + 14 sotto-skill + references/
│   ├── brainstorming/ ...         # ...altre skill di metodo (14 famiglie, 88 file)
└── .github/
    ├── workflows/ci.yml           # CI
    ├── ISSUE_TEMPLATE/
    ├── PULL_REQUEST_TEMPLATE.md
    └── dependabot.yml
```

## Prerequisiti

- VPS Ubuntu 24.04+ con accesso SSH (utente non-root in gruppo docker)
- Linux, macOS, Windows (WSL2 o Git Bash; wrapper PowerShell incluso)
- Docker e Docker Compose V2

## Prima esecuzione

```bash
# 1. Copia il template di configurazione
cp config/config.example.env .env

# 2. Modifica .env con i tuoi valori (SSH_KEY, SSH_HOST, PROJECT_PATH, ...)
nano .env

# 3. Installa il comando nel PATH (~/.local/bin) e avvialo
make install
ai-devel-lab
```

Su Windows: `bin\ai-devel-lab.ps1` o `bin\ai-devel-lab.cmd` (usa Git Bash o WSL
automaticamente). Dettagli in [`docs/CLIENT-SETUP.md`](docs/CLIENT-SETUP.md).

## CLI (`ai-devel-lab`)

Un solo comando per tutte le operazioni (config iniziale, container, config finale,
aggiornamenti, backup, knowledge, CI/CD, provider LLM, IDE/ADE, shell SSH, doctor).

```bash
ai-devel-lab              # menu interattivo (default)
ai-devel-lab status       # stato del lab + aggiorna config/lab-state.json
ai-devel-lab run 03       # esegue un passo senza menu (01..11)
ai-devel-lab doctor       # diagnostica client/server
ai-devel-lab shell        # shell SSH sul server
ai-devel-lab json         # state in JSON
ai-devel-lab config       # configurazione interattiva a moduli (.env)
ai-devel-lab config list  # moduli di configurazione
ai-devel-lab config show  # mostra .env (segreti mascherati)
ai-devel-lab config set SSH_PORT 2222
ai-devel-lab config validate
ai-devel-lab init         # crea .env dal template

# Moduli concettuali (priorità, dipendenze, gestione separata)
ai-devel-lab modules              # elenco moduli con stato
ai-devel-lab module llm status    # dettaglio di un modulo
ai-devel-lab module llm apply     # esegue/avvia un modulo separatamente
ai-devel-lab module llm stop      # up | stop | restart | ps | logs
ai-devel-lab module llm priority 55   # cambia priorità (persistente)
ai-devel-lab plan                 # piano completo in ordine di priorità (dry-run)
ai-devel-lab apply --only llm,git # applica l'architettura (o solo alcuni moduli)
```

**CI/CD e osservabilità**: stack `ci` (act_runner) e `monitoring` (Prometheus, Grafana, Loki,
Alloy, node-exporter, cAdvisor); template di pipeline per 13 stack in `templates/deploy/`
(vedi `docs/CI-CD.md`, `docs/OBSERVABILITY.md`, `docs/TEMPLATES.md`).

I moduli sono dichiarati in `config/modules.conf` (`nome|priorità|dipendenze|passi|servizi|descrizione`),
vedi [`docs/MODULI.md`](docs/MODULI.md). `apply` percorre i moduli in ordine di priorità,
rispetta le dipendenze e salta ciò che è già a posto.

- **Moduli**: l'architettura è divisa in moduli concettuali (`host`, `stack`, `configure`,
  `network`, `data`, `llm`, `git`, `agents`, `security`, `monitoring`, `knowledge`, `ci`,
  `ide`, `backup`, `updates`), ciascuno con priorità e dipendenze, gestibile singolarmente
  (`ai-devel-lab module <nome> ...`) o in sequenza (`ai-devel-lab apply`).
- **Stato sempre aggiornato** in `config/lab-state.json`: a ogni apertura del menu
  e dopo ogni azione il CLI rileva raggiungibilità del server, Docker,
  container attivi, ultimo backup e passo eseguito, e propone il prossimo passo.
- **Locale o remoto**: se il progetto e' sotto `LAB_ROOT` esegue gli script sul VPS,
  altrimenti via SSH da qualsiasi postazione (`LAB_MODE=auto|local|remote`).
- **Tutta la configurazione e' parametrizzata** in `.env`: `LAB_ROOT` (default `/opt/arch`),
  `WORKSPACE_PATH`, `PROJECT_PATH`, `BACKUP_PATH`, `KNOWLEDGE_PATH`, `SECRETS_PATH` e la
  connessione al server (`SERVER_NAME`, `SERVER_IP`, `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_KEY`).
- Senza installazione: `./bin/ai-devel-lab ...` funziona comunque dal repository.

## Componenti principali

| Componente | Porta | Descrizione |
|------------|-------|-------------|
| Caddy      | 4430  | Reverse proxy con TLS ACME |
| Gitea      | 3000  | Registry Git (sviluppo) |
| LiteLLM    | 3050  | Router provider LLM |
| FreeLLMAPI | 3040  | Proxy API provider LLM |
| Dev Box    | 8081  | ADE + strumenti sviluppo |
| Vaultwarden| 8200  | Gestione segreti |
| Grafana    | 3300 (127.0.0.1) | Dashboard metriche+log (`grafana.lab…`, stack monitoring) |
| Prometheus | 9090 (127.0.0.1) | Metriche (stack monitoring) |
| Loki       | 3100 (127.0.0.1) | Log dei container (stack monitoring) |
| act-runner | —    | Runner Gitea Actions (stack ci) |

## Skill degli agenti (`.agents/skills/`)

Tutte le skill costruite e aggiornate per il lab sono versionate nel repository sotto
`.agents/skills/`, nella stessa struttura usata sul VPS
(`$WORKSPACE_PATH/.agents/skills` → `/opt/arch/devel/workspace/.agents/skills`).

- `ai-lab-dm/SKILL.md`: router per tipo di task (avvio, gestione ordinaria, servizi, supporto).
- `ai-lab-dm/lab-*/SKILL.md`: le 14 competenze del lab (bootstrap, service-management, tool-updates,
  host-maintenance, documentation, network-frontdoor, agent-development, agent-workbench,
  llm-access, data-protection, security-and-access, troubleshooting, shared-memory, handoff).
- `ai-lab-dm/references/*.md`: riferimenti tematici (Caddy, ADE, segreti/caveau, LLM gateway,
  migrazione host→container, disk reclamation, ...).
- Altre famiglie di skill di metodo: `brainstorming`, `writing-plans`, `executing-plans`,
  `subagent-driven-development`, `test-driven-development`, `verification-before-completion`,
  `using-git-worktrees`, `webapp-testing`, `browser-use`, `handoff`, `triage`, `skill-creator`,
  `find-skills`.
- Indice completo in [`docs/SKILLS.md`](docs/SKILLS.md).

Per allinearle al workspace condiviso sul VPS:

```bash
rsync -az --delete /opt/arch/devel/workspace/.agents/skills/ .agents/skills/
```

## Licenza

MIT License. Copyright (c) 2026 Daniele Maraschi. Vedi [`LICENSE`](LICENSE).
