# Evolution: devera as a desktop / web tool with a per-module tool library

**Status: draft proposal for decision — 22/12/2026**

## 1. Goal

`devera` today is a bash CLI + `.env` + numbered scripts (`01..11`) with a fixed module catalog:
every module means one specific tool (network = Caddy, llm = LiteLLM + FreeLLMAPI, git = Gitea, …).
The user drives it from a terminal and edits `.env` by hand.

Target product:

- a **cross-platform desktop application (Electron)** or a **web application** (same UI, same engine);
- to prepare **one or more remote servers** (VPS) as **AI-assisted development environments**;
- the **modular architecture stays**, but every module owns a **library of tools**: the user picks
  the implementation they know (e.g. Caddy *or* Traefik *or* Nginx Proxy Manager) and the engine
  compiles the choices into a validated plan, applies it over SSH and keeps per-server state.

Non-goals (for now): host-level virtualization, Kubernetes, non-Linux targets, multi-user SaaS
with tenants/roles; the tool manages your own servers.

## 2. Core concepts

| Concept | Meaning |
|---|---|
| **Module (slot)** | A capability of the architecture. Same modules as today: lifecycle (`host`, `stack`, `configure`) + services (`network`, `data`, `llm-provider`, `git`, `agents`, `security`, `monitoring`, `knowledge`, `ci`, `ide`, `backup`, `updates`). |
| **Tool** | A concrete implementation that fills a module (e.g. module `network` → tools `caddy`, `traefik`, `nginx-proxy-manager`). Defined by a declarative manifest. |
| **Catalog** | Versioned library of modules + tools (YAML manifests + assets: compose fragments, templates, scripts) shipped with the app. Users may add local catalog entries. |
| **Blueprint** | Per-server selection: which tool (with options) for each module. A small YAML file, the single source of truth; committable to git. |
| **Target** | A remote server (SSH host/port/user/key, tailnet address, labels). The app keeps an inventory of targets; each target has a blueprint + a state. |
| **Plan** | Ordered list of actions (create/update/remove) computed from blueprint + catalog + current state; always previewable (dry-run). |
| **Executor** | Runs the plan on the target over SSH (idempotent steps with checks), streams logs, updates state. |

### Tool manifest (example)

```yaml
# packages/catalog/modules/llm-provider/tools/litellm.yaml
id: litellm
module: llm-provider            # slot it fills
name: LiteLLM
description: LLM governance gateway: virtual keys, budgets, fallbacks, spend logs.
tags: [gateway, openai-compatible]
provides:                        # capabilities other tools may require
  - llm.openai-compatible
  - llm.virtual-keys
  - llm.spend
requires:                        # cross-module/tool requirements (resolved by the planner)
  - module: data
    tool: postgres
    optional: true
resources:                       # used for sizing estimates in the UI
  ram_mb: 300
  disk_gb: 4
  image_gb: 3.8
options:
  - key: port
    type: int
    default: 4000
  - key: model_aliases
    type: list
    default: [auto, fusion]
services:                        # compose services this tool contributes
  - litellm
actions:
  install:                       # ordered, idempotent steps executed on the target
    - render: compose/litellm.yaml.tpl -> /opt/arch/gateway/docker-compose.yml
    - run: docker compose -f /opt/arch/gateway/docker-compose.yml up -d litellm
  verify:
    - http: { url: http://127.0.0.1:3050/health/liveliness, expect: 200 }
  update:
    - image_pull: litellm
  remove: []
```

### Blueprint (example)

```yaml
# per-server blueprint (saved in the app and/or as blueprint.yaml on the server)
name: lab-prod
target: vps-1
modules:
  network:  { tool: caddy,   options: { domain: lab.danielemaraschi.it, tls: tailscale } }
  data:     { tool: postgres }
  llm-provider: { tool: [litellm, freellmapi] }
  git:      { tool: gitea }
  agents:   { tool: [hermes, opencode, pi, codex] }
  ide:      { tool: vscode-remote }
  security: { tool: vaultwarden }
  backup:   { tool: restic-pcloud }
```

## 3. Architecture

### One core, three clients

