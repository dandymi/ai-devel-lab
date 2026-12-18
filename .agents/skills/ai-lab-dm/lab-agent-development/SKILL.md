---
name: lab-agent-development
description: "Servizio di sviluppo agenti: workspace condiviso, Gitea/GitHub, gh, toolbox dev, container agenti e ACP."
---

# Ambiente di sviluppo per agenti

## Workspace condiviso

- `/opt/arch/devel/workspace` è montato come `/workspace` in agenti e ADE e come `/home/dev/workspace` nel dev box.
  Non è un repo git: è un contenitore di **sottospazi** (`myrepos/`, `nexi/`, `studio/`…), ognuno con repo indipendenti.
- Convenzioni per gli agenti in `/workspace/AGENTS.md` e `/workspace/README.md`.
- Lavorare sempre dentro un repo; mai `git init` della root.
- Skill condivise in `/workspace/.agents/skills/ai-lab-dm/` (questo albero).

## Git: due registry, ruoli distinti

- `origin` → **Gitea** (`gitea-lab:admin/<repo>.git`): lavoro quotidiano (commit, branch, PR).
  Raggiungibile dagli agenti via rete `agents` su `http://gitea:3000`; l'alias `gitea-lab:` è riscritto in
  `insteadOf` dentro `/opt/arch/agents/git/gitconfig`.
- `github` → GitHub `dandymi/<repo>`: sorgente per clonare progetti da studiare e vetrina per pubblicare.
- Commit author: `Daniele Maraschi <d.maraschi@gmail.com>`.
- Gitconfig unica per tutti gli agenti: `/opt/arch/agents/git/gitconfig` (600) montata read-only in
  `/run/git/gitconfig` con `GIT_CONFIG_GLOBAL=/run/git/gitconfig`. Il token Gitea sta nel rule
  `url.http://gitea:3000.insteadOf` (non in credential helper: il mount è read-only). Nessun setup per nuovo repo.
- Nessun segreto nei repo: credenziali fuori (`/opt/arch/secrets`, `/opt/arch/agents/git`).

## GitHub CLI: `gh` e `gh-nexi`

- Nel `dev` box `gh` è un wrapper (`/usr/local/bin/gh`, `/opt/arch/devel/gh-wrapper.sh`) che risolve il token al volo
  dal registro `/opt/arch/secrets/gh-hosts.conf`.
- `gh …` → `github.com`, account **dandymi**, token `/opt/arch/secrets/github_token`.
- `gh-nexi …` → `nexigroup.ghe.com`, account **CO09064**, token `/opt/arch/secrets/gh_nexi_token`;
  `gh-nexi` è symlink a `/usr/local/bin/gh-host`, che imposta host e token per quella sola chiamata.
- Agenti: `/run/git/dev gh …` e `/run/git/dev gh-nexi …`.
- Aggiungere cliente: token `secrets/gh_<cliente>_token` (600) + riga registro + symlink `gh-<cliente>`.
  Rotazione = sovrascrivere il file (nessun rebuild).
- `GH_ENTERPRISE_TOKEN` è ignorato da gh 2.107 se l'host non è in `hosts.yml`; `-R HOST/owner/repo` non è
  affidabile per GHE: usare `gh-nexi` o `GH_HOST=nexigroup.ghe.com gh …`.

## Toolbox: i tool pesanti stanno solo nel `dev`

- Container agenti: pacchetto ad alta frequenza — `jq`, `rg`, `fd`, `unzip`/`zip`, `make`/`g++`, `python3`+`venv`,
  `uv`, `tmux`, `sqlite3`, `rsync`, `ssh`, `curl`.
- Dev box `dev`: `pandoc`, `poppler-utils`, `tesseract`, `ffmpeg`, `imagemagick`, `sqlite3`, `psql`, `httpie`,
  `dig`, `yq`, `gh`, `uv`, `docker` CLI (socket host), `ncdu`, `shellcheck`, `python3`+venv, `openjdk-17`, `tmux`.
