# Installing and building Devera

Devera ships in three forms from one monorepo:

| Edition | What it is | How you run it |
|---|---|---|
| **Desktop** | Electron app (same UI as the web edition, native menu, automatic updates) | install the Linux/Windows/macOS package, or run from source |
| **Web (PWA)** | Fastify API server + installable browser app | `devera serve` (or any build of `apps/web`) and open the URL |
| **CLI** | `devera` v2 command (catalog, plan, apply, import-legacy, serve) | `node packages/cli/dist/index.js` or `pnpm cli` |

The legacy bash CLI (`bin/devera` + `scripts/01…11`) is untouched and still usable; see
[Deployment](docs/DEPLOYMENT.md) and [Client setup](docs/CLIENT-SETUP.md) for that path.

All tool-managed data lives in one TOML file: `~/.config/devera/devera.toml`
(override with `DEVERA_CONFIG=/path/file.toml` or `DEVERA_HOME=/path/dir`). See
`devera.example.toml` for the full shape (`[settings]`, `[targets.<id>]`,
`[blueprints.<name>]`, `[state.<target>]`).

---

## 1. Requirements (source builds)

- **Node.js ≥ 20** (developed and tested on Node 24.24.0) and **pnpm 12.15.0** — pinned in
  `packageManager`; dependencies use exact versions (`save-exact=true` in `.npmrc`) and
  `pnpm-lock.yaml` is committed:
  ```bash
  corepack enable && corepack prepare pnpm@12.15.0 --activate
  # or: npm install -g pnpm@12.15.0
  ```
- **git**, a C/C++ toolchain only if your platform has no prebuilt for `cpu-features`
  (optional; `pnpm-workspace.yaml` already allows the needed install scripts for
  esbuild, ssh2, cpu-features, electron and electron-winstaller).
- For the **legacy script path** additionally: `bash`, `ssh`, `docker` (on the target VPS),
  `python3` (used by maintenance scripts); Windows users need Git Bash or WSL (see
  [Client setup](docs/CLIENT-SETUP.md)).

## 2. Get the source, build, test

```bash
git clone https://github.com/dandymi/devera.git
cd devera
pnpm install --frozen-lockfile
pnpm check          # canonical gate: build + tests + typecheck + lint (54 tests)
pnpm build          # only the build: packages (shared, catalog, core, cli) + apps (server, web, desktop)
node packages/cli/dist/index.js catalog validate
```

`pnpm check` expands to `pnpm test` (build + vitest: shared 11, catalog 6, core 32, server 5),
`pnpm typecheck`, `pnpm lint`. Use `pnpm test` when you only need the tests.

`pnpm build` runs, in workspace order: TypeScript builds of `packages/*`, `apps/server`,
`packages/cli`, the Vite production build of `apps/web` into `apps/web/dist`, and the
Electron main/preload build of `apps/desktop` into `apps/desktop/dist`.

If `pnpm install` reports ignored build scripts, they are already listed under
`allowBuilds` in `pnpm-workspace.yaml`; if the Electron binary was not downloaded:

```bash
node apps/desktop/node_modules/electron/install.js
```

## 3. Run from source

### CLI

```bash
node packages/cli/dist/index.js --help          # or: pnpm cli --help
node packages/cli/dist/index.js catalog list
# import an existing lab (legacy .env + config/lab-state.json) into devera.toml
node packages/cli/dist/index.js --config ./devera.toml import-legacy \
  --env .env --state config/lab-state.json --seed-state
node packages/cli/dist/index.js --config ./devera.toml plan --blueprint <name>
```

Without `--config` the CLI uses `~/.config/devera/devera.toml` (created on first save).
The catalog directory defaults to the bundled catalog; override with `--catalog <dir>`.

### Web edition (API + PWA)

```bash
pnpm build
node packages/cli/dist/index.js serve                 # http://127.0.0.1:4310
node packages/cli/dist/index.js serve --port 8080 --host 0.0.0.0 --static apps/web/dist
```

Endpoints: `GET /api/meta`, `GET /api/schema` (Settings UI metadata), `GET|PUT /api/config`,
`GET|PUT /api/config/raw`, `GET /api/catalog`, `GET /api/dashboard`, `GET /api/updates`,
`POST /api/updates/check`, `POST /api/updates/install`.