```
                ┌──────────────────────────────┐
                │   packages/core (engine)     │
                │  catalog · resolver ·        │
                │  planner · executor · state  │
                └───────▲───────▲───────▲──────┘
                        │       │       │
        ┌───────────────┘   ┌───┘       └──────────────┐
        │                   │                          │
  packages/cli        apps/server (Fastify)      apps/desktop (Electron)
  devera        REST + SSE + static UI     main: core in-process,
  plan/apply/status   `devera serve`       renderer: same UI
                            │                          │
                            └────────► apps/web ◄──────┘
                                  React + TS + Vite SPA
```

- **Desktop (Electron)**: main process imports `core`, starts a local HTTP/SSE API on `127.0.0.1`
  and loads the same SPA as the web app; renderer has no Node privileges. Packaged with
  electron-builder: Linux AppImage/deb, Windows NSIS, macOS dmg.
- **Web**: `devera serve` starts the same API + static UI (localhost by default, optional token).
  Runs where SSH keys live — the operator's machine, or a management VPS.
- **CLI**: same engine, scriptable/CI-friendly; keeps the `devera` command name.

### Proposed repository layout (pnpm workspaces)

```
devera/
├── apps/
│   ├── desktop/          Electron main + preload + electron-builder config
│   ├── web/              SPA shared by Electron renderer and browser
│   └── server/           Fastify API + SSE logs + static hosting
├── packages/
│   ├── core/             catalog loader/validator, resolver, planner, ssh executor, state
│   ├── catalog/          module + tool manifests (YAML) and assets (templates, scripts)
│   ├── cli/              `devera` binary (commander)
│   └── shared/           types, zod schemas, resource/sizing helpers
├── docs/
└── legacy/               current scripts/ bin/ config/ during migration (until ported)
```

### Execution model

- The client (desktop or web server) owns **SSH connectivity**; target servers need nothing but
  a normal SSH account with Docker (as today) — no agent daemon to deploy.
- Actions are rendered locally from catalog templates and executed on the target via SSH
  (`ssh2` in Node, multiplexed session, streaming output). Steps are shell/docker compose
  commands with explicit **verify** checks; nothing needs bash on the user's machine
  (Windows works without WSL/Git Bash).
- State per target (applied tools, options, file hashes, last plan) is stored locally in the
  app's config dir; an optional `state.json` can be kept on the server too.
- Secrets never enter blueprints or state: they stay in the target's secret files/env
  (same conventions as today: `/opt/arch/secrets`, 600) and are referenced by name.

### UI flows

1. **Targets** — add a server (SSH key, host, port, optionally tailnet), test connection, list all servers.
2. **Architecture composer** — one card per module; a selector lists the module's tools with
   description, requirements, alternatives; preset templates (Minimal, Full AI lab, Custom);
   live dependency validation (e.g. `ci/act-runner` requires `git/gitea`) and
   resource estimate (RAM/disk) from the manifests.
3. **Plan** — diff of what will change on the target (create/update/remove steps), dry-run.
4. **Apply** — progress per step with streamed logs; post-checks; report of what changed.
5. **Operations** — dashboard per server: running services, health, pending updates, backup status, logs.

## 4. Tool library — initial slots and candidate tools

The current stack becomes the **reference tools** (same ids/config → parity with today);
candidates are added over time. The user picks among tools they know.

| Module | Reference (today) | Candidate tools to add |
|---|---|---|
| `network` | Caddy + Tailscale | Traefik, Nginx Proxy Manager, Cloudflare Tunnel, none (IP:port) |
| `llm-provider` | LiteLLM + FreeLLMAPI | implemented local runtimes: Ollama, LM Studio (llmster), llama.cpp server, vLLM, LocalAI; candidate: OpenRouter proxy |
| `git` | Gitea | implemented: Forgejo, GitLab CE, hosted-only (GitHub / GitLab.com / Codeberg); candidate: Gogs |
| `agents` | Hermes, OpenCode, Pi, Codex, Multica | implemented CLI agents: Claude Code, Gemini CLI, Qwen Code, Copilot CLI, Crush, Aider, Goose; every agent selected explicitly |
| `ide` | VS Code Remote-SSH, OpenChamber, Orca | code-server, Orca server, none |
| `security` | Vaultwarden | implemented: HashiCorp Vault, OpenBao, Consul KV, Infisical, SOPS + age, Docker Swarm secrets |
| `data` | PostgreSQL 18, MySQL 8.4 | implemented: MariaDB, Oracle Free, SQL Server Express, MongoDB, Redis, Neo4j, Qdrant, Chroma, pgvector |
| `monitoring` | Portainer + Prometheus/Grafana/Loki stack (unified monitoring + observability) | implemented: Grafana standalone, ELK (Elasticsearch + Logstash + Kibana), Netdata, Uptime Kuma; candidates: Dockge, Komodo, Zabbix |
| `knowledge` | shared knowledge sync (Hindsight) | Obsidian-git, Wiki.js, none |
| `ci` | Gitea Actions + act_runner (unified ci + ci-runner) | implemented: Forgejo Runner, GitLab Runner, GitHub Actions runner, Jenkins, Woodpecker CI |
| `backup` | restic → pCloud | restic → S3, rsync → NAS, none |
| `updates` | update-check + update-tools | built-in only |
| `host` | UFW, Docker, Tailscale | direct SSH (no Tailscale) |

