---
name: lab-agent-workbench
description: "Human interfaces and agent orchestration: Multica (multi-agent web), ADE stack, VS Code/ACP, Orca desktop."
---

# Agent workbench

Services that give the human an interface to the lab agents: multi-agent panel, web ADE, remote editor.

## Multi-agent orchestration (Multica)

Deployed in the **devel** stack (`/opt/arch/devel/docker-compose.yml`, same project `devel`).
- URL: **https://multica.lab.danielemaraschi.it** (web) and **https://multica-api.lab.danielemaraschi.it** (API/daemon).
- Containers:
  - `multica-db` — `pgvector/pgvector:pg17`, DB `multica`, user `multica`, bind data `./multica/pgdata`
    (no port; owner uid 999 postgres).
  - `multica-backend` — `ghcr.io/multica-ai/multica-backend:latest`, `127.0.0.1:8080:8080`, uploads
    `./multica/uploads`, networks `devel` + `agents`.
  - `multica-web` — `ghcr.io/multica-ai/multica-web:latest`, `127.0.0.1:3000:3000`, `HOSTNAME=0.0.0.0`,
    `REMOTE_API_URL=http://multica-backend:8080`, network `devel`.
- Secrets in `/opt/arch/devel/.env`: `MULTICA_JWT_SECRET`, `MULTICA_DB_PASSWORD`, `MULTICA_VCS_SECRET` (600).
- Backend env: `DATABASE_URL=postgres://multica:***@multica-db:5432/multica?sslmode=disable`,
  `JWT_SECRET`, `FRONTEND_ORIGIN` and `MULTICA_APP_URL` = app URL, `MULTICA_PUBLIC_URL` = API URL,
  `CORS_ALLOWED_ORIGINS` = app URL, `ALLOW_SIGNUP=true`, `MULTICA_VCS_INTEGRATION_ENABLED=true` +
  `MULTICA_VCS_SECRET_KEY`, `MULTICA_TRUSTED_PROXIES=127.0.0.1/32`, `RATE_LIMIT_TRUSTED_PROXIES=127.0.0.1/32`.
- ghcr images **private**: login `dandymi` with `/opt/arch/secrets/github_token`
  (`TOKEN=$(cat /opt/arch/secrets/github_token); echo "$TOKEN" | docker login ghcr.io -u dandymi --password-stdin`,
  from the `dev` container with the Docker socket). Correct names: `ghcr.io/multica-ai/multica-backend` and `.../multica-web`
  (not `multica`/`multica-frontend`).
- Caddy route: `multica.lab`: `/ws`, `/ws/*`, `/api/daemon/ws`, `/health` → 8080 with `flush_interval -1`,
  the rest → 3000; `multica-api.lab` → 8080 with `flush_interval -1`.
- **Daemon in the agent containers** (one "computer" per container, provider runtime present in the container):

  | Container | Device name | Runtime | Persistent CLI/config |
  |---|---|---|---|
  | `agent-opencode` | `vps-opencode` | `opencode` | `/home/opencode/.local/bin/multica`, `~/.multica/config.json` (bind `./opencode/home`) | Provider: **LiteLLM** (`litellm/auto`) |
  | `agent-pi` | `vps-pi` | `pi` | `/home/node/.local/bin/multica` (bind `./pi/home`) | Provider: **LiteLLM** (`litellm/auto`) |
  | `agent-codex` | `vps-codex` | `codex` | `/home/node/.local/bin/multica` (bind `./codex/home`) | Provider: **LiteLLM** (`litellm/auto`) |
  | `hermes` | `vps-hermes` | `hermes` | `/home/agent/.hermes/multica/multica`, config `./hermes-multica:/home/agent/.multica`, workspace `/home/agent/.hermes/multica_workspaces` |

- Internal server URL of the daemons: **`http://multica-backend:8080`** (containers can't reach the tailnet HTTPS URL
  :443; same Docker network). App URL: `https://multica.lab.danielemaraschi.it`.
- Auth/onboarding: `multica setup self-host --server-url http://multica-backend:8080 --app-url
  https://multica.lab... --remote` inside a container (device flow: opens URL `/cli/authorize?code_challenge=…`,
  approve from a logged-in browser, paste the code in the interactive terminal via `tmux`). Then copy
  `~/.multica/config.json` (token) into the persistent homes of the other containers.
