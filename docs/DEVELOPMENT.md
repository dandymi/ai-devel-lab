# Development guide — Devera v2 (engine, catalog, CLI)

**Devera — Development Remote AI**: prepare one or more remote servers as AI-assisted development
environments. The repository hosts two generations side by side:

- **legacy v1** — the bash CLI (`bin/devera`, `scripts/01..11`, `config/`, `templates/`): still
  usable and unchanged, installed with `make install`;
- **v2** — the TypeScript monorepo (`packages/*`, `apps/*`): catalog-driven engine with a
  per-module tool library, a single TOML configuration file, planner, transports and CLI.

## Prerequisites

- Node.js >= 20 (24 recommended)
- pnpm (12.x)

## Quick start

```bash
pnpm install
pnpm build          # tsc for every package (topological order)
pnpm test           # build + vitest for shared, catalog, core
pnpm typecheck      # tsc --noEmit for every package
pnpm lint           # biome check (lint + format)
pnpm lint:fix       # biome check --write
```

The CLI runs from the built output (`packages/cli/dist/index.js`, binary name `devera`):

```bash
pnpm cli --help
# or: node packages/cli/dist/index.js --help
```

> pnpm runs build scripts only for allow-listed packages (see `allowBuilds` in
> `pnpm-workspace.yaml`: `esbuild`, `ssh2`, `cpu-features`).

## Repository layout

```
packages/
  shared/   @devera/shared   zod schemas (module, tool, blueprint, state, target, config) + option coercion
  catalog/  @devera/catalog  loader, validation, and the catalog data (modules/, assets/)
  core/     @devera/core     resolver, planner, executor, transports (local/ssh), TOML config store, legacy import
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

## Apps — web (PWA) and desktop (Electron)

```bash
pnpm build                                        # packages + server + web + desktop
node packages/cli/dist/index.js serve             # web edition → http://127.0.0.1:4310 (API + PWA)
pnpm --filter @devera/desktop start              # desktop edition (Electron)
```

- **API (`apps/server`)**: `GET /api/meta`, `GET|PUT /api/config`, `GET|PUT /api/config/raw`,
  `GET /api/catalog`, `GET /api/dashboard` (per-server **resource prerequisites** computed from the
  blueprint tools), `GET /api/updates`, `POST /api/updates/check`, `POST /api/updates/install`.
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

### Packaging native artifacts (electron-builder)

```bash
pnpm --filter @devera/desktop exec electron-builder --linux AppImage deb rpm --publish never
```

- Output in `apps/desktop/release/`: `Devera-<version>.AppImage`, `devera_<version>_amd64.deb`,
  `devera-<version>.x86_64.rpm`; Windows NSIS `Devera Setup <version>.exe`; macOS `Devera-<version>.dmg`.
- Verified on the Linux dev desktop: **AppImage** (packaged app actually launched headless) and **deb**.
  **rpm** needs `rpmbuild` (`sudo apt-get install rpm`, not installed there). **exe** needs Windows or
  Wine; **dmg** needs macOS. `.github/workflows/release.yml` builds all five on tag `v*.*.*`
  (ubuntu + windows + macos runners) and publishes them with `latest*.yml` to the GitHub release
  (feeds electron-updater; `GH_TOKEN` = `secrets.GITHUB_TOKEN`).
- Config must keep: `executableName: "devera"` (the scoped package name `@devera/desktop` breaks
  file paths), per-target `artifactName` for deb/rpm (`packageName: devera`), `homepage` and
  `author` (required by fpm), `build/icon.png` 512x512 (electron-builder derives ico/icns),
  `build.publish` → `resources/app-update.yml`. Version comes from `apps/desktop/package.json`
  (the release workflow stamps it from the tag).

## The configuration file — `devera.toml`

**Everything the tool manages lives in one TOML file**, read and written transparently by the CLI,
and — in Phase 2/3 — by the web UI and the Electron app (same schema, same store):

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

[blueprints.lab.modules.host]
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

## CLI walkthrough

```bash
D="node packages/cli/dist/index.js"

$D catalog validate                 # schema + references + template assets
$D catalog list                     # modules with their tools
$D catalog show network/caddy       # one tool manifest in detail
$D catalog show llm                 # module + all its tools

$D targets add vps-1 --host 100.64.0.10 --user agent --port 22 --key ~/.ssh/id_ed25519
$D targets list
$D targets test vps-1               # real SSH round-trip: uname + docker --version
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

- `packages/shared/test` — schemas and option coercion;
- `packages/catalog/test` — reference catalog loads/validates, loader error paths;
- `packages/core/test` — resolver, planner/executor integration with `LocalTransport`
  (install → idempotent re-plan → update → remove, failures, verify), TOML config store,
  legacy import. `test/helpers.ts` builds temporary catalogs through the real loader.