The server has **no built-in authentication**: keep it on `127.0.0.1`/tailnet, or put it
behind an authenticating HTTPS reverse proxy (Caddy, nginx). HTTPS is required to install
the PWA as an app in the browser (service workers only work on `localhost` or HTTPS); open
the page in Chromium and use the browser's *Install app* action.

### Desktop edition (Electron)

```bash
pnpm build
pnpm --filter @devera/desktop start                   # development, uses ~/.config/devera/devera.toml
DEVERA_CONFIG=/path/devera.toml pnpm --filter @devera/desktop start
```

The Electron main process starts the same API in-process on `127.0.0.1` (random free
port), loads the same UI and exposes a native menu (Settings, Check for Updates, About,
Help, View). `window.devera.onMenuAction` is wired through the preload script.

## 4. Build the installers

Packaging is done with electron-builder from the `apps/desktop` package. The app version
comes from `apps/desktop/package.json`; the release workflow stamps it from the git tag.

| Platform | Command | Output in `apps/desktop/release/` | Host requirement |
|---|---|---|---|
| Linux AppImage | `pnpm --filter @devera/desktop exec electron-builder --linux AppImage --publish never` | `Devera-<version>.AppImage` | Linux |
| Linux deb | `… --linux deb --publish never` | `devera_<version>_amd64.deb` | Linux (`dpkg-deb`, `fakeroot`; electron-builder ships fpm) |
| Linux rpm | `… --linux rpm --publish never` | `devera-<version>.x86_64.rpm` | Linux with `rpmbuild` (`sudo apt-get install rpm` on Debian/Ubuntu/Mint) |
| Windows setup | `… --win nsis --publish never` | `Devera Setup <version>.exe` | Windows, or Linux with Wine |
| macOS dmg | `… --mac dmg --publish never` | `Devera-<version>.dmg` | macOS |
| All Linux targets | `… --linux AppImage deb rpm --publish never` | the three files above + `latest-linux.yml` | Linux |

Notes:

- Build `apps/web` first (`pnpm build`): the web assets are copied into the package as
  `resources/web` (`extraResources`), the server code and dependencies go into
  `resources/app.asar`.
- `build.publish` targets GitHub Releases `dandymi/devera`; `--publish always` (used by
  CI with `GH_TOKEN`) creates/updates the release and uploads `latest*.yml` feeds that
  electron-updater consumes. For local packaging keep `--publish never`.
- Config is pre-set for all platforms: `executableName: "devera"`, per-target
  `artifactName`/`packageName`, `build/icon.png` (512×512, electron-builder derives
  `.ico`/`.icns`), `homepage` and `author` (required by fpm), `deb`/`rpm` runtime
  dependencies.
- Cross-building Windows/macOS artifacts from Linux is not supported for dmg and needs
  Wine for nsis; use the CI workflow instead.

### Building all five artifacts with CI

`.github/workflows/release.yml` runs on tag `v*.*.*` (or manually from the Actions tab):

1. stamps the tag version into `apps/desktop/package.json`;
2. builds on `ubuntu-latest` (installs `rpm`, produces AppImage, deb, rpm),
   `windows-latest` (nsis) and `macos-latest` (dmg, unsigned);
3. publishes the files and `latest*.yml` to the GitHub Release and uploads them as
   workflow artifacts.

```bash
git tag v2.0.0 && git push github v2.0.0
```