## 5. Alternatives considered

### A. Engine language / runtime

| Option | Pros | Cons |
|---|---|---|
| **TypeScript / Node monorepo (recommended)** | Same language as Electron and the web UI; shared types; zod schema validation of the catalog; strong test story (vitest); ssh2 works cross-platform; one repo, one CI | Existing bash must be ported or wrapped as remote recipes; Node runtime in CI/CLI |
| Bash core kept on the target, Electron as thin SSH front-end | Fastest first version; reuses ~4.6k lines of scripts | Catalog logic hard in bash; harder to validate/estimate/plan; UI would duplicate rules; weak testability |
| Python core (FastAPI/CLI) + Electron shell or browser | Fast dev, good schema ecosystem | Two toolchains (Python + Electron packaging); bundling a Python runtime in the desktop app |

**Recommendation**: TypeScript monorepo, with the existing bash scripts entered in the catalog as
`run` steps / recipe assets first (parity now), and ported tool-by-tool over time.

### B. Execution model

| Option | Pros | Cons |
|---|---|---|
| **Direct SSH from client (recommended)** | No component to install on targets; works with existing servers; keys stay local; matches today's model | Client must have SSH reachability (tailnet or IP); long actions require stable connection (mitigated by `tmux`/`nohup` wrapper) |
| Agent daemon on the target (`labd` over REST) | UI can reconnect; server-side scheduling | Must deploy/upgrade/maintain the agent on every server; more attack surface |

### C. Front-end stack

**Recommendation**: React + TypeScript + Vite SPA served both by `apps/server` and inside Electron.
Alternative: Svelte — equivalent outcomes, smaller bundle, smaller ecosystem. Not worth a separate
decision unless there is a preference.

### D. Packaging

Electron + electron-builder: AppImage/deb (Linux), NSIS (Windows), dmg (macOS, unsigned in CI initially).
Auto-update via electron-updater (GitHub Releases or generic feed).

## 6. Migration plan

| Phase | Deliverable | Definition of done |
|---|---|---|
| **0 — Foundations** | pnpm workspace skeleton (`apps/*`, `packages/*`), zod schema for module/tool/blueprint, catalog loader, CI (lint + typecheck + test), docs | `pnpm test` green; schema validates a sample catalog |
| **1 — Core + CLI parity** | Catalog with the current stack as reference tools (caddy, litellm, freellmapi, gitea, hermes/opencode/pi/codex, postgres/mysql, vaultwarden, observability, portainer, knowledge, ci, backup, updates, ide); resolver + planner; SSH executor; `targets`, `plan`, `apply`, `status`; `import-legacy` (reads existing `.env` + `lab-state.json`) | `plan` against a fresh Ubuntu 24.04 target matches the legacy output; dry-run on the existing lab reports only expected diffs |
| **2 — Web UI** | Server inventory, composer with per-module tool picker + dependency validation + resource estimate, plan preview, apply with streamed logs, status dashboard | Full flow usable from a browser against a disposable VPS |
| **3 — Desktop** | Electron shell embedding core + shared SPA; electron-builder targets (AppImage/deb, NSIS, dmg); auto-update | Installable artifacts for Linux/Windows/macOS from CI |
| **4 — Library growth** | Additional tools per module (second/third options), presets (Minimal / Full / Custom), contribution guide | At least 2 tools for `network`, `llm-provider`, `git`, `ide`, `backup`, `monitoring` |

