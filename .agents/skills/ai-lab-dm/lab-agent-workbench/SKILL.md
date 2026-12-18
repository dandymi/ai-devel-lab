---
name: lab-agent-workbench
description: "Interfacce umane e orchestrazione agenti: Multica (web multi-agente), stack ADE, VS Code/ACP, Orca desktop."
---

# Workbench degli agenti

Servizi che danno all'uomo un'interfaccia verso gli agenti del lab: pannello multi-agente, ADE web, editor remoto.

## Orchestrazione multi-agente (Multica)

Deploy nello stack **devel** (`/opt/arch/devel/docker-compose.yml`, stesso progetto `devel`).
- URL: **https://multica.lab.danielemaraschi.it** (web) e **https://multica-api.lab.danielemaraschi.it** (API/daemon).
- Container:
  - `multica-db` — `pgvector/pgvector:pg17`, DB `multica`, utente `multica`, dati bind `./multica/pgdata`
    (nessuna porta; owner uid 999 postgres).
  - `multica-backend` — `ghcr.io/multica-ai/multica-backend:latest`, `127.0.0.1:8080:8080`, uploads
    `./multica/uploads`, reti `devel` + `agents`.
  - `multica-web` — `ghcr.io/multica-ai/multica-web:latest`, `127.0.0.1:3000:3000`, `HOSTNAME=0.0.0.0`,
    `REMOTE_API_URL=http://multica-backend:8080`, rete `devel`.
- Segreti in `/opt/arch/devel/.env`: `MULTICA_JWT_SECRET`, `MULTICA_DB_PASSWORD`, `MULTICA_VCS_SECRET` (600).
- Env backend: `DATABASE_URL=postgres://multica:${MULTICA_DB_PASSWORD}@multica-db:5432/multica?sslmode=disable`,
  `JWT_SECRET`, `FRONTEND_ORIGIN` e `MULTICA_APP_URL` = app URL, `MULTICA_PUBLIC_URL` = API URL,
  `CORS_ALLOWED_ORIGINS` = app URL, `ALLOW_SIGNUP=true`, `MULTICA_VCS_INTEGRATION_ENABLED=true` +
  `MULTICA_VCS_SECRET_KEY`, `MULTICA_TRUSTED_PROXIES=127.0.0.1/32`, `RATE_LIMIT_TRUSTED_PROXIES=127.0.0.1/32`.
- Immagini ghcr **private**: login `dandymi` con `/opt/arch/secrets/github_token`
  (`TOKEN=$(cat /opt/arch/secrets/github_token); echo "$TOKEN" | docker login ghcr.io -u dandymi --password-stdin`,
  dal container `dev` col socket Docker). Nomi corretti: `ghcr.io/multica-ai/multica-backend` e `.../multica-web`
  (non `multica`/`multica-frontend`).
- Route Caddy: `multica.lab`: `/ws`, `/ws/*`, `/api/daemon/ws`, `/health` → 8080 con `flush_interval -1`,
  il resto → 3000; `multica-api.lab` → 8080 con `flush_interval -1`.
- **Daemon nei container agenti** (un "computer" per container, runtime del provider presente nel container):

  | Container | Device name | Runtime | CLI/config persistente |
  |---|---|---|---|
  | `agent-opencode` | `vps-opencode` | `opencode` | `/home/opencode/.local/bin/multica`, `~/.multica/config.json` (bind `./opencode/home`) | Provider: **LiteLLM** (`litellm/auto`) |
  | `agent-pi` | `vps-pi` | `pi` | `/home/node/.local/bin/multica` (bind `./pi/home`) | Provider: **LiteLLM** (`litellm/auto`) |
  | `agent-codex` | `vps-codex` | `codex` | `/home/node/.local/bin/multica` (bind `./codex/home`) | Provider: **LiteLLM** (`litellm/auto`) |
  | `hermes` | `vps-hermes` | `hermes` | `/home/agent/.hermes/multica/multica`, config `./hermes-multica:/home/agent/.multica`, workspace `/home/agent/.hermes/multica_workspaces` |

- Server URL interno dei daemon: **`http://multica-backend:8080`** (i container non raggiungono l'URL HTTPS tailnet
  :443; stessa rete Docker). App URL: `https://multica.lab.danielemaraschi.it`.