### Manual build commands (equivalent)

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @devera/desktop exec electron-builder --linux AppImage deb rpm --publish never
```

## 5. Install the packages

### Linux — AppImage

```bash
chmod +x Devera-<version>.AppImage
./Devera-<version>.AppImage
```

Needs FUSE 2 (`sudo apt-get install libfuse2`, or `libfuse2t64` on newer Ubuntu/Mint) or run with
`APPIMAGE_EXTRACT_AND_RUN=1 ./Devera-<version>.AppImage`. Optional desktop integration:
AppImageLauncher or a `.desktop` file of your own.

### Linux — deb (Debian, Ubuntu, Mint)

```bash
sudo apt install ./devera_<version>_amd64.deb
devera                                           # installed as /opt/Devera/devera
sudo apt remove devera                           # uninstall (config in ~/.config/devera stays)
```

### Linux — rpm (Fedora, RHEL, openSUSE)

```bash
sudo dnf install ./devera-<version>.x86_64.rpm   # or: sudo rpm -i ./devera-<version>.x86_64.rpm
sudo dnf remove devera
```

### Windows

Run `Devera Setup <version>.exe` (NSIS installer; per-user install, no admin prompt
unless you choose a machine-wide location). The binary is not code-signed yet, so
SmartScreen may ask you to confirm (*More info → Run anyway*).

### macOS

Open `Devera-<version>.dmg`, drag **Devera** into *Applications*. The build is unsigned and
not notarized, so the first launch needs *right-click → Open*, or:

```bash
xattr -dr com.apple.quarantine /Applications/Devera.app
```

### Web edition (PWA)

Run `devera serve` (locally or on a server behind HTTPS) and open `http://host:4310`.
In Chromium/Chrome use *Install app* (address bar icon or menu) to install the PWA.
The service worker caches the app shell offline; API calls always go to the network.

## 6. Configuration and first run

- Default config path: `~/.config/devera/devera.toml` (created with mode 600 on first
  save). `DEVERA_CONFIG` points to another file, `DEVERA_HOME` changes the base
  directory. The Settings window in the web/desktop UI edits the same file (including a
  *Raw TOML* editor); the CLI edits it via `targets`, `import-legacy`, `plan`, `apply`.
- Start from the example or import an existing lab:
  ```bash
  cp devera.example.toml ~/.config/devera/devera.toml
  # or
  node packages/cli/dist/index.js --config ~/.config/devera/devera.toml import-legacy \
    --env .env --state config/lab-state.json --seed-state
  ```
- Targets are SSH servers (`mode = "ssh"`, `host`, `port`, `user`, `key`, `workdir`) or
  `mode = "local"`. SSH keys are referenced by path, never stored in the config.
- Automatic updates (desktop, packaged builds only) are controlled by the
  `auto_update_check` setting in `[settings]` and by the *Check for Updates* menu entry;
  feeds come from GitHub Releases. Development runs (`electron .`) never self-update.

## 7. Legacy bash CLI

The legacy path is unchanged and independent of the Node toolchain:

```bash
cp config/config.example.env .env && chmod 600 .env
./bin/devera              # menu (Linux / macOS / Git Bash / WSL)
./bin/devera status
./bin/devera plan
```

See [Deployment](docs/DEPLOYMENT.md), [Parameterization](docs/PARAMETERIZATION.md) and
[Client setup](docs/CLIENT-SETUP.md).

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| `electron` fails to start from source | `node apps/desktop/node_modules/electron/install.js` |
| `ERR_PNPM_IGNORED_BUILDS` on install | keep the packages listed in `allowBuilds` in `pnpm-workspace.yaml` (esbuild, ssh2, cpu-features, electron, electron-winstaller) |
| `serve` prints *web UI build not found* / page is blank | run `pnpm --filter @devera/web build` (the web build lands in `apps/web/dist`) or pass `--static <dir>` |
| `Need executable 'rpmbuild'` when building rpm | install the `rpm` package (`sudo apt-get install rpm`) and make sure `/usr/bin` is in the `PATH` of the shell running electron-builder |
| Port 4310 already in use | `serve --port <other>` |
| Desktop app starts but shows the wrong data | it uses `DEVERA_CONFIG` if set, otherwise `~/.config/devera/devera.toml` |
| PWA cannot be installed | serve over HTTPS (or use `localhost`) — service workers require a secure context |
| `pnpm install` wants to run scripts | pnpm 12 asks approval; the repository accepts the needed ones in `pnpm-workspace.yaml` (`allowBuilds` map) |
| Reset everything | stop the app, remove `~/.config/devera/` (config + state) — packages themselves hold no data |

## 9. Uninstall

- Linux deb/rpm: `sudo apt remove devera` / `sudo dnf remove devera`; AppImage: delete the file.
- Windows: *Settings → Apps → Devera → Uninstall*.
- macOS: drag `/Applications/Devera.app` to the Trash.
- Data/config: delete `~/.config/devera/` (or the file pointed to by `DEVERA_CONFIG`).
- Source checkout: remove the clone directory.