- Gli agenti usano `/run/git/dev <cmd>`: wrapper `/opt/arch/agents/git/dev` (755) via SSH sulla rete `agents`
  (dev:22), chiave `toolbox_ed25519`, `authorized_keys` ristretta `from="172.16.0.0/12,127.0.0.1"`.
  Preserva cwd e path (il workspace è montato identico anche nel dev box).
- Aggiungere un tool = rebuild del solo `dev` (`docker compose build dev`), non dei quattro agenti.

## Container agenti (stack `agents`, rete `agents`)

Tutti: `/opt/arch/devel/workspace:/workspace`, `/opt/arch/agents/git:/run/git:ro`, env
`FREELM_API_KEY` + `LITELLM_KEY_<AGENTE>`, `GIT_CONFIG_GLOBAL=/run/git/gitconfig`; lavorano in `/workspace`.
Dettagli di modello/gateway in `lab-llm-access`; daemon di orchestrazione in `lab-agent-workbench`.

- **hermes** (`hermes-agent:local`, container `hermes`) — Hermes Agent 1.0.4: gateway in primo piano + web UI
  `hermes-web-ui` 0.8.44 su 127.0.0.1:9120, ACP `hermes acp`. Bind `./hermes:/home/agent/.hermes`,
  `./hermes-web-ui:/home/agent/.hermes-web-ui`. Comandi:
  `docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes …` (cron, fallback, update).
  Job meteo profilo default (weather_fetch 12h, Matita 08:00 Telegram), db in `./hermes/weather`.
  Web UI = pacchetto npm pinnato nel Dockerfile: aggiornarlo nel container si perde al recreate.
  PATH del compose include `/home/agent/.hermes/hermes-agent/.hermes/bin`; non usare `sh -lc` nei wrapper.
- **agent-opencode** (`opencode-agent:local`, da `sprisa/opencode` + rsync/make/g++/python3/tmux/uv) — OpenCode,
  web/API 127.0.0.1:4096, ACP `opencode acp`; config `./opencode/home/.config/opencode/opencode.json`
  (provider freellmapi + litellm).
- **agent-pi** (`pi-agent:local`: `pi-coding-agent` + `pi-web` + `pi-acp`) — UI 127.0.0.1:30141,
  config `./pi/home/.pi/agent/models.json`.
- **agent-codex** (`codex-agent:local`: Codex CLI + `codex-acp`) — nessuna porta, container `sleep infinity`,
  config `./codex/home/.codex/config.toml` (provider litellm, `wire_api = "responses"`).
- **freellmapi** (`ghcr.io/tashfeenahmed/freellmapi`, 127.0.0.1:3040→3001, `./freellmapi/data`,
  `ENCRYPTION_KEY`; licenza premium attiva) — router LLM; se si perde `ENCRYPTION_KEY` le chiavi provider salvate
  diventano illeggibili. Dettagli in `lab-llm-access`.

## Editor, ACP e accesso

- `.vscode/` nel workspace: `settings.json` (integrazione ACP via `docker exec -i`) e `tasks.json` (TUI/login agenti).
- Con ACP usare sempre `docker exec -i`, **mai** `-t`.
- Hermes ACP: `session/new` rifiuta `cwd=/home/dev/workspace` → usare `/workspace`.
- Dev box raggiungibile via SSH 2222 per VS Code Remote-SSH / JetBrains Gateway; gli agenti vivono nei container
  della rete `agents` e si eseguono dai rispettivi container (o dal workbench).

## Comandi di prova

```bash
docker exec agent-opencode sh -c 'cd /workspace && opencode run "ok"'
docker exec agent-codex   sh -c 'cd /workspace && codex exec --skip-git-repo-check "ok" </dev/null'
docker exec agent-pi      sh -c 'cd /workspace && pi -p "ok"'
docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes fallback check --live
```
