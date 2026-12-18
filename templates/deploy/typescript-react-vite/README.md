# Template React + Vite (TypeScript)

- `ci.yml`: `npm ci`, lint, typecheck, build del bundle.
- `Dockerfile`: build Node → serve con `nginx:alpine` (SPA fallback in `nginx.conf`).
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
- Per API esterne configura `.env.production` o variabili al build.
