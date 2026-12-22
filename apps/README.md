# apps/ — application shells (Phase 2 and 3)

Planned applications, built on the same core engine (`packages/core`) and catalog (`packages/catalog`):

- `server/` — Fastify API + SSE log streaming + static hosting for the web UI
  (`devera serve`, Phase 2);
- `web/` — React + TypeScript + Vite SPA shared by the browser and the Electron renderer (Phase 2);
- `desktop/` — Electron shell embedding the core and loading the same SPA, packaged with
  electron-builder for Linux, Windows and macOS (Phase 3).

Nothing here yet: Phase 0 and Phase 1 deliver the engine, the catalog and the CLI
(`packages/*`). See `docs/EVOLUTION.md` and `docs/DEVELOPMENT.md`.
