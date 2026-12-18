# ADE (agentic development environment) landscape — verified Dec 2026

Selection rule for this host: candidate must run headless in a container AND serve a
browser UI that Caddy can reverse-proxy. Stars break ties, not acceptance.

| project | stars | license | web UI + container | verdict |
|---|---|---|---|---|
| OpenHands/OpenHands | 95.5k | MIT | docker, UI on :8000, drives its own agent plus Codex/Pi/OpenCode | install |
| getpaseo/paseo | 28k | Apache-2.0 | official image: daemon + bundled web UI on :6767, `PASEO_PASSWORD`, no telemetry | best turnkey |
| openchamber/openchamber | 13.7k | MIT | `ghcr.io/openchamber/openchamber`, :3000, `OPENCHAMBER_UI_PASSWORD`, bundles OpenCode | install |
| stablyai/orca | 182k | MIT | `orca serve` is headless, clients are desktop/iOS/Android only — **no browser UI** | reject for web |
| multica-ai/multica | 60k | source-available | Go+Next+Postgres compose | reject: mandatory telemetry to telemetry.multica.ai, not configurable |
| superset-sh/superset | 17k | MIT | Electron desktop (renamed Paradev) | reject: desktop |
| generalaction/emdash | 6.4k | Apache-2.0 | desktop; open half is "Classic", maintenance only | reject |
| asheshgoplani/agent-deck | 1.4k | MIT | TUI + `agent-deck web` on :8420 with token URL | optional |
| lonetis/agentor | 18 | MIT | docker workers + web dashboard | too small |

## Traps

- BloopAI/vibe-kanban (29k) shows "Vibe Kanban is sunsetting" in its own README — check the README
  banner before trusting a star count; the project is dead even though the repo still builds.
- Orca, the category leader by stars, is a **desktop app**: its "Remote Orca Server" only pairs
  client apps, so it cannot sit behind a reverse proxy. High stars alone does not imply a web UI.
- A "web UI" may be a hosted frontend that merely connects to your host (T3 Code via app.t3.codes):
  prefer the mode where the server serves the UI itself, or you depend on someone else's page.

## Orca as a DESKTOP client for agents that live on the host

Rejecting Orca for the web layer does not end it: when the operator already runs the desktop app,
the useful direction is the opposite one — their local Orca drives Orca on the server. One question
decides the mode: does the operator need Orca's Chat view?

| | SSH worktrees | Remote Orca Server |
|---|---|---|
| Setup | Settings → SSH → Add Target (host, port, user, key) → Test → create worktree with "Run on: <target>" | `orca-ide serve --bind <ts-ip> --pairing-address <ts-ip>` on the host, paste the printed pairing URL in Settings → Remote Orca Servers → Add server |
| Runtime owner | the laptop; the host only executes | the host — sessions survive the laptop sleeping, mobile can attach |
| Chat view | NOT available, terminals only ("Chat is not available for SSH workspaces") | available, including Hermes via `hermes acp` |
| What the host needs | reachable sshd + node-pty build deps where no prebuilt binary matches | its own Orca install + CLI, port reachable on the tailnet |

- Linux CLI is `orca-ide` (`/usr/bin/orca` belongs to GNOME's screen reader). An AppImage does not put
  the CLI on PATH by itself — Settings → General → Orca CLI does. A headless first launch is always
  `orca-ide serve …`; `--port` pins 6768, and a second instance on the same profile exits 3.
- `orca serve` accepts clients from LAN and Tailscale ranges by default (`100.64/10`, `fd7a:115c:a1e0::/48`)
  and refuses public addresses, so a tailnet host needs no proxy, no port-forward and no
  `--allow-public`. Treat the printed pairing URL as a credential.
- Supported agents already include Codex, OpenCode, Pi and Hermes (structured chat), so one client can
  drive every agent such a host runs. It cannot attach to their RUNNING sessions — it starts its own
  processes on the host it drives, which therefore needs those CLIs installed and pointed at the
  gateway. Say that before promising "Orca talks to my existing agents".
- Hermes chat needs Hermes ≥0.23 (it speaks ACP) and the pairing mode; over SSH only terminals.
- The host-side prerequisites are the same ones the dev box already meets: node 24, git, python3,
  make and g++ for node-pty.
- Orca works in git WORKTREES, so it is pointed at a REPOSITORY, never at the shared workspace root
  (a container of per-ambit repos, not a repo itself): on this host that means one project per repo
  under `myrepos/`, `nexi/`, … — confirm the clone exists before the desktop-side pairing, or the
  target has nothing to open.

## Where to look beyond GitHub

- gitlab.com API (`/api/v4/projects?search=...&order_by=star_count`) — thin but real (Adea lives there).
- codeberg.org API — returned nothing relevant.
- npm registry search (`registry.npmjs.org/-/v1/search`) — many ADEs ship only as npm CLIs; also the
  fastest way to confirm an install path (`t3`, `vibe-kanban`, `agentty`, `wicked-studio`, `relay-ide`).
- Landscape write-ups worth reading: tomrochette.com/agents/the-agentic-development-environment-landscape,
  the dev.to ADE table, adecomparison.com, agentgrid.sh.

## Deploying the candidates side by side

Vet by running them: one stack for all candidates, one loopback port per app (`127.0.0.1:30xx`),
one proxy route per app, the agent network and the shared workspace mounted into every service.
Evaluation then costs one browser tab each, and dropping the loser is a single service removal.
Per-app traps, all verified by running them:

- **Paseo** — the bundled web UI is OFF in the official image even though the image ships it: set
  `PASEO_WEB_UI_ENABLED=true`, otherwise the root returns a SvelteKit 403. The daemon also validates
  the `Host` header: without `PASEO_HOSTNAMES="<app>.<zone>,.<zone>"` the proxied request gets a
  403 `{"error":"Invalid Host header"}` while the same URL on loopback works. Base is Debian+node
  with user `paseo` (uid 1000) and `CODEX_HOME`/`CLAUDE_CONFIG_DIR` under its home, but the image
  ships NO agent CLIs — build a child image (`FROM ghcr.io/getpaseo/paseo:latest`, `USER root`,
  `npm i -g @openai/codex opencode-ai`, `USER paseo`).
- **OpenHands** — testato nel lab 17/12/2026 e rimosso lo stesso giorno: la build del runtime fallisce (apt con base nikolaik non-root), serve il prebuilt runtime:main (7,4 GB); eliminato per spazio.

- **T3 Code** — testato nel lab 17/12/2026 e rimosso lo stesso giorno: pairing one-shot funzionante ma si preferisce consolidare su Paseo/OpenChamber; eliminato per spazio.

- **OpenChamber** — `ghcr.io/openchamber/openchamber` on 3000, `OPENCHAMBER_UI_PASSWORD`, four bind
  mounts (`.config`, `.local`, `.ssh`, workspaces); it starts its own bundled OpenCode (`Detected
  OpenCode port: <n>` in the log), so it needs no agent container of yours.

- Every browser UI behind the proxy must know its own hostname: Paseo has `PASEO_HOSTNAMES`, pi has
  `PI_WEB_ALLOWED_HOSTS`, T3/OpenChamber accept any Host. A 403 whose body is the app's own error
  page is an allow-list problem; a 502 is a dead upstream. Read the body before touching Caddy.
- Prove by TITLE, not status: `curl -skL https://<name>/ | grep -o '<title>[^<]*</title>'` must show
  the app's own title. A 200 carrying someone else's page is exactly the squatted-:443 symptom.
