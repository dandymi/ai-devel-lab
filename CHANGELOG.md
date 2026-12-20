# Changelog

Tutti i cambiamenti rilevanti di questo progetto sono documentati in questo file.
Formato basato su [Keep a Changelog](https://keepachangelog.com/it/1.0.0/) e [Semantic Versioning](https://semver.org/lang/it/).

## [Unreleased]

### Modificato

- LiteLLM: 11 rotte wildcard `provider/*` (freellmapi, gemini, groq, openrouter, nvidia_nim, mistral, minimax,
  zai, huggingface, vercel_ai_gateway, opencode-zen) e `check_provider_endpoint: true` (Model Discovery:
  `/v1/models` elenca ~1420 modelli); alias espliciti e fallback invariati. Documentato in
  `docs/TROUBLESHOOTING.md` (nuova sezione wildcard/discovery) e `docs/DEPLOYMENT.md`; skill aggiornate:
  `lab-llm-access` (rotte, naming, pitfall) e `lab-troubleshooting` (wildcard, discovery, errori quota).

### Corretto

- cAdvisor nello stack monitoring: `mem_limit` 160m → 384m e flag `--docker_only=true`,
  `--housekeeping_interval=15s`, `--disable_metrics=disk,diskIO`; dopo il reboot del 20/12 veniva
  OOM-killato in loop (restarts=7, memoria 127/160m). Ora stabile a ~59 MiB, 30 serie container su Prometheus.

### Aggiunto

- `templates/maintenance/update-check.py`: inventario settimanale **solo report** (cron `30 5 * * 1`) che
  scrive `/opt/arch/maintenance/tools-status.json` (tutti i tool con `current`, `available`, `status`
  `ok`/`da aggiornare` e parametri `update`) + `update-report.md`; copre apt, immagini vs registry,
  basi Dockerfile, npm nei container, pin `hermes-web-ui`, `opencode`, Hermes, Multica CLI.
- `templates/maintenance/update-tools.py`: legge `tools-status.json` e aggiorna i tool `da aggiornare`
  (`--dry-run`, `--only`), con backup giornaliero verificato, aggiornamento per tipo (apt, compose
  pull/up, rebuild Dockerfile/pin, hermes update, release CLI) e refresh del documento; **non in cron**.
- `templates/backups/`: copia versionata di `backup-daily.sh` e `backup-offsite.sh` con README
  (deploy, cron, esclusioni, verifica). Aggiunti gli exclude `monitoring/data/alloy` e `memory/pgdata`
  in entrambi gli script: erano la causa di `rc=2` sul tar locale (directory root-possedute) e di
  warning restic; backup manuale di verifica completato con `rc=0`.
- Host headless: `lightdm.service` disabilitato e mascherato (alias `display-manager.service` rimosso),
  `xrdp` resta attivo; documentato in `templates/maintenance/README.md`.
- `NETWORK_MODE=tailscale|direct`: Tailscale non è più obbligatorio. Con `direct` il lab si usa con
  SSH diretto su `SERVER_IP` (IP/hostname pubblico): `01` salta check/installazione Tailscale e le
  regole UFW 443 tcp/udp, `03` salta la configurazione Tailscale, `doctor` non richiede tailscale e
  i messaggi SSH sono orientati a firewall/porta/chiave. `TAILNET_NAME` è opzionale.
  Rimossi gli IP hard-coded (`100.89.99.65`) da CLI e script; `SERVER_IP` è obbligatorio e validato.
- `ai-devel-lab config`: gestione interattiva di tutto il `.env` organizzata in 10 moduli
  (`config/config.schema.conf`), validazione dei tipi, backup `.env.bak`, segreti mascherati;
  sotto-comandi `list | show | get | set | reset | validate | edit`, `AI_DEVEL_LAB_ENV` per
  operare su un file alternativo; test automatico in CI.
- Parametri `MONITORING_DIR`, `CI_DIR`, `GITEA_API` in `config.example.env` e schema.
- 3 dashboard Grafana provisionate in `templates/stacks/observability/grafana/provisioning/dashboards/`:
  `node-exporter.json` (host), `containers.json` (cAdvisor), `logs.json` (Loki, con variabili).
- Route Caddy `prometheus.lab.danielemaraschi.it` (UI Prometheus) e `alloy.lab.danielemaraschi.it` (debug Alloy).

## [1.3.0] - 2026-12-18

### Aggiunto

- **Osservabilità** (`scripts/10-observability.sh`, `templates/stacks/observability/`):
  stack `monitoring` con Prometheus, Grafana, Loki, Grafana Alloy, node-exporter, cAdvisor;
  datasource e dashboard provisionati; Grafana su `grafana.lab.danielemaraschi.it`.
- **CI/CD** (`scripts/11-ci-runner.sh`, `templates/stacks/gitea-runner/`):
  stack `ci` con `act-runner` (Gitea Actions) registrato su Gitea, label `ubuntu-latest` → `node:20-bookworm`.
- **13 template CI/CD** in `templates/deploy/`: nodejs-express, typescript-react-vite,
  python-fastapi, go-service, java-spring-boot, dotnet-webapi, rust-axum, php-laravel,
  ruby-rails, kotlin-gradle, electron, cli-cross, ai-harness (ci.yml + Dockerfile + README).
- Moduli `observability` (95) e `ci-runner` (115); passi `10`/`11` nello state (schema 3).
- Documentazione `docs/OBSERVABILITY.md`, `docs/CI-CD.md`, `docs/TEMPLATES.md`.

### Cambiato

- CI del progetto portabile su Gitea `act_runner` (pwsh/docker opzionali, `LAB_MODE=local` nei test CLI).

## [1.2.0] - 2026-12-18

### Aggiunto

- Architettura organizzata in **moduli concettuali** (`config/modules.conf`):
  `host`, `stack`, `configure`, `network`, `data`, `llm`, `git`, `agents`, `security`,
  `monitoring`, `knowledge`, `ci`, `ide`, `backup`, `updates`, ciascuno con priorità,
  dipendenze, passi (01..09) e servizi docker compose.
- Nuovi comandi CLI:
  - `ai-devel-lab modules` — elenco con priorità, stato passi/servizi, dipendenze pronte
  - `ai-devel-lab module <nome> status|apply|up|stop|restart|ps|logs|priority N` —
    gestione separata di ogni modulo
  - `ai-devel-lab plan` — piano completo (dry-run) in ordine di priorità
  - `ai-devel-lab apply [--only|--skip|--from|--priority|--dry-run|--yes|--force]` —
    esegue i moduli in ordine di priorità rispettando le dipendenze
- Override di priorità persistenti in `config/modules.local.conf` (gitignored) e al volo con
  `--priority nome=N`.
- Parametro `COMPOSE_FILE` (default `$PROJECT_PATH/docker-compose.yml`) per i servizi dei moduli.
- Voci di menu 13–15 (moduli, piano, apply) e guida `docs/MODULI.md`.

## [1.1.1] - 2026-12-18

### Aggiunto

- Tutte le skill costruite e aggiornate fino ad oggi, versionate in `.agents/skills/`:
  `ai-lab-dm` (router + 14 sotto-skill + 9 riferimenti) e le 13 famiglie di skill di metodo
  (`brainstorming`, `writing-plans`, `executing-plans`, `subagent-driven-development`,
  `test-driven-development`, `verification-before-completion`, `using-git-worktrees`,
  `webapp-testing`, `browser-use`, `handoff`, `triage`, `skill-creator`, `find-skills`).
- `docs/SKILLS.md`: indice completo delle skill e note di sincronizzazione con il workspace.

### Rimosso

- `knowledge/shared/` (vecchie copie parziali e superate delle skill del lab).

## [1.1.0] - 2026-12-18

### Cambiato

- `scripts/main.sh` diventa il CLI **`ai-devel-lab`** (`bin/ai-devel-lab`, wrapper Windows
  `bin/ai-devel-lab.ps1` / `.cmd`), con sottocomandi `menu`, `status`, `run`, `doctor`, `shell`,
  `json`, `config`, `init`, `version`, `help` e installazione in PATH con `make install`.
- Tutte le occorrenze di `/opt/arch` negli script sono parametrizzate tramite `LAB_ROOT`
  (con `WORKSPACE_PATH`, `PROJECT_PATH`, `BACKUP_PATH`, `KNOWLEDGE_PATH`, `SECRETS_PATH` derivati).
- Connessione al server parametrizzata: `SERVER_NAME`, `SERVER_IP`, `SSH_HOST`, `SSH_USER`,
  `SSH_PORT`, `SSH_KEY` usati da CLI, doctor e script SSH/tunnel (prima `agent`/`22`/IP erano fissi).

### Corretto

- `08-llm-providers.sh` e `09-ide-permesi.sh`: argomenti off-by-one in `add/remove/test` e
  `add/remove` tunnel.

## [1.0.0] - 2026-12-18

### Aggiunto

- Struttura base del progetto `ai-devel-lab` con scripting per tutte le fasi del laboratorio:
  configurazione iniziale, container, configurazione finale, aggiornamenti, backup,
  knowledge condivisa, pipeline CI/CD, provider LLM e permessi IDE/ADE.
- `scripts/main.sh`: menu unico con stato aggiornato in `config/lab-state.json`, modalità
  locale (VPS) o remota (SSH), utilizzo non interattivo (`--run`, `--status`, `--json`, `--doctor`).
- Wrapper per Windows: `scripts/main.ps1` e `scripts/main.cmd` (Git Bash / WSL).
- `AGENTS.md` con istruzioni per assistenti AI.
- Documentazione (`docs/`), skill per agenti (`knowledge/shared/`), licenza MIT.
- File standard di repository GitHub: CI, issue/PR template, Dependabot, sicurezza, contributi.
