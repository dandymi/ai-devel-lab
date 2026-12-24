# Development guide — Devera v2 (engine, catalog, CLI)

**Devera — Development Remote AI**: prepare one or more remote servers as AI-assisted development
environments. The repository hosts two generations side by side:

- **legacy v1** — the bash CLI (`bin/devera`, `scripts/01..11`, `config/`, `templates/`): still
  usable and unchanged, installed with `make install`;
- **v2** — the TypeScript monorepo (`packages/*`, `apps/*`): catalog-driven engine with a
  per-module tool library, a single TOML configuration file, planner, transports and CLI.

## Prerequisites

- Node.js >= 20 (24.24 tested; `engines.node` in `package.json`)
- pnpm 12.15.0 — pinned in `packageManager`; `corepack enable && corepack prepare pnpm@12.15.0 --activate`
- `.npmrc` sets `save-exact=true` (dependencies are exact versions, no `^`) and `engine-strict=true`
  (install fails on an unsupported Node/pnpm); `pnpm-lock.yaml` is committed and CI installs with
  `--frozen-lockfile`.

## Quick start

```bash
pnpm install --frozen-lockfile
pnpm check          # canonical gate: build + tests + typecheck + lint (what CI runs)
pnpm test           # build + vitest for every package that has tests
pnpm build          # tsc for every package (topological order) + vite build of apps/web
pnpm typecheck      # tsc --noEmit for every package (src + tests) and apps
pnpm lint           # biome check (lint + format + import order), root JSON included
pnpm lint:fix       # biome check --write
```

`pnpm check` is the single command to run before committing. Type rules: `strict` plus
`noUncheckedIndexedAccess` (`tsconfig.base.json`, `apps/web/tsconfig.json`); test folders are
typechecked through `tsconfig.test.json` in every package that has tests. Formatting/lint rules:
Biome 2.6.11 `preset: "recommended"` (root JSON files included); only two rules are deliberately
relaxed — `style/noNonNullAssertion` (array/regex indexing after explicit bounds checks) and
`suspicious/noTemplateCurlyInString` (tests assert literal `${VAR}` strings).

The CLI runs from the built output (`packages/cli/dist/index.js`, binary name `devera`):

```bash
pnpm cli --help
# or: node packages/cli/dist/index.js --help
```

> pnpm runs build scripts only for allow-listed packages (see `allowBuilds` in
> `pnpm-workspace.yaml`: `esbuild`, `ssh2`, `cpu-features`, `electron`, `electron-winstaller`).

## Repository layout

```
packages/
  shared/   @devera/shared   zod schemas (module, tool, blueprint, state, target, config) + option coercion
  catalog/  @devera/catalog  loader, validation, and the catalog data (modules/, assets/)
  core/     @devera/core     resolver, planner, executor, transports (local/ssh), TOML config store,
                             dashboard projection (buildDashboard), legacy import
  cli/      @devera/cli      `devera` command (catalog, targets, import-legacy, plan, apply, status)
apps/
  server/   @devera/server   Fastify API (config TOML, catalog, dashboard, updates) + static hosting
  web/      @devera/web      React + Vite SPA / PWA: dashboard, Settings window, menu (Settings/Updates/About/Help)
  desktop/  @devera/desktop  Electron shell: embeds the API, native menu, electron-updater, electron-builder
docs/
  EVOLUTION.md    proposal + decisions (desktop/web product, tool library, agent protocol)
  DEVELOPMENT.md  this guide
bin/, scripts/, config/, templates/   legacy v1 (still usable)
devera.example.toml   example of the single TOML configuration file
```

## Where the logic belongs

Each workspace package has one role and may only depend on the layers below it. The rules are
enforced by `packages/core/test/boundaries.test.ts`, which scans every source file for imports and
compares them with the `@devera/*` entries declared in each `package.json` (a violation fails
`pnpm test`):

| Layer | Package | Owns | May import |
|---|---|---|---|
| Schemas | `packages/shared` | zod schemas (module, tool, blueprint, target, state, config), option coercion | only `zod` |
| Data | `packages/catalog` | catalog loader/validation + YAML manifests and template assets | `@devera/shared`, `yaml`, `zod` |
| Engine | `packages/core` | resolver, planner, executor, transports (local/SSH), TOML store, legacy import, `buildDashboard` | `@devera/shared`, `@devera/catalog`, `smol-toml`, `ssh2` |
| Commands | `packages/cli` | argument parsing and output formatting only | `@devera/*`, `commander` |
| HTTP | `apps/server` | Fastify routes, validation of request bodies, static hosting, update providers | `@devera/shared`, `@devera/catalog`, `@devera/core`, `fastify`, `@fastify/static` |
| UI | `apps/web` | React components, fetch calls, formatting; no business rules | React, Vite (no `@devera/*`) |
| Shell | `apps/desktop` | Electron window, native menu, auto-updater wiring | `@devera/server`, `electron`, `electron-updater` |

