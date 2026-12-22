---
name: lab-agent-development
description: "Agent development service: shared workspace, Gitea/GitHub, gh, dev toolbox, agent containers and ACP."
---

# Agent development environment

## Shared workspace

- `/opt/arch/devel/workspace` is mounted as `/workspace` in agents and ADE and as `/home/dev/workspace` in the dev box.
  It's not a git repo: it's a container of **subspaces** (`myrepos/`, `nexi/`, `studio/`…), each with independent repos.
- Agent conventions in `/workspace/AGENTS.md` and `/workspace/README.md`.
- Always work inside a repo; never `git init` the root.
- Shared skills in `/workspace/.agents/skills/ai-lab-dm/` (this tree).

## Git: two registries, distinct roles

- `origin` → **Gitea** (`gitea-lab:admin/<repo>.git`): daily work (commit, branch, PR).
  Reachable by agents via the `agents` network on `http://gitea:3000`; the `gitea-lab:` alias is rewritten in
  `insteadOf` inside `/opt/arch/agents/git/gitconfig`.
- `github` → GitHub `dandymi/<repo>`: source for cloning projects to study and showcase for publishing.
- Commit author: `Daniele Maraschi <d.maraschi@gmail.com>`.
- Single gitconfig for all agents: `/opt/arch/agents/git/gitconfig` (600) mounted read-only at
  `/run/git/gitconfig` with `GIT_CONFIG_GLOBAL=/run/git/gitconfig`. The Gitea token is in the rule
  `url.http://gitea:3000.insteadOf` (not in a credential helper: the mount is read-only). No setup for a new repo.
- No secrets in repos: credentials outside (`/opt/arch/secrets`, `/opt/arch/agents/git`).

## Push from the host (vps-agent)

The host user `agent` has no SSH keys for Gitea/GitHub and no `~/.ssh/config`: the `gitea-lab:` and
`git@github.com:` remotes fail with "Permission denied". To push **from the host**
(external SSH sessions only arrive as vps-agent):