- Autenticazione/onboarding: `multica setup self-host --server-url http://multica-backend:8080 --app-url
  https://multica.lab... --remote` dentro un container (flusso device: apre URL `/cli/authorize?code_challenge=…`,
  si approva da browser loggati, si incolla il codice nel terminale interattivo via `tmux`). Poi copia
  `~/.multica/config.json` (token) negli home persistenti degli altri container.
- **Email non configurata** (SMTP/Resend vuoti): i codici di verifica di registrazione/login sono nei log del
  backend: `docker logs multica-backend 2>&1 | grep "Verification code" | tail`; validità breve, rigenerare se scade.
- Persistenza avvio automatico: `/opt/arch/agents/docker-compose.yml` usa entrypoint/command wrapper `sh -c`
  che avvia il daemon se il binario esiste e poi `exec` del processo originale (`/usr/local/bin/entrypoint.sh`,
  `pi-web ...`, `sleep infinity`, hermes gateway). Hermes: volume `./hermes-multica:/home/agent/.multica` e
  niente `sh -lc` nel wrapper (reset PATH perde hermes).
- Controlli: `docker exec agent-opencode sh -c 'multica daemon status'`, `... 'multica runtime list'`,
  `... 'multica daemon logs -n 30'`; restart `docker exec agent-opencode sh -c '/home/opencode/.local/bin/multica daemon restart'`.
  Runtime stantii dopo recreate: `multica runtime delete <id>` (senza `--cascade` se nessun agente legato).
- Account: dati in PostgreSQL `multica`, tabella `public.user` (+ `member`); password non in chiaro.
  `ALLOW_SIGNUP=true` è ancora attivo: per chiudere le iscrizioni impostare `ALLOW_SIGNUP=false` in
  `/opt/arch/devel/.env` e `docker compose up -d` (non `restart`).
- Integrazione Gitea: `MULTICA_VCS_INTEGRATION_ENABLED=true` + chiave VCS; configurare provider Forgejo/Gitea
  nelle impostazioni se servono i repo.
- `curl https://multica-api.lab.../health` → `{"status":"ok"...}`; root API 404 è normale;
  `/api/config` mostra `daemon_server_url`/`daemon_app_url`.

## ADE web (stack `ade`)

Directory `/opt/arch/ade` (compose, `.env` 600 con password), rete `ade` + `agents`, workspace condiviso:
- **ade-openhands** (`ghcr.io/all-hands-ai/openhands`) `127.0.0.1:3021` — monta docker.sock,
  `extra_hosts: host.docker.internal:host-gateway`, volume `/.openhands`; **oggi senza auth** (punto aperto).
- **ade-paseo** (`paseo-agent:local`) `127.0.0.1:3022` — richiede `PASEO_HOSTNAMES` (altrimenti 403 Invalid Host),
  `PASEO_PASSWORD` in `.env`.
- **ade-openchamber** (`ghcr.io/openchamber/openchamber`) `127.0.0.1:3023` — `OPENCHAMBER_UI_PASSWORD`.
- Consolidamento: ~10,5 GB di immagini, tenere i preferiti e rimuovere il resto solo dopo scelta dell'utente.
- Aggiungere un ADE: loopback port, route Caddy, reti ade+agents, workspace, password `.env`; mai `0.0.0.0`.

## Editor remoto e desktop

- **VS Code Remote-SSH / JetBrains Gateway** sul dev box (`ssh dev@100.89.99.65 -p 2222`), workspace condiviso;
  `.vscode/settings.json` integra ACP via `docker exec -i` (mai `-t`), `tasks.json` per TUI/login agenti.
  Hermes ACP richiede cwd `/workspace` (non `/home/dev/workspace`).
- **Orca desktop** (AppImage locale): ADE locale; usa i propri agenti e **non** può chiamare direttamente i
  container agenti del VPS. Resta strumento desktop; per l'orchestrazione sul VPS si usa Multica. Se si usa Orca,
  tenere il minimo in locale (repo e agenti stanno sul VPS; accesso via SSH 2222 o web UI).
- Web UI degli agenti: Hermes `hermes.lab:9120`, OpenCode `opencode.lab:4096`, Pi `pi.lab:30141`. Tutti usano **LiteLLM** come provider primario.

## Valutare nuovi workbench/ADE

Installare i candidati **in parallelo** (porte loopback distinte, route Caddy, rete+workspace condivisi),
verificare pagina, login/password, accesso al workspace, log, footprint; presentare i dati e far scegliere
all'utente; rimuovere i perdenti solo dopo autorizzazione.