Rules of thumb:

- New domain logic (anything that decides *what* to install, *which* resources are needed, *how*
  state is stored) goes in `packages/core` (or `shared` if it is purely a schema/type) and gets a
  unit test there. Example: the dashboard projection lives in `packages/core/src/dashboard.ts`
  (`buildDashboard(config, catalog)`); the HTTP route only loads config+catalog and serializes.
- `apps/server` never imports the UI or Electron; `apps/web` never imports `@devera/*` (it talks to
  `/api/*` through `src/api.ts`); `apps/desktop` only talks to `@devera/server`.
- Deep imports into another package's `src/` are forbidden: always use the package entry point.
- CLI commands stay thin: parse flags → call core → print. No filesystem/TOML logic in `packages/cli`.
- When adding a dependency, put it in the package that uses it (exact version: `save-exact=true` is
  set in `.npmrc`) and update the table above and the boundary test if a new edge is intended.

## Apps — web (PWA) and desktop (Electron)

```bash
pnpm build                                        # packages + server + web + desktop
node packages/cli/dist/index.js serve             # web edition → http://127.0.0.1:4310 (API + PWA)
pnpm --filter @devera/desktop start              # desktop edition (Electron)
```

- **API (`apps/server`)**: `GET /api/meta`, `GET /api/schema`, `GET|PUT /api/config`,
  `GET|PUT /api/config/raw`, `GET /api/catalog`, `GET /api/dashboard` (per-server **resource
  prerequisites** computed from the blueprint tools), `GET /api/updates`, `POST /api/updates/check`,
  `POST /api/updates/install`.
  `startServer({ configPath, catalogDir, staticDir, mode, version, updateProvider })`.
- **Web (`apps/web`)**: dashboard with sections (Servers with RAM/disk/images per configured server;
  Activity, Operations, Agents & tools are placeholders to populate); **Settings** window mapping the
  whole `devera.toml` (Settings, Targets, Blueprints with tool picker per module + option fields,
  State read-only, Raw TOML); minimal menu: Settings, Updates, About, Help (placeholder). PWA:
  `public/manifest.webmanifest`, `public/sw.js` (offline app shell, API network-only), icons.
- **Desktop (`apps/desktop`)**: Electron main starts the same API in-process on `127.0.0.1`
  (ephemeral port), loads the same SPA, native menu (Settings, Check for Updates, About, Help, View)
  sending `menu-action` to the renderer via preload (`window.devera.onMenuAction`). Automatic
  updates with electron-updater (packaged builds only; publish config on GitHub `dandymi/devera`);
  electron-builder targets: AppImage/deb, NSIS, dmg. In dev: `DEVERA_CONFIG` selects the TOML file.
  electron-updater is CommonJS: loaded via dynamic `import()` and `default.autoUpdater`.
  If the Electron binary is missing: `node apps/desktop/node_modules/electron/install.js`.

### Agent CLI tool belt (module `init-host`, tool `baseline`)

Step 01 (`scripts/01-initial-config.sh`, wrapped by `init-host/baseline`) installs, next to the
base host packages, a CLI tool belt for the AI agents running on the server:

| Category | Packages (apt) |
|---|---|
| Search / navigate | `ripgrep` (`rg`), `fd-find` (`fd` via `/usr/local/bin` symlink), `fzf`, `tree`, `zoxide` |
| Read / parse | `bat` (`bat` symlink — Debian ships `batcat`), `jq`, `yq`, `sqlite3`, `shellcheck` |
| Git / GitHub / build | `git`, `git-delta` (`delta`), `gh`, `just`, `hyperfine`, `direnv`, `tmux`, `htop`, `rsync`, `zip`, `unzip`, `curl`, `wget`, `build-essential`, `pkg-config` |
| Python | `python3`, `python3-venv`, `pipx`, `uv` + `uvx` (system-wide, `UV_INSTALL_DIR=/usr/local/bin`; wrapper if uvx missing) |
| Toolchains | `mise` (official apt repo), `cargo`/`rustc` (rustup system-wide `/usr/local/cargo`, profile minimal), `bun` (`BUN_INSTALL=/usr/local`), `chezmoi` (`get.chezmoi.io`) |
| Structural & HTTP | `ast-grep`/`sg`, `difft` (difftastic), `hurl`/`hurlfmt`, `lnav`, `oha`, `git-cliff`, `dive` — latest GitHub release assets for `x86_64`/`aarch64` |

- The list is parameterized in `.env` as `AGENT_CLI_PACKAGES` (space-separated apt packages;
  default in `config/config.example.env`, schema in `config/config.schema.conf`). Each package is
  installed on its own, so a package missing from the distribution only logs a warning.