Migration rules: legacy mode stays usable during phases 1–3 (`legacy/` folder); state format change
is additive (`.env` + `lab-state.json` → `blueprint.yaml` + `state.json`, import one-way).

## 7. Risks and mitigations

- **Porting bash logic is the bulk of the work** → keep scripts as remote recipe assets in Phase 1;
  port tool by tool, never big-bang.
- **Idempotency / partial failures** → every action has `verify`; state tracks what succeeded;
  plan recalculates the diff.
- **Config sprawl across tools** → one option schema per tool, validated; blueprint only records
  choices, generated files live on the target and are regenerated from templates.
- **Testing needs a real target** → local fixture: Ubuntu container with sshd + docker (or a
  disposable VPS) driven in integration tests; unit tests cover resolver/planner snapshots.
- **Secrets** → never in blueprint/state/logs; redaction in logger; env files 600 on target.

## 8. Decisions needed

1. **Engine**: TypeScript monorepo (recommended) — or keep bash core + thin front-end?
2. **Execution**: direct SSH from the client (recommended) — or target-side agent daemon?
3. **Front-end**: React + Vite SPA shared by web and Electron (recommended).
4. **Tool library**: confirm the slot vocabulary (§2) and that the current stack is imported as the
   reference tools with the candidates in §4 as the initial roadmap.
5. **Start**: Phase 0 + Phase 1 after approval; legacy CLI stays available meanwhile.

## 9. Decision log and status (22/12/2026)

- **Engine**: TypeScript / Node monorepo — approved.
- **Execution**: direct SSH from the client for now — approved. The design must leave the door open
  to an optional, non-binding **remote agent**: a small daemon installable on the VPS that the web
  or desktop UI talks to over HTTP. In the code this is the `Transport` interface
  (`packages/core/src/transport.ts`); a future `HttpTransport` implements it without touching
  planner or executor.
- **Slot vocabulary**: keeping the current modules for now; a revision is planned later.
- **Current stack**: good starting point; imported as the reference tool library and improved
  incrementally (parity first via legacy scripts as recipe actions, then ported tool by tool).
- **Phase 0 — foundations**: DONE — pnpm workspace (`packages/{shared,catalog,core,cli}` +
  `apps/{server,web,desktop}`), zod schemas, catalog loader + validation, biome/tsc/vitest,
  CI job for the node workspace, docs.
- **Phase 1 — core + CLI**: DONE — reference catalog (17 modules, 26 tools), resolver
  (defaults, requirements, capabilities, conflicts, ordering), planner (install/update/remove vs
  state), executor with `LocalTransport` and `SshTransport`, state/targets store,
  `import-legacy`, CLI (`catalog`, `targets`, `import-legacy`, `plan`, `apply`, `status`).
  Legacy `bin/devera` remains untouched and usable.
- **Next** (after the Phase 2/3 base): populate the dashboard sections (Activity, Operations,
  Agents & tools), Help page, real tool actions with legacy-script parity, optional remote-agent
  transport with a custom protocol.
- **Rename (22/12/2026)**: the project is now **Devera — Development Remote AI**. All references in
  docs, code and scripts use the new name (`devera` CLI, `@devera/*` packages, `DEVERA_*`
  environment variables, `devera.toml`).
- **Configuration file**: every piece of information managed by the tool (targets, blueprints,
  state) lives in a **single TOML file** (`devera.toml`), read/written atomically by the core store
  and shared transparently by the CLI, the web UI and the desktop app (same schema, same APIs).
- **Remote agent protocol**: the optional agent to install on VPS targets is not required to be
  HTTP-based; a **custom communication protocol** will be defined later. The `Transport` interface
  keeps the engine independent from the protocol.
- **Phase 2 base (web PWA) + Phase 3 base (Electron) — 22/12/2026**: `apps/server` (Fastify API on
  the TOML config + dashboard with per-server resource prerequisites), `apps/web` (React SPA/PWA:
  dashboard sections to populate, Settings window mapping the whole config file, minimal menu with
  Settings/Updates/About/Help placeholder), `apps/desktop` (Electron shell embedding the same API/UI,
  native menu, electron-updater auto-update management, electron-builder targets). CLI gains `serve`.
