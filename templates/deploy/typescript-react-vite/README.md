# React + Vite template (TypeScript)

- `ci.yml`: `npm ci`, lint, typecheck, bundle build.
- `Dockerfile`: Node build → serve with `nginx:alpine` (SPA fallback in `nginx.conf`).
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
- For external APIs configure `.env.production` or build-time variables.