- Tools outside apt are installed by `install_agent_cli_extras` into `/usr/local/bin` (idempotent:
  skipped when the command already exists); release assets are resolved from the GitHub API with
  `github_latest_tag` and installed by `install_github_release` / per-tool helpers. Failures only
  log a warning, never abort the step.
- **Agents are made aware of the tools** through `AGENT-CLI-TOOLS.md` in the shared workspace
  (`$LAB_ROOT/devel/workspace/AGENT-CLI-TOOLS.md`, next to `AGENTS.md`): the single source is the
  catalog asset `packages/catalog/assets/init-host/agent-cli-tools.md`, rendered by the
  `init-host/baseline` tool (render action) and copied by legacy step 01
  (`publish_agent_tool_notes`). When setting up a new agent, point its instructions at that file.
- Step 01 also checks the **SSH user** (`SSH_USER` in `.env`): creates it when missing, adds it to
  the `docker` and `sudo` groups and reports whether sudo works **passwordless** (non-interactive
  apply over SSH needs it; the script prints the `/etc/sudoers.d` line to add).
- Step 01 installs **Docker Engine** when missing (`get.docker.com`) and the Compose plugin, then
  enables the service. `init-host/baseline` verify checks `docker info`, `docker compose version`,
  that the SSH user can use sudo, `$LAB_ROOT` and `rg`/`jq`/`fd`/`bat` on PATH.
- The module was renamed from `host` to `init-host` (id and blueprint key); `stack` requires it.

### LLM providers — local runtimes and gateways (`llm-provider`)

The `llm-provider` module (ex `llm`, priority 50, multi-tool) collects every way to serve models
to the agents. All tools declare `llm.openai-compatible`, so the agents' optional dependency
(`llm-provider` capabilities `llm.openai-compatible`) is satisfied by any of them.

| Tool | Role | Endpoint (127.0.0.1) | Notes |
|---|---|---:|---|
| `litellm` | gateway (reference) | `port` 3050 | virtual keys, budgets, fallbacks, spend |
| `freellmapi` | free-tier provider router | `port` 3040 | optional, needs `litellm` |
| `ollama` | local runtime (Docker) | `port` 11434 | pulls `model` (default `qwen2.5-coder:7b`) after install |
| `llamacpp` | llama.cpp server (Docker) | `port` 8080 | GGUF via `-hf` (`model_hf`), `ctx_size`, `n_gpu_layers` |
| `vllm` | high-throughput GPU server | `port` 8000 | NVIDIA GPU required (compose device reservation), `model` HF id |
| `localai` | local OpenAI-compatible server | `port` 8090 | `variant` picks `latest-cpu` / `latest-gpu` / CUDA image |
| `lmstudio` | LM Studio headless (host) | `port` 1234 | installs `llmster`/`lms` (`lmstudio.ai/install.sh`), `libatomic1`, `lms daemon up` + `lms server start`; no Docker image |

Docker-based local runtimes are self-contained: each tool renders its own compose fragment
(`packages/catalog/assets/llm/*.tpl`) to `{{lab_root}}/llm/<tool>/docker-compose.yml` with data
bind mounts under `{{lab_root}}/llm/...`, then runs `docker compose up -d`; verify checks the
container plus the HTTP endpoint. Resources are declared per tool (local models: 2 GB RAM, 10–20 GB
disk, 2.5–8 GB image) and add up in the dashboard per-server prerequisites.

### Git registry alternatives (`git`)

Single-choice module (priority 60): pick the forge that fits the server. All provide `git.registry`.

| Tool | Notes | Resources (RAM / disk / image) |
|---|---|---|
| `gitea` | reference (legacy step 02 compose on `devel`) | 300 MB / 3 GB / 0.3 GB |
| `forgejo` | community fork of Gitea, drop-in (Actions, PRs, issues); own compose fragment `assets/git/forgejo-compose.yml.tpl`, SSH on `git_ssh_port` 2222 | 300 MB / 3 GB / 0.35 GB |
| `gitlab` | GitLab CE omnibus (full DevOps: built-in CI, registry); heavy — `external_url`, `git_host`, `git_port` 3080, `ssh_port` 2222 | 4 GB / 15 GB / 4.5 GB |
| `external` | hosted-only: no self-hosted server (GitHub / GitLab.com / Codeberg / Bitbucket); `provider` + `default_remote` options | none |

### Agents — explicit per-agent selection and the agent library (`agents`)

`agents` is multi-tool (priority 70) and has **no implicit default**: in a blueprint every agent
must be listed explicitly (an empty `tool = []` is rejected by the schema; in the Settings UI
multi-tool modules show per-tool checkboxes with no module-level toggle — checking the first tool
enables the module, unchecking the last removes it). Same rule for other multi-tool modules
(`llm-provider`, `security`).

