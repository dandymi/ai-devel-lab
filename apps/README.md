# apps/ — Devera application shells

- `server/` — `@devera/server`: Fastify API + static hosting (serves the web UI build).
  Endpoints: `GET /api/meta`, `GET|PUT /api/config`, `GET|PUT /api/config/raw`,
  `GET /api/catalog`, `GET /api/dashboard` (per-server resource prerequisites),
  `GET /api/updates`, `POST /api/updates/check`, `POST /api/updates/install`.
  Used by the CLI (`devera serve`) and embedded by the Electron shell.
- `web/` — `@devera/web`: React + TypeScript + Vite SPA / **PWA** (manifest, service worker,
  icons). Dashboard with sections (Servers + placeholders), in-app Settings window mapping the
  whole `devera.toml` (Settings, Targets, Blueprints with the tool library per module, State,
  Raw TOML), minimal menu: Settings, Updates, About, Help (placeholder).
- `desktop/` — `@devera/desktop`: Electron main process; starts the API on `127.0.0.1` (ephemeral
  port), loads the same SPA, minimal native menu (Settings, Check for Updates, About, Help, View),
  preload exposing `window.devera.onMenuAction`, automatic updates via electron-updater (packaged
  builds) and electron-builder targets (AppImage/deb, NSIS, dmg).

```bash
pnpm build                                       # builds packages + server + web + desktop
node packages/cli/dist/index.js serve            # web edition → http://127.0.0.1:4310
pnpm --filter @devera/desktop start             # desktop edition (Electron)
```

If the Electron binary is missing (pnpm skipped the postinstall): `node apps/desktop/node_modules/electron/install.js`.
