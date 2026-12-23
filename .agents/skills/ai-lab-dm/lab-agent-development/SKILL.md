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

## Git push access (VPS host vs workstation)

The two registries are reached differently from the VPS host user `agent` and from the desktop
workstation. Keep this matrix straight when setting up a new VPS (the per-VPS steps live in
`lab-bootstrap` §3, "Git registry access"):

| From → To | Gitea (`origin`) | GitHub (`github`) |
|---|---|---|
| VPS host `agent` | loopback HTTP `http://127.0.0.1:8082` + `gitea_token` (one-off, masked) | SSH key `~/.ssh/github_vps` (preferred); `github_token` in URL (flaky fallback) |
| Agent containers | shared gitconfig `insteadOf` → `http://gitea:3000` (token baked in, read-only mount) | not used directly |
| Desktop / workstation | SSH alias `gitea-lab:` → `git@100.89.99.65:admin/<repo>.git` (port 2221, key `ed25519.lab-gitea`) | SSH `git@github.com:dandymi/<repo>.git` (key `ed25519.github`, in `~/.ssh/config`) |

### Gitea reachability
- Gitea HTTP (container :3000) is published **only** on VPS loopback `127.0.0.1:8082`; Caddy (host net)
  is its only client. The desktop can't use `127.0.0.1:8082` (that is the desktop's own localhost).
- Gitea git-SSH is published on the Tailscale IP `100.89.99.65:2221→22`. That is how the desktop pushes
  to Gitea: the `gitea-lab:` SSH alias (remote `gitea-lab:admin/<repo>.git`).

### VPS host `agent` user (external SSH sessions arrive as vps-agent)
- **Gitea** — no Gitea SSH key on the host; push over loopback HTTP with the token, one-off in the URL,
  never saved in `git remote`, mask the output so the token isn't printed:
  `git push http://$(cat /opt/arch/secrets/gitea_token)@127.0.0.1:8082/admin/<repo>.git main`.
- **GitHub — preferred: dedicated SSH key.** The host has `/home/agent/.ssh/github_vps` (registered on
  GitHub, e.g. titled "vps-lab (agent) — <repo>"), wired via `/home/agent/.ssh/config`:
  ```
  Host github.com
      HostName github.com
      User git
      IdentityFile ~/.ssh/github_vps
      IdentitiesOnly yes
  ```
  and the repo remote in colon form: `git remote set-url github git@github.com:dandymi/<repo>.git`.
  Then `git push github main` works with no token. (Register the public key from the workstation with
  `gh ssh-key add /path/to/github_vps.pub --title "vps-lab (agent) — <repo>"`.)
- **GitHub — fallback (flaky):** `git push https://dandymi:$(cat /opt/arch/secrets/github_token)@github.com/dandymi/<repo>.git main`.
  The PAT is valid (API `GET /user` → 200, login `dandymi`) but its git-HTTPS auth intermittently returns
  `401 "Invalid username or token"` under rapid-fire; prefer SSH, or add a few-seconds backoff between pushes.

### Desktop / workstation
- `~/.ssh/config` aliases: `Host gitea-lab` (HostName 100.89.99.65, Port 2221, User git,
  `IdentityFile ~/.ssh/ed25519.lab-gitea`, IdentitiesOnly) and `Host github.com` (`IdentityFile ~/.ssh/ed25519.github`,
  IdentitiesOnly). Desktop clone remotes: `origin` → `gitea-lab:admin/<repo>.git`,
  `github` → `git@github.com:dandymi/<repo>.git` (colon form). Both `git push origin main` and
  `git push github main` then work with no extra flags.

- Verify post-push via API: Gitea `GET /api/v1/repos/admin/<repo>/commits?limit=1` with
  `Authorization: token <gitea_token>`; GitHub `GET /repos/dandymi/<repo>/commits/main` with `Authorization: Bearer <github_token>`.
- Agent containers don't need any of this: they use the shared gitconfig with `insteadOf` already set.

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

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] All `agents`-stack containers are up and a smoke test returns ok in each agent (opencode `run "ok"`, codex `exec "ok" </dev/null`, pi `-p "ok"`, hermes `fallback check --live` shows ready with a latency).
- [AT2] `gh` in the dev box resolves host+token per client (`gh` -> dandymi, `gh-nexi` -> CO09064) and the shared gitconfig makes Gitea pushes work with no per-repo setup.
- [AT3] A push to a git remote succeeds from the intended origin (VPS loopback for Gitea / SSH for GitHub; `gitea-lab`/`github` aliases from the workstation).