The library mixes long-running runtimes from the reference stack with CLI coding agents shipped as
self-contained containers (compose fragment rendered from `packages/catalog/assets/agents/*.tpl` into
`{{lab_root}}/agents/<tool>/docker-compose.yml`; the shared workspace is mounted at `/workspace`,
the agent's home and npm prefix are bind-mounted so logins and CLI installs survive restarts):

| Tool | Kind | Notes |
|---|---|---|
| `hermes`, `opencode`, `pi`, `codex` | reference containers | `agents/docker-compose.yml` (legacy step 02) |
| `dev`, `multica` | dev box / orchestration | reference containers |
| `claude-code` | CLI container (`@anthropic-ai/claude-code`) | Anthropic Claude Code |
| `gemini-cli` | CLI container (`@google/gemini-cli`) | 1M context, MCP, `-p` headless |
| `qwen-code` | CLI container (`@qwen-code/qwen-code`) | Qwen models, OpenAI-compatible/local |
| `copilot-cli` | CLI container (`@github/copilot`) | GitHub Copilot CLI |
| `crush` | CLI container (`@charmland/crush`) | Charm Crush TUI |
| `aider` | Python container (`aider-install`) | git-native pair programmer, any model |
| `goose` | container (official `download_cli.sh`) | MCP-first agent (AAIF, Block) |

All new CLI agents declare `agents.runtime` + `agent.<id>` and an optional requirement on
`llm-provider` capability `llm.openai-compatible`. Run them with e.g.
`docker exec -it agent-claude-code claude` (workspace = `/workspace`).

### Secrets management (`security`)

Multi-tool module (priority 80) so a vault for people and a machine-secrets store can coexist.

| Tool | What it is | Notes |
|---|---|---|
| `vaultwarden` | reference vault (legacy infra compose) | Bitwarden-compatible, for humans |
| `hashicorp-vault` | Vault Community, file storage | dynamic secrets, leases, PKI, KV; BSL 1.1; init/unseal manual; `port` 8200 |
| `openbao` | MPL-2.0 fork of Vault (Linux Foundation) | same API/engines, open governance; `port` 8201 to avoid clash with Vault |
| `consul-kv` | Consul single server agent + KV | ACL-protected config/secrets, UI, service discovery; `port` 8500 |
| `infisical` | self-hosted secrets platform (MIT core, bundled Postgres) | web UI, envs, CLI/SDK; install generates `infisical.env` (DB password, `ENCRYPTION_KEY`, `AUTH_SECRET`, `SITE_URL`) once, chmod 600 |
| `sops-age` | CLI (SOPS + age), no server | GitOps: encrypt values in YAML/JSON/ENV files committed to git |
| `docker-swarm-secrets` | Docker Swarm native secrets | brings up Swarm on the node (`advertise_addr`, default 127.0.0.1) and installs `{{lab_root}}/security/swarm/secret.sh` (subcommands `create <name> <file>`, `ls`, `rm <name>`); for multi-VPS clusters: init the manager with the reachable IP, workers run `docker swarm join --token <token> <advertise_addr>:2377` |

Docker-based tools render their own compose fragment under `packages/catalog/assets/security/`
(Vault/OpenBao also render `vault.hcl`), with data bind mounts under `{{lab_root}}/security/<tool>/`.
Verify checks the container plus API endpoints (`/v1/sys/health` initialized, `/v1/agent/self`,
`/api/status`). `docker-swarm-secrets` verify uses `docker info --format '{{.Swarm.LocalNodeState}}'`
— the Go template braces are safe because Devera placeholders must start with a letter/underscore.

### CI/CD — unified `ci` module: pipelines, runners and servers

`ci` and `ci-runner` are now a **single multi-tool module** (`ci`, priority 110, requires `git`):
pipeline definitions, runners and standalone CI servers belong to the same capability and are
selected explicitly (multi-tool rule: no implicit default). `ci-runner` no longer exists in the
catalog; `import-legacy` maps the legacy stack to `ci: ["gitea-actions", "act-runner"]`.

| Tool | Provides | Notes |
|---|---|---|
| `gitea-actions` | `ci.pipelines` | reference workflow definitions, legacy step 07 |
| `act-runner` | `ci.runner` | reference act_runner for Gitea **and** Forgejo, legacy step 11 (ci stack) |
| `forgejo-runner` | `ci.runner` | Forgejo Runner (`code.forgejo.org/forgejo/runner:9`), options `instance_url`, `registration_token` |
| `gitlab-ci` | `ci.runner` | GitLab Runner with docker executor, options `gitlab_url`, `runner_token`; registers then runs |
| `github-actions-runner` | `ci.runner` | `ghcr.io/actions/actions-runner`, options `repo_url`, `runner_token` (short-lived registration token — re-apply to re-register) |
| `jenkins` | `ci.server`, `ci.pipelines` | LTS controller (`jenkins/jenkins:lts-jdk21`), `port` 8088, `agent_port` 50000, docker.sock mounted; setup wizard at first login |
| `woodpecker-ci` | `ci.server`, `ci.pipelines`, `ci.runner` | Apache-2.0 server + agent, `port` 8010; install generates `woodpecker.env` (agent secret, OAuth placeholders, chmod 600) |

Docker-based tools render their compose fragment under `packages/catalog/assets/ci/*.tpl` into
`{{lab_root}}/ci/<tool>/docker-compose.yml`; runner tokens are options stored in `devera.toml`
(keep the file 600 and out of git); Jenkins and Woodpecker verify via `docker inspect` plus an HTTP
check (`/login`, `/`). Legacy CLI `config/modules.conf` mirrors the merge (module `ci` with steps
`07,11`, service `act-runner`).

### Monitoring and observability — unified `monitoring` module

`monitoring` (priority 90, requires `configure`, multi-tool) now also absorbs the former
`observability` module: container UI, metrics, logs, dashboards and uptime checks live in one
place, all selected explicitly. `observability` no longer exists in the catalog; `import-legacy`
maps the legacy stack to `monitoring: ["portainer", "observability-stack"]` and the legacy
`config/modules.conf` mirrors the merge (step 10, service `portainer`).

| Tool | Provides | Notes |
|---|---|---|
| `portainer` | `monitoring.container-ui` | reference, legacy step 02 (infra compose) |
| `observability-stack` | `observability.metrics`, `.logs`, `.dashboards` | reference Prometheus + Grafana + Loki + Alloy + node-exporter + cAdvisor, legacy step 10 |
| `grafana` | `monitoring.dashboards`, `observability.dashboards` | standalone Grafana OSS, `port` 3002, `/api/health`; **conflicts** with `monitoring/observability-stack` (which bundles Grafana) — the resolver errors if both are selected |
| `elk` | `monitoring.logs`, `monitoring.log-search` | Elastic 8.17 trio: Elasticsearch single node (security off, 127.0.0.1:9200, `es_port`), Logstash beats pipeline (rendered `logstash.conf`, `logstash_port` 5044), Kibana (`kibana_port` 5601); heavy 3 GB RAM / 10 GB disk |
| `netdata` | `monitoring.metrics`, `.realtime`, `.host` | real-time host+container monitoring, host `/proc`, `/sys` and docker.sock mounted; `port` 19999, `/api/v1/info` |
| `uptime-kuma` | `monitoring.uptime`, `monitoring.status-page` | uptime/status-page monitor, `port` 3003 |

Docker-based tools render their compose fragment from `packages/catalog/assets/monitoring/*.tpl`
into `{{lab_root}}/monitoring/<tool>/docker-compose.yml` with data bind mounts under
`{{lab_root}}/monitoring/<tool>/`. Conflicts are declared in tool manifests
(`conflicts: [monitoring/observability-stack]`) and enforced by the resolver.

### Data — relational, non-relational and vector databases (`data`)

Multi-tool module (priority 45, requires `configure`): every database must be selected explicitly.
Reference tools (`postgres`/`dbpgsql`, `mysql`/`dbmysql`) stay on the legacy `common` compose; new
tools are self-contained: compose fragment rendered from `packages/catalog/assets/data/*.tpl` into
`{{lab_root}}/data/<tool>/docker-compose.yml`, data bind-mounted under `{{lab_root}}/data/<tool>/`,
and credentials generated once at install time into a 600 env file `{{lab_root}}/data/<tool>/.env`
(`openssl rand`, injected with `env_file:`), never stored in `devera.toml`.

| Tool | Family | Endpoint 127.0.0.1 | Notes |
|---|---|---|---|
| `postgres` | relational | legacy dbpgsql | reference, `data.postgres`, `data.sql` |
| `mysql` | relational | legacy dbmysql | reference, `data.mysql`, `data.sql` |
| `mariadb` | relational | `port` 3307 | MariaDB 11, random `MARIADB_ROOT_PASSWORD`, verify `SELECT 1` |
| `oracle` | relational | `port` 1521 | Oracle 23ai Free (`gvenzl/oracle-free:23-slim`), heavy 2 GB RAM / 8 GB disk, data dir chowned to 54321 via busybox one-shot; slow first start |
| `mssql` | relational | `port` 1433 | SQL Server 2022 Express, 2 GB RAM, complexity-compliant SA password |
| `mongo` | document | `port` 27017 | MongoDB 8, root credentials in env file, verify ping via mongosh |
| `redis` | cache / KV | `port` 6379 | Redis 8 (AGPL), AOF on, `--requirepass` from env file; verify `PING` = PONG |
| `neo4j` | graph | `http_port` 7474, `bolt_port` 7687 | Neo4j 5 Community, `NEO4J_AUTH`, heap 512m, HTTP verify 200 |
| `qdrant` | vector | `http_port` 6333, `grpc_port` 6334 | Apache-2.0 Rust, payload filtering + quantization, `/readyz` |
| `chroma` | vector | `port` 8001 | single-node prototype server, `/api/v2/heartbeat` |
| `pgvector` | relational + vector | `port` 5433 | PostgreSQL 17 with pgvector preinstalled (`data.postgres`, `data.sql`, `data.vector`) |

Not included (by design / size): SQLite (embedded, no server), Milvus and Weaviate (distributed /
heavy, Weaviate 1.40 moves features behind a commercial key), Cassandra/ScyllaDB (heavy JVM),
time-series engines (InfluxDB, TimescaleDB) and CockroachDB — can be added as tools of this module.

### Settings window (shared by web PWA and Electron desktop)

The Settings window maps the whole `devera.toml`; it is the same React component in both editions
(`apps/web/src/SettingsWindow.tsx`, served by `apps/server` and loaded by Electron).

- **Schema-driven** (config evolution without touching React): `GET /api/schema` returns
  `packages/shared/src/descriptors.ts` — `TARGET_FIELDS` (used to render the Targets tab) and
  `SETTING_DEFINITIONS` (typed fields for the known `[settings]` keys; unknown keys stay editable in
  "Other settings"). Adding a target field or a known setting = add it to `schema.ts` **and** its
  descriptor; web and desktop pick it up automatically. The shared test checks the descriptors match
  `TargetSchema`.
- **Catalog-driven**: every blueprint module shows the tools and option fields declared in the
  catalog (`GET /api/catalog`), including enums (`ingress_mode`, `dns_provider`, `tls`, …) rendered as
  selects — new tools/options appear in the UI without front-end changes.
- **Live refresh**: the app polls `GET /api/config` every 5 s (plus on window focus/visibility) and
  refreshes dashboard, catalog and schema when the file changes on disk (CLI, another tab, another
  client). The Settings window adopts external changes silently when there are no local edits;
  while editing it shows "changed on disk — Load the latest version" and keeps the draft intact.
  Raw TOML tab has "Reload from disk".

### Packaging native artifacts (electron-builder)

```bash
pnpm --filter @devera/desktop exec electron-builder --linux AppImage deb rpm --publish never
```

- Output in `apps/desktop/release/`: `Devera-<version>.AppImage`, `devera_<version>_amd64.deb`,
  `devera-<version>.x86_64.rpm`; Windows NSIS `Devera Setup <version>.exe`; macOS `Devera-<version>.dmg`.
- Verified on the Linux dev desktop: **AppImage** (packaged app actually launched headless), **deb**
  and **rpm** (rpmbuild 4.18.2). **exe** needs Windows or Wine; **dmg** needs macOS. `.github/workflows/release.yml` builds all five on tag `v*.*.*`
  (ubuntu + windows + macos runners) and publishes them with `latest*.yml` to the GitHub release
  (feeds electron-updater; `GH_TOKEN` = `secrets.GITHUB_TOKEN`).
- Config must keep: `executableName: "devera"` (the scoped package name `@devera/desktop` breaks
  file paths), per-target `artifactName` for deb/rpm (`packageName: devera`), `homepage` and
  `author` (required by fpm), `build/icon.png` 512x512 (electron-builder derives ico/icns),
  `build.publish` → `resources/app-update.yml`. Version comes from `apps/desktop/package.json`
  (the release workflow stamps it from the tag).

## The configuration file — `devera.toml`

**Everything the tool manages lives in one TOML file**, read and written transparently by the CLI,
the server API and therefore by the web UI and the Electron app (same schema, same store):

- default path: `~/.config/devera/devera.toml` (`$XDG_CONFIG_HOME/devera/devera.toml`), or
  `DEVERA_HOME/devera.toml`, or the path given with `--config <file>` / `DEVERA_CONFIG`;
- written atomically (temp file + rename, mode `600`); secrets are never stored — only paths.

```toml
version = 1

[settings]
default_blueprint = "lab"

[targets.vps-1]                 # table key = target id (no id field needed)
name = "srv1619230"
mode = "ssh"                    # ssh | local (default ssh)
host = "100.89.99.65"
port = 22
user = "agent"
key = "~/.ssh/ed25519.hostinger.agent"
workdir = "/opt/arch"
tags = ["prod"]

[blueprints.lab]                # table key = blueprint name
target = "vps-1"

[blueprints.lab.vars]
lab_root = "/opt/arch"
domain = "lab.example.test"

[blueprints.lab.modules.init-host]
tool = "baseline"

[blueprints.lab.modules.network]
tool = "caddy"
options = { caddy_port = 4430, tls = "tailscale" }

[blueprints.lab.modules.agents]
tool = ["hermes", "opencode"]   # multi-tool modules take an array

[state.vps-1]                   # applied state per target (written by apply)
updatedAt = "2026-12-22T18:00:00.000Z"

[state.vps-1.tools."network/caddy"]
module = "network"
tool = "caddy"
installedAt = "2026-12-22T18:00:00.000Z"
options = { caddy_port = 4430 }
```

Key-derived fields: `[targets.<id>]` → `id`, `[blueprints.<name>]` → `name`,
`[state.<target>]` → `target` — they are injected on load and omitted on save.

## Core concepts

| Concept | Meaning |
|---|---|
| **Module** | Capability/slot of the architecture (`packages/catalog/modules/<id>/module.yaml`): priority, dependencies, `multiple` tools allowed. |
| **Tool** | Concrete implementation of a module (`modules/<id>/tools/<tool>.yaml`): options, requirements, conflicts, services, actions. |
| **Blueprint** | Blueprint entry in `devera.toml`: selected tool(s) + options per module, `vars`, optional `target`. |
| **Target** | `[targets.<id>]` entry in `devera.toml` (SSH or local). |
| **State** | `[state.<target>]` entry in `devera.toml`: applied tools, resolved options, rendered file hashes. |
| **Plan** | Ordered changes (install/update/remove) from blueprint + catalog + state; previewable. |

## Servers (targets), sudo and Docker

- **One or more VPS**: add a `[targets.<id>]` table per machine (`mode = "ssh"` with `host`, `port`,
  `user`, `key`, `workdir`; `mode = "local"` for the machine running Devera). The SSH **user is
  required** in ssh mode (schema validation fails otherwise). Each blueprint points to one target
  (`[blueprints.<name>] target = "<id>"`); `plan`/`apply` accept `--target <id>` to reuse a blueprint
  on another machine, and the dashboard shows every target with its own resource prerequisites.
- **Check a target before applying**: `devera targets test <id>` reports OS, host, SSH user, Docker,
  Compose and sudo access:
  - `sudo=passwordless` — non-interactive apply can run privileged steps;
  - `sudo=password-required` — the user may sudo but needs a password: grant `NOPASSWD`
    (`/etc/sudoers.d/<user>`) for unattended runs (step 01 prints the exact line);
  - `sudo=not-allowed` / `missing` — add the user to `sudo`/`wheel` or install sudo.
  With `--strict` the command exits 1 unless Docker, Compose and passwordless sudo are available.
- **Docker**: `init-host/baseline` installs Docker Engine when missing (`get.docker.com` script, plus
  `docker-compose-plugin`), enables the service and adds the SSH user to the `docker` group; its
  verify checks `docker info`/`docker compose version` and that the SSH user can sudo.

## Ingress — reverse proxy and addressing (`network` module)

The `network` module is single-tool: pick the reverse proxy you know.

| Tool | Service | Notes |
|---|---|---|
| `caddy` | `caddy` | reference implementation (legacy step 02); option `caddy_port` (default 4430) |
| `nginx` | `nginx` | renders `infra/nginx/nginx.conf` from `network/nginx.conf.tpl` |
| `ingress` | `ingress` | Traefik ingress controller; renders `infra/ingress/traefik.yml` from `network/ingress.yaml.tpl` |

Shared options on every proxy:

| Option | Values | Meaning |
|---|---|---|
| `ingress_mode` | `subdomains` (default) \| `ports` | `subdomains`: one hostname per service under `domain`; `ports`: each service on its own host port of the same server name — no subdomains and no DNS needed |
| `domain` | string (optional) | base domain for subdomains mode; omit it in ports mode |
| `dns_provider` | `none` (default), `desec`, `duckdns`, `cloudflare`, `nipio`, `sslipio` | where the name resolves: deSEC/DuckDNS/Cloudflare = free DNS with API (DNS-01 wildcard); nip.io/sslip.io = free wildcard DNS for any IP, no account (`<ip>.nip.io`, `<ip>.sslip.io`) |
| `service_ports` | list `service=port` | ports mode map, default `gitea=3001,portainer=9000,grafana=3002,hermes=9119` |
| `subdomains` | list `service=hostname` (optional) | override single hostnames; default `<service>.<domain>` |
| `tls` | `tailscale` (default), `acme`, `off` | `off` for plain HTTP ports mode or behind an external TLS terminator |
| `http_port` / `https_port` | int (nginx, ingress; defaults 8080 / 4430) | host ports of the proxy |

Example configurations (in `devera.toml`, under the chosen blueprint):

```toml
# domain + subdomains (caddy, like the reference lab)
[blueprints.lab.modules.network]
tool = "caddy"
options = { ingress_mode = "subdomains", domain = "lab.example.org", dns_provider = "desec", tls = "acme" }

# no domain: services on ports of the same host, plain HTTP
[blueprints.lab.modules.network]
tool = "nginx"
options = { ingress_mode = "ports", tls = "off", service_ports = "gitea=3001,grafana=3002" }

# free wildcard DNS for an IP (or tailnet IP), subdomain mode
[blueprints.lab.modules.network]
tool = "ingress"
options = { ingress_mode = "subdomains", domain = "100.89.99.65.nip.io", dns_provider = "nipio", tls = "off" }
```

## CLI walkthrough

```bash
D="node packages/cli/dist/index.js"

$D catalog validate                 # schema + references + template assets
$D catalog list                     # modules with their tools
$D catalog show network/caddy       # one tool manifest in detail
$D catalog show llm-provider        # module + all its tools

$D targets add vps-1 --host 100.64.0.10 --user agent --port 22 --key ~/.ssh/id_ed25519
$D targets list
$D targets test vps-1 [--strict]    # SSH round-trip + Docker/Compose + sudo access checks
$D targets remove vps-1

$D import-legacy --env .env --state config/lab-state.json --seed-state
                                    # writes target + blueprint + state into devera.toml
$D plan --blueprint lab             # dry run: what would change on the target
$D plan --blueprint lab --json
$D apply --blueprint lab --yes
$D status --target vps-1
```

`plan`/`apply` take the blueprint **name** from the configuration file. `apply` needs the target
defined in the same file (`target` on the blueprint or `--target`). In non-interactive mode pass
`--yes`. The first failing step or verify check stops the apply; state is persisted after each
successful tool.

## Writing a tool

Add `packages/catalog/modules/<module>/tools/<tool>.yaml`:

```yaml
id: caddy
module: network
name: Caddy
description: Reverse proxy and TLS front door.
tags: [network, proxy]
provides: [network.proxy, network.tls]       # capabilities other tools can require
requires:
  - module: data
    tool: postgres                           # or [postgres, mysql]; omit for any tool of the module
    capabilities: []                         # or required capabilities
    optional: true                           # warning instead of error when missing
    reason: optional explanation
conflicts: ["network/traefik"]               # or "network/*"
resources: { ramMb: 60, diskGb: 1, imageGb: 0.16 }
options:
  - key: port
    type: int                                # string | int | bool | enum | list | path
    default: 4430
    description: Host port mapped to Caddy
services: [caddy]
legacyStep: "02"                             # optional: legacy script id used by import-legacy seeding
actions:
  install:
    - run: docker compose -f "{{lab_root}}/infra/docker-compose.yml" up -d caddy
    - render:
        template: caddy/Caddyfile.tpl        # relative to packages/catalog/assets/
        dest: "{{lab_root}}/infra/caddy/Caddyfile"
        mode: "644"
  update:
    - run: docker compose -f "{{lab_root}}/infra/docker-compose.yml" pull caddy
  verify:
    - cmd: docker inspect caddy | grep -q '"Running": true'
    - http: { url: "http://127.0.0.1:{{port}}/health", expect: 200 }
  remove:
    - run: docker compose -f "{{lab_root}}/infra/docker-compose.yml" stop caddy
```

Template placeholders `{{name}}` resolve against, in order: blueprint `vars` (flat), resolved
tool options (flat), then the built-ins `lab_root`, `workdir`, `project_path` (derived from
`lab_root`), `module`, `tool`, `target.*` (`id`, `name`, `host`, `user`, `port`, `workdir`, `mode`).
`options.<key>` and `vars.<key>` are also available namespaced. Missing variables are errors and
are reported on the plan, never at execution time.

Validation: `$D catalog validate` (schema, unknown modules/tools in requires/conflicts, option
defaults, template files present). Run tests with `pnpm test`.

## Execution model

`packages/core/src/transport.ts` defines the `Transport` interface (`exec`, `writeFile`, `close`):

- `LocalTransport` — runs commands on this machine (`/bin/sh -c`), used by tests and `mode: local`;
- `SshTransport` — direct SSH via `ssh2` (key file, streaming output, SFTP write + chmod).

**Remote agent (planned, non-binding)**: a small server agent to install on the VPS is planned as a
future transport. Its communication protocol will be **custom, not necessarily HTTP** (to be
defined; the `Transport` abstraction keeps the planner and executor independent from it).

## Tests

Single entry point: `pnpm check` (or `pnpm test` for build + vitest only). Suites:

- `packages/shared/test` (11) — schemas and option coercion;
- `packages/catalog/test` (6) — reference catalog loads/validates, loader error paths;
- `packages/core/test` (32) — resolver, planner/executor integration with `LocalTransport`
  (install → idempotent re-plan → update → remove, failures, verify), templates/render,
  TOML config store, legacy import, `buildDashboard` (resource totals, errors, unassigned
  blueprints, `devera.example.toml` parses and resolves), architecture boundaries.
  `test/helpers.ts` builds temporary catalogs through the real loader;
- `apps/server/test` (5) — the HTTP API via `startServer` on an ephemeral port: meta, catalog,
  dashboard, config save/validation, raw TOML round-trip and rejection, updates provider, SPA
  history fallback and static files.

`packages/cli` and `apps/web` have no unit tests (thin command layer / UI); `pnpm -r test` runs
whatever package declares a `test` script.
