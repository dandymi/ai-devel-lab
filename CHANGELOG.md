# Changelog

Tutti i cambiamenti rilevanti di questo progetto sono documentati in questo file.
Formato basato su [Keep a Changelog](https://keepachangelog.com/it/1.0.0/) e [Semantic Versioning](https://semver.org/lang/it/).

## [Unreleased]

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