- **Email not configured** (SMTP/Resend empty): the registration/login verification codes are in the
  backend logs: `docker logs multica-backend 2>&1 | grep "Verification code" | tail`; short validity, regenerate if expired.
- Persistence across automatic restarts: `/opt/arch/agents/docker-compose.yml` uses entrypoint/command wrapper `sh -c`
  that starts the daemon if the binary exists and then `exec`s the original process (`/usr/local/bin/entrypoint.sh`,
  `pi-web ...`, `sleep infinity`, hermes gateway). Hermes: volume `./hermes-multica:/home/agent/.multica` and
  no `sh -lc` in the wrapper (PATH reset loses hermes).
- Checks: `docker exec agent-opencode sh -c 'multica daemon status'`, `... 'multica runtime list'`,
  `... 'multica daemon logs -n 30'`; restart `docker exec agent-opencode sh -c '/home/opencode/.local/bin/multica daemon restart'`.
  Stale runtimes after a recreate: `multica runtime delete <id>` (without `--cascade` if no agent is linked).
- Account: data in PostgreSQL `multica`, table `public.user` (+ `member`); password not plaintext.
  `ALLOW_SIGNUP=true` is still active: to close registrations set `ALLOW_SIGNUP=false` in
  `/opt/arch/devel/.env` and `docker compose up -d` (not `restart`).
- Gitea integration: `MULTICA_VCS_INTEGRATION_ENABLED=true` + VCS key; configure the Forgejo/Gitea provider
  in the settings if you need the repos.
- `curl https://multica-api.lab.../health` → `{"status":"ok"...}`; API root 404 is normal;
  `/api/config` shows `daemon_server_url`/`daemon_app_url`.

## Web ADE (stack `ade`)

Directory `/opt/arch/ade` (compose, `.env` 600 with passwords), network `ade` + `agents`, shared workspace:
- **ade-openhands** (`ghcr.io/all-hands-ai/openhands`) `127.0.0.1:3021` — mounts docker.sock,
  `extra_hosts: host.docker.internal:host-gateway`, volume `/.openhands`; **currently no auth** (open item).
- **ade-paseo** (`paseo-agent:local`) `127.0.0.1:3022` — requires `PASEO_HOSTNAMES` (otherwise 403 Invalid Host),
  `PASEO_PASSWORD` in `.env`.
- **ade-openchamber** (`ghcr.io/openchamber/openchamber`) `127.0.0.1:3023` — `OPENCHAMBER_UI_PASSWORD`.
- Consolidation: ~10.5 GB of images, keep the favorites and remove the rest only after the user chooses.
- Adding an ADE: loopback port, Caddy route, ade+agents networks, workspace, `.env` password; never `0.0.0.0`.

## Remote editor and desktop

- **VS Code Remote-SSH / JetBrains Gateway** on the dev box (`ssh dev@100.89.99.65 -p 2222`), shared workspace;
  `.vscode/settings.json` integrates ACP via `docker exec -i` (never `-t`), `tasks.json` for agent TUI/login.
  Hermes ACP requires cwd `/workspace` (not `/home/dev/workspace`).
- **Orca desktop** (local AppImage): local ADE; uses its own agents and **cannot** call the VPS
  agent containers directly. It stays a desktop tool; for orchestration on the VPS we use Multica. If you use Orca,
  keep the bare minimum locally (repos and agents live on the VPS; access via SSH 2222 or web UI).
- Agent web UIs: Hermes `hermes.lab:9120`, OpenCode `opencode.lab:4096`, Pi `pi.lab:30141`. All use **LiteLLM** as primary provider.

## Evaluating new workbenches/ADEs

Install candidates **in parallel** (distinct loopback ports, Caddy route, shared network+workspace),
verify page, login/password, workspace access, logs, footprint; present the data and let the
user choose; remove the losers only after authorization.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] Multica web/API are reachable at the lab URL: `/health` returns 200 and `multica runtime list` returns runtimes in an agent container.
- [AT2] The ADE (paseo/openchamber) logs in with the configured password and the shared workspace is accessible; footprint/log check passes.
- [AT3] Any new workbench/ADE evaluation produced a documented pros/cons recommendation before anything was installed.
