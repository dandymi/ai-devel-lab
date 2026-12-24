# Changelog

All notable changes to this project are documented in this file.
Format based on [Keep a Changelog](https://keepachangelog.com/it/1.0.0/) and [Semantic Versioning](https://semver.org/lang/it/).

## [Unreleased]

### Changed — init-host module and agent CLI tool belt

- Catalog module `host` renamed to **`init-host`** (module id, blueprint key, legacy selection,
  `stack` requirement, example TOML, docs, legacy `modules.conf`/`docs/MODULES.md`).
- Step 01 (`scripts/01-initial-config.sh`) now installs an **agent CLI tool belt** on the host —
  `fd-find`, `bat`, `yq`, `shellcheck`, `fzf`, `zoxide`, `direnv`, `git-delta`, `sqlite3`, `just`,
  `hyperfine`, `gh`, `pipx` (plus `build-essential`/`pkg-config`) — overridable with
  `AGENT_CLI_PACKAGES` in `.env`; each package is installed individually with a warning if
  unavailable; `fd`/`bat` symlinks created for Debian's `fdfind`/`batcat`; `uv` installed
  system-wide in `/usr/local/bin`.
- New catalog asset `init-host/agent-cli-tools.md`: rendered by `init-host/baseline` and copied by
  step 01 to `$LAB_ROOT/devel/workspace/AGENT-CLI-TOOLS.md`, so every agent installed later knows
  which CLI tools exist and when to prefer them (`rg` over `grep`, `fd` over `find`, `jq`/`yq`,
  `gh`, `uv`, …). `init-host/baseline` verify checks `rg`, `jq`, `fd`, `bat`.

### Added — richer configuration (proxies, multi-server, sudo, Docker, addressing)

- **Reverse proxy choice**: `network` module now offers `caddy` (reference), `nginx` and `ingress`
  (Traefik); each provides `network.proxy`/`network.tls`, renders its config template
  (`network/nginx.conf.tpl`, `network/ingress.yaml.tpl`) and shares the ingress options.
- **Addressing model**: `ingress_mode = subdomains | ports`, optional `domain`, `dns_provider`
  (`none`, `desec`, `duckdns`, `cloudflare`, `nipio`, `sslipio` — free DNS/wildcard options),
  `service_ports`, `subdomains`, per-proxy `http_port`/`https_port`, `tls = tailscale|acme|off`.
  Domain + subdomains is optional: ports mode needs no DNS at all.
- **Multiple servers**: one `[targets.<id>]` per VPS (SSH user required in ssh mode);
  `devera targets test <id> --strict` checks SSH, Docker, Compose and sudo access
  (`passwordless` / `password-required` / `not-allowed` / `missing`); dashboard summarises every
  target independently (new multi-target test).
- **Docker and sudo in step 01**: `scripts/01-initial-config.sh` installs Docker Engine when missing
  (`get.docker.com` + `docker-compose-plugin`), uses `SSH_USER` instead of hardcoded `agent` (creates
  the user, adds it to `docker` and `sudo` groups) and reports passwordless-sudo status;
  `init-host/baseline` verify checks Docker, Compose, sudo access, `rg`/`jq`/`fd`/`bat`.

### Added — extended agent CLI tool belt in `init-host`

- Step 01 (`scripts/01-initial-config.sh`) installs more CLIs for agents: `uvx`, `mise` (apt repo),
  `cargo`/`rustc` (rustup system-wide), `bun`, `chezmoi`, `ast-grep`/`sg`, `difftastic` (`difft`),
  `hurl`/`hurlfmt`, `lnav`, `oha`, `git-cliff`, `dive` — release assets resolved via GitHub API for
  `x86_64`/`aarch64`, installed in `/usr/local/bin`, idempotent and warning-only on failure.
  `hyperfine` and `direnv` were already in the apt belt.
- `init-host/baseline` verify checks all of them; `AGENT-CLI-TOOLS.md` (rendered by the tool)
  documents usage rows and the install/refresh behaviour.

### Added — database library for the data module

- Relational: `mariadb`, `oracle` (23ai Free slim image, heavy), `mssql` (SQL Server 2022 Express);
  `mysql` now also provides `data.sql`.
- Non-relational: `mongo` (MongoDB 8), `redis` (Redis 8, AOF + password), `neo4j` (5 Community graph).
- Vector: `qdrant`, `chroma`, `pgvector` (PostgreSQL 17 + extension, also `data.sql`/`data.postgres`).
- Self-contained compose fragments under `assets/data/*.tpl` with data bind mounts; passwords
  generated once with `openssl rand` into 600 `.env` files injected via `env_file` (never in
  `devera.toml`); dedicated host ports avoid clashing with the reference stack (mariadb 3307,
  pgvector 5433, chroma 8001). Data module: 11 tools; catalog 15 modules, 67 tools; tests 73.

### Changed — unified `monitoring` module (monitoring + observability) with ELK, Grafana, Netdata, Uptime Kuma

- **Merged modules**: `observability` is gone; `monitoring` (priority 90, multi-tool) now holds
  Portainer, the reference observability stack and new tools. `import-legacy` maps to
  `monitoring: ["portainer", "observability-stack"]`; legacy `config/modules.conf` mirrors the
  merge (step 10).
- **New tools**: `grafana` (standalone Grafana OSS, port 3002; declared `conflicts` with
  `monitoring/observability-stack` which bundles Grafana — resolver rejects selecting both), `elk`
  (Elasticsearch 8.17 single node + Logstash beats pipeline + Kibana, 3 ports, heavy), `netdata`
  (real-time host/container monitoring, port 19999), `uptime-kuma` (uptime/status page, port 3003);
  6 tools total with `portainer` and `observability-stack`.
- Catalog: 15 modules, 58 tools; tests 72 (catalog 13, shared 14, core 39, server 6).

### Changed — unified `ci` module (ci + ci-runner) with CI servers and runners

- **Merged modules**: `ci-runner` is gone; `ci` (priority 110, requires `git`, multi-tool) now holds
  pipeline definitions, runners and CI servers. `import-legacy` maps to
  `ci: ["gitea-actions", "act-runner"]`; legacy `config/modules.conf` mirrors the merge (steps 07,11).
- **New CI tools**: `jenkins` (LTS controller, port 8088/50000), `gitlab-ci` (GitLab Runner with
  docker executor), `forgejo-runner`, `github-actions-runner`, `woodpecker-ci` (server + agent) next
  to `gitea-actions` and `act-runner` (7 tools). Compose fragments under `assets/ci/*.tpl`; tokens
  (`runner_token`, `registration_token`) are options; Woodpecker generates `woodpecker.env` with a
  random agent secret and OAuth placeholders.
- Catalog: 16 modules, 54 tools; tests 71 (catalog 12, shared 14, core 39, server 6).

### Changed — explicit agent selection, wider agent and secrets libraries

- **`agents`**: multi-tool module with explicit per-agent selection — no implicit default; schema
  rejects an empty tool list and the Settings UI shows per-tool checkboxes for multi-tool modules
  (checking enables, unchecking the last tool disables the module, never an invalid `tool = []`).
- **Agent library** extended with CLI coding agents in self-contained containers (compose fragment in
  `assets/agents/*.tpl`, shared workspace + persistent home/npm prefix): `claude-code`, `gemini-cli`,
  `qwen-code`, `copilot-cli`, `crush`, `aider`, `goose` (13 tools total in the module).
- **`security`** becomes multi-tool and gains: `hashicorp-vault` (Vault Community, file storage),
  `openbao` (MPL-2.0 Vault fork), `consul-kv` (Consul agent + KV), `infisical` (self-hosted platform
  with bundled Postgres and generated env), `sops-age` (GitOps encryption CLI), and
  `docker-swarm-secrets` (Swarm mode init + `secret.sh` helper for multi-VPS clusters) next to
  `vaultwarden` (7 tools).
- Catalog: 17 modules, 49 tools; tests 70 (catalog 11, shared 14).

### Changed — `llm` renamed to `llm-provider`, local inference runtimes, git alternatives

- **Rename** module `llm` → `llm-provider` (catalog dir/id, requires in agents tools, legacy
  `import-legacy` mapping, `config/modules.conf`, example config, tests and docs).
- **Local LLM providers** added to `llm-provider`: `ollama`, `lmstudio` (llmster headless on the
  host), `llamacpp` (llama.cpp server), `vllm` (GPU, OpenAI-compatible), `localai` — all provide
  `llm.openai-compatible` + `llm.local-inference`, each with own compose fragment under
  `assets/llm/` (except LM Studio: host daemon `lms`), options for port/model/context/GPU layers and
  declared per-tool resources.
- **Git alternatives** added to `git`: `forgejo` (lightweight Gitea fork), `gitlab` (GitLab CE
  omnibus, heavy: >= 4 GB RAM), `external` (hosted GitHub/GitLab.com/Codeberg, zero resources) next
  to `gitea`.
- Catalog: 17 modules, 36 tools; tests 67 (catalog 9: local runtimes + git alternatives).

### Added — Settings window stays in sync with the configuration

- **Schema-driven Settings UI** (web PWA + Electron desktop): new `GET /api/schema` endpoint returns
  `TARGET_FIELDS` and `SETTING_DEFINITIONS` from `packages/shared/src/descriptors.ts`; the Targets tab
  and the known `[settings]` fields are rendered from descriptors (new fields/settings appear
  automatically once added to `schema.ts` + descriptor). Blueprint tools/options stay catalog-driven
  (new `ingress_mode`, `dns_provider`, `service_ports`, `tls` enums rendered as selects).
- **Live configuration refresh**: the SPA polls `/api/config` (5 s + window focus) and reloads
  config, dashboard, catalog and schema when `devera.toml` changes on disk; the Settings window
  adopts external changes silently when clean, or warns "changed on disk — Load the latest version"
  while a draft has edits; Raw TOML has a "Reload from disk" button.
- Tests: shared descriptors ↔ TargetSchema consistency (2 tests), server `/api/schema` (1 test);
  65 tests total.

### Added

- **INSTALL.md**: installation and source-build guide (requirements, pnpm commands, run from source CLI/web/desktop, electron-builder packaging for AppImage/deb/rpm/exe/dmg, release workflow, package install and uninstall, troubleshooting).
- **Desktop packaging**: electron-builder targets AppImage/deb/rpm (Linux), NSIS exe (Windows),
  dmg (macOS); app icon `apps/desktop/build/icon.png`, `executableName: devera`, per-target
  artifact names, `homepage`/`author`; `.github/workflows/release.yml` builds all five on tag `v*`
  and publishes them to GitHub Releases for electron-updater. Verified locally: AppImage + deb + rpm.
- **Web PWA + API server + Electron desktop (base)**: `apps/server` (Fastify: config TOML CRUD,
  raw TOML, catalog, dashboard with per-server resource prerequisites, updates), `apps/web` (React
  + Vite PWA: dashboard sections, Settings window over the whole `devera.toml`, menu with Settings,
  Updates, About, Help placeholder), `apps/desktop` (Electron: same UI, native menu, electron-updater
  management, electron-builder targets), `devera serve` command; PWA manifest + service worker.
- **Project renamed to Devera (Development Remote AI)**: all references in documentation, code and
  scripts renamed (`devera` CLI and legacy binary, `@devera/*` packages, `DEVERA_*` env vars);
  single **TOML configuration file** (`devera.toml`, example in `devera.example.toml`) holding
  targets, blueprints and state, shared by CLI, web and desktop (`--config`, `DEVERA_HOME`,
  `DEVERA_CONFIG`); remote agent planned with a custom protocol (not necessarily HTTP) behind the
  `Transport` abstraction.
- **v2 monorepo (Phase 0 + Phase 1)**: catalog-driven engine and CLI in TypeScript
  (`packages/shared`, `packages/catalog`, `packages/core`, `packages/cli`): modules as slots with a
  per-module tool library (17 modules, 26 reference tools of the current stack), zod-validated
  catalog, blueprint resolver (defaults, requirements, capabilities, conflicts, ordering), planner
  (install/update/remove vs state), executor with local and SSH transports (an optional HTTP agent
  transport can plug into the same `Transport` interface), state/targets store and `import-legacy`
  (reads `.env` + `config/lab-state.json`). New CLI: `catalog`, `targets`, `import-legacy`,
  `plan`, `apply`, `status`. Legacy bash CLI unchanged. Biome + tsc + vitest and a CI node job;
  docs in `docs/EVOLUTION.md` and `docs/DEVELOPMENT.md`.

### Changed — predictability pass

- **One way to verify the repo**: `pnpm check` (build + tests + typecheck + lint), used by CI;
  `pnpm test` remains build + vitest. Tests added for the HTTP API (`apps/server`, 5 tests) and for
  the dashboard projection + architecture boundaries (`packages/core`, 7 new tests; 54 total);
  test folders are typechecked via `tsconfig.test.json`.
- **Where logic belongs**: dashboard projection moved out of the Fastify route into
  `packages/core/src/dashboard.ts` (`buildDashboard`); layer rules documented in
  `docs/DEVELOPMENT.md` and enforced by `packages/core/test/boundaries.test.ts`.
- **Dependencies pinned**: `packageManager: pnpm@12.15.0`, `engines.node >= 20`/`engines.pnpm`,
  exact versions in every `package.json` (no `^`), `.npmrc` with `save-exact=true` and
  `engine-strict=true`, unused workspace deps removed from `apps/desktop`.
- **Rules enforced**: `noUncheckedIndexedAccess` enabled everywhere (base tsconfig + web); Biome
  config migrated to `preset: "recommended"`, root JSON files checked, overrides reduced to two
  documented rules; `.editorconfig` added; `pnpm lint` now also checks the root JSON files.
- **Docs aligned with code**: README/DEVELOPMENT/INSTALL/EVOLUTION/CONTRIBUTING updated
  (Phase 2/3 wording removed, canonical commands, test counts, packaging status); legacy
  `docs/index.md` marked as v1 index; `devera.example.toml` covered by a test.

### Changed

- Renamed top-level lab docs to English: /opt/arch/ARCHITECTURE.md and /opt/arch/VPS-INVENTORY.md
  (references updated across docs, skills and stack configs).
- Renamed Italian docs and scripts to English file names (docs/ARCHITECTURE.md, docs/MODULES.md,
  docs/PARAMETERIZATION.md, scripts/01-initial-config.sh, 02-containers-creation.sh, 03-final-config.sh,
  04-updates.sh, 09-ide-permissions.sh); references updated everywhere.
- **Documentation and code comments translated to English** across the lab docs, shared skills,
  this repository and the deployed stack files; `update-check.py`/`update-tools.py` now emit
  English statuses (`ok` / `needs update`) and skip packages on `apt-mark hold` (`cloud-init`).
- `ARCHITECTURE.md` §3 (server requirements) rewritten with fresh measured figures: per-component
  image size / idle RAM / data on disk, install & update peak profiles (build, hermes update,
  full update round, daily backup) and disk-headroom policy.
- LiteLLM: 11 wildcard routes `provider/*` (freellmapi, gemini, groq, openrouter, nvidia_nim, mistral, minimax,
  zai, huggingface, vercel_ai_gateway, opencode-zen) and `check_provider_endpoint: true` (Model Discovery:
  `/v1/models` lists ~1420 models); explicit aliases and fallbacks unchanged. Documented in
  `docs/TROUBLESHOOTING.md` (new wildcard/discovery section) and `docs/DEPLOYMENT.md`; skills updated:
  `lab-llm-access` (routes, naming, pitfalls) and `lab-troubleshooting` (wildcard, discovery, quota errors).

### Fixed

- cAdvisor in the monitoring stack: `mem_limit` 160m → 384m and flags `--docker_only=true`,
  `--housekeeping_interval=15s`, `--disable_metrics=disk,diskIO`; after the 20/12 reboot it was
  OOM-killed in a loop (restarts=7, memory 127/160m). Now stable at ~59 MiB, 30 container series on Prometheus.

### Added

- `templates/maintenance/update-check.py`: weekly inventory **report only** (cron `30 5 * * 1`) that
  writes `/opt/arch/maintenance/tools-status.json` (all tools with `current`, `available`, `status`
  `ok`/`to update` and `update` parameters) + `update-report.md`; covers apt, images vs registry,
  Dockerfile bases, npm in containers, pins `hermes-web-ui`, `opencode`, Hermes, Multica CLI.
- `templates/maintenance/update-tools.py`: reads `tools-status.json` and updates the tools `to update`
  (`--dry-run`, `--only`), with a verified daily backup, update by type (apt, compose
  pull/up, Dockerfile/pin rebuild, hermes update, CLI release) and document refresh; **not in cron**.
- `templates/backups/`: versioned copy of `backup-daily.sh` and `backup-offsite.sh` with README
  (deploy, cron, exclusions, verification). Added exclusions `monitoring/data/alloy` and `memory/pgdata`
  in both scripts: they were the cause of `rc=2` on the local tar (root-owned directories) and of
  restic warnings; manual verification backup completed with `rc=0`.
- Headless host: `lightdm.service` disabled and masked (alias `display-manager.service` removed),
  `xrdp` remains active; documented in `templates/maintenance/README.md`.
- `NETWORK_MODE=tailscale|direct`: Tailscale is no longer mandatory. With `direct` the lab is used with
  direct SSH on `SERVER_IP` (public IP/hostname): `01` skips Tailscale check/installation and the
  UFW 443 tcp/udp rules, `03` skips Tailscale configuration, `doctor` does not require tailscale and
  the SSH messages are oriented toward firewall/port/key. `TAILNET_NAME` is optional.
  Removed the hard-coded IPs (`100.89.99.65`) from CLI and scripts; `SERVER_IP` is mandatory and validated.
- `devera config`: interactive management of the whole `.env` organized into 10 modules
  (`config/config.schema.conf`), type validation, `.env.bak` backup, masked secrets;
  subcommands `list | show | get | set | reset | validate | edit`, `DEVERA_ENV` to
  operate on an alternative file; automated test in CI.
- Parameters `MONITORING_DIR`, `CI_DIR`, `GITEA_API` in `config.example.env` and schema.
- 3 provisioned Grafana dashboards in `templates/stacks/observability/grafana/provisioning/dashboards/`:
  `node-exporter.json` (host), `containers.json` (cAdvisor), `logs.json` (Loki, with variables).
- Caddy routes `prometheus.lab.danielemaraschi.it` (Prometheus UI) and `alloy.lab.danielemaraschi.it` (Alloy debug).

## [1.3.0] - 2026-12-18

### Added

- **Observability** (`scripts/10-observability.sh`, `templates/stacks/observability/`):
  `monitoring` stack with Prometheus, Grafana, Loki, Grafana Alloy, node-exporter, cAdvisor;
  provisioned datasource and dashboards; Grafana on `grafana.lab.danielemaraschi.it`.
- **CI/CD** (`scripts/11-ci-runner.sh`, `templates/stacks/gitea-runner/`):
  `ci` stack with `act-runner` (Gitea Actions) registered on Gitea, label `ubuntu-latest` → `node:20-bookworm`.
- **13 CI/CD templates** in `templates/deploy/`: nodejs-express, typescript-react-vite,
  python-fastapi, go-service, java-spring-boot, dotnet-webapi, rust-axum, php-laravel,
  ruby-rails, kotlin-gradle, electron, cli-cross, ai-harness (ci.yml + Dockerfile + README).
- Modules `observability` (95) and `ci-runner` (115); steps `10`/`11` in the state (schema 3).
- Documentation `docs/OBSERVABILITY.md`, `docs/CI-CD.md`, `docs/TEMPLATES.md`.

### Changed

- Project CI portable to Gitea `act_runner` (pwsh/docker optional, `LAB_MODE=local` in the CLI tests).

## [1.2.0] - 2026-12-18

### Added

- Architecture organized into **conceptual modules** (`config/modules.conf`):
  `host`, `stack`, `configure`, `network`, `data`, `llm`, `git`, `agents`, `security`,
  `monitoring`, `knowledge`, `ci`, `ide`, `backup`, `updates`, each with priority,
  dependencies, steps (01..09) and docker compose services.
- New CLI commands:
  - `devera modules` — list with priority, step/service state, ready dependencies
  - `devera module <name> status|apply|up|stop|restart|ps|logs|priority N` —
    separate management of each module
  - `devera plan` — full plan (dry-run) in priority order
  - `devera apply [--only|--skip|--from|--priority|--dry-run|--yes|--force]` —
    runs modules in priority order respecting dependencies
- Persistent priority overrides in `config/modules.local.conf` (gitignored) and on the fly with
  `--priority name=N`.
- Parameter `COMPOSE_FILE` (default `$PROJECT_PATH/docker-compose.yml`) for the module services.
- Menu entries 13–15 (modules, plan, apply) and guide `docs/MODULES.md`.

## [1.1.1] - 2026-12-18

### Added

- All skills built and updated to date, versioned in `.agents/skills/`:
  `ai-lab-dm` (router + 14 sub-skills + 9 references) and the 13 method skill families
  (`brainstorming`, `writing-plans`, `executing-plans`, `subagent-driven-development`,
  `test-driven-development`, `verification-before-completion`, `using-git-worktrees`,
  `webapp-testing`, `browser-use`, `handoff`, `triage`, `skill-creator`, `find-skills`).
- `docs/SKILLS.md`: full index of skills and notes on syncing with the workspace.

### Removed

- `knowledge/shared/` (old partial and outdated copies of the lab skills).

## [1.1.0] - 2026-12-18

### Changed

- `scripts/main.sh` becomes the CLI **`devera`** (`bin/devera`, Windows wrapper
  `bin/devera.ps1` / `.cmd`), with subcommands `menu`, `status`, `run`, `doctor`, `shell`,
  `json`, `config`, `init`, `version`, `help` and installation in PATH with `make install`.
- All occurrences of `/opt/arch` in the scripts are parameterized via `LAB_ROOT`
  (with `WORKSPACE_PATH`, `PROJECT_PATH`, `BACKUP_PATH`, `KNOWLEDGE_PATH`, `SECRETS_PATH` derived).
- Server connection parameterized: `SERVER_NAME`, `SERVER_IP`, `SSH_HOST`, `SSH_USER`,
  `SSH_PORT`, `SSH_KEY` used by the CLI, doctor and SSH/tunnel scripts (previously `agent`/`22`/IP were fixed).

### Fixed

- `08-llm-providers.sh` and `09-ide-permissions.sh`: off-by-one arguments in `add/remove/test` and
  `add/remove` tunnel.

## [1.0.0] - 2026-12-18

### Added

- Base structure of the `devera` project with scripting for all lab phases:
  initial configuration, containers, final configuration, updates, backup,
  shared knowledge, CI/CD pipelines, LLM providers and IDE/ADE permissions.
- `scripts/main.sh`: single menu with state updated in `config/lab-state.json`, local (VPS)
  or remote (SSH) mode, non-interactive usage (`--run`, `--status`, `--json`, `--doctor`).
- Windows wrappers: `scripts/main.ps1` and `scripts/main.cmd` (Git Bash / WSL).
- `AGENTS.md` with instructions for AI assistants.
- Documentation (`docs/`), agent skills (`knowledge/shared/`), MIT license.
- Standard GitHub repository files: CI, issue/PR templates, Dependabot, security, contribution.