- Gitea: `git push http://$(cat /opt/arch/secrets/gitea_token)@127.0.0.1:8082/admin/<repo>.git main`
  (the host port of Gitea is 8082->3000; one-off token in the URL, NEVER saved in `git remote`;
  mask the output with `sed` so the token isn't printed).
- GitHub: `git push https://dandymi:$(cat /opt/arch/secrets/github_token)@github.com/<owner>/<repo>.git main`
  (same rule: use-and-discard URL, masked output).
- Verify post-push via API: Gitea `GET /api/v1/repos/admin/<repo>/commits?limit=1` with
  `Authorization: token ***` GitHub `GET /repos/<owner>/<repo>/commits/main` with `Authorization: Bearer ***`
- Agent containers don't need it: they use the gitconfig with `insteadOf` already set.

## GitHub CLI: `gh` and `gh-nexi`

- In the `dev` box `gh` is a wrapper (`/usr/local/bin/gh`, `/opt/arch/devel/gh-wrapper.sh`) that resolves the token on the fly
  from the `/opt/arch/secrets/gh-hosts.conf` registry.
- `gh …` → `github.com`, account **dandymi**, token `/opt/arch/secrets/github_token`.
- `gh-nexi …` → `nexigroup.ghe.com`, account **CO09064**, token `/opt/arch/secrets/gh_nexi_token`;
  `gh-nexi` is a symlink to `/usr/local/bin/gh-host`, which sets host and token for that single call.
- Agents: `/run/git/dev gh …` and `/run/git/dev gh-nexi …`.
- Adding a client: token `secrets/gh_<client>_token` (600) + registry line + `gh-<client>` symlink.
  Rotation = overwrite the file (no rebuild).
- `GH_ENTERPRISE_TOKEN` is ignored by gh 2.107 if the host isn't in `hosts.yml`; `-R HOST/owner/repo` isn't
  reliable for GHE: use `gh-nexi` or `GH_HOST=nexigroup.ghe.com gh …`.

## Toolbox: heavy tools live only in `dev`

- Agent containers: high-frequency package — `jq`, `rg`, `fd`, `unzip`/`zip`, `make`/`g++`, `python3`+`venv`,
  `uv`, `tmux`, `sqlite3`, `rsync`, `ssh`, `curl`.
- Dev box `dev`: `pandoc`, `poppler-utils`, `tesseract`, `ffmpeg`, `imagemagick`, `sqlite3`, `psql`, `httpie`,
  `dig`, `yq`, `gh`, `uv`, `docker` CLI (host socket), `ncdu`, `shellcheck`, `python3`+venv, `openjdk-17`, `tmux`.
- Agents use `/run/git/dev <cmd>`: wrapper `/opt/arch/agents/git/dev` (755) over SSH on the `agents` network
  (dev:22), key `toolbox_ed25519`, `authorized_keys` restricted to `from="172.16.0.0/12,127.0.0.1"`.
  Preserves cwd and path (the workspace is mounted identically in the dev box too).
- Adding a tool = rebuild only `dev` (`docker compose build dev`), not the four agents.

## Agent containers (stack `agents`, network `agents`)

All: `/opt/arch/devel/workspace:/workspace`, `/opt/arch/agents/git:/run/git:ro`, env
`FREELM_API_KEY` + `LITELLM_KEY_<AGENT>`, `GIT_CONFIG_GLOBAL=/run/git/gitconfig`; they work in `/workspace`.
Model/gateway details in `lab-llm-access`; orchestration daemons in `lab-agent-workbench`.

- **hermes** (`hermes-agent:local`, container `hermes`) — Hermes Agent 1.0.4: foreground gateway + web UI
  `hermes-web-ui` 0.8.44 on 127.0.0.1:9120, ACP `hermes acp`. Bind `./hermes:/home/agent/.hermes`,
  `./hermes-web-ui:/home/agent/.hermes-web-ui`. Commands:
  `docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes …` (cron, fallback, update).
  Weather job for the default profile (weather_fetch 12h, Matita 08:00 Telegram), db in `./hermes/weather`.
  Web UI = npm package pinned in the Dockerfile: updating it in the container is lost on recreate.
  Compose PATH includes `/home/agent/.hermes/hermes-agent/.hermes/bin`; don't use `sh -lc` in wrappers.
- **agent-opencode** (`opencode-agent:local`, from `sprisa/opencode` + rsync/make/g++/python3/tmux/uv) — OpenCode,
  web/API 127.0.0.1:4096, ACP `opencode acp`; config `./opencode/home/.config/opencode/opencode.json`
  (freellmapi + litellm providers).
- **agent-pi** (`pi-agent:local`: `pi-coding-agent` + `pi-web` + `pi-acp`) — UI 127.0.0.1:30141,
  config `./pi/home/.pi/agent/models.json`.
- **agent-codex** (`codex-agent:local`: Codex CLI + `codex-acp`) — no port, container `sleep infinity`,
  config `./codex/home/.codex/config.toml` (litellm provider, `wire_api = "responses"`).
- **freellmapi** (`ghcr.io/tashfeenahmed/freellmapi`, 127.0.0.1:3040→3001, `./freellmapi/data`,
  `ENCRYPTION_KEY`; premium license active) — LLM router; if `ENCRYPTION_KEY` is lost the saved provider keys
  become unreadable. Details in `lab-llm-access`.

## Editor, ACP and access

- `.vscode/` in the workspace: `settings.json` (ACP integration via `docker exec -i`) and `tasks.json` (agent TUI/login).
- With ACP always use `docker exec -i`, **never** `-t`.
- Hermes ACP: `session/new` rejects `cwd=/home/dev/workspace` → use `/workspace`.
- Dev box reachable via SSH 2222 for VS Code Remote-SSH / JetBrains Gateway; agents live in the `agents`
  network containers and are run from their respective containers (or from the workbench).

## Test commands

```bash
docker exec agent-opencode sh -c 'cd /workspace && opencode run "ok"'
docker exec agent-codex   sh -c 'cd /workspace && codex exec --skip-git-repo-check "ok" </dev/null'
docker exec agent-pi      sh -c 'cd /workspace && pi -p "ok"'
docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes fallback check --live
```
