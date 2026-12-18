# Template Node.js (Express)

- `ci.yml`: `npm ci` → lint → test → build/push immagine su registry del lab.
- `Dockerfile`: multi-stage alpine, avvia `src/server.js` (adegua `CMD`/porta).
- Segreti richiesti (Gitea/GitHub): `REGISTRY_USER`, `REGISTRY_PASSWORD`.
- Adegua `node-version`, comandi lint/test e `EXPOSE` al tuo progetto.
