# Node.js template (Express)

- `ci.yml`: `npm ci` → lint → test → image build/push to the lab registry.
- `Dockerfile`: multi-stage alpine, starts `src/server.js` (adjust `CMD`/port).
- Required secrets (Gitea/GitHub): `REGISTRY_USER`, `REGISTRY_PASSWORD`.
- Adjust `node-version`, lint/test commands and `EXPOSE` to your project.
