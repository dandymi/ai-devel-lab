# Changelog

Tutti i cambiamenti rilevanti di questo progetto sono documentati in questo file.
Formato basato su [Keep a Changelog](https://keepachangelog.com/it/1.0.0/) e [Semantic Versioning](https://semver.org/lang/it/).

## [Unreleased]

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
