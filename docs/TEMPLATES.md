# Template di deploy per stack tecnologici

Cartella `templates/deploy/`, 13 stack: 10 per i linguaggi/framework più diffusi + Electron,
CLI multipiattaforma e progetti AI harness. Indice e istruzioni generali in
[`templates/deploy/README.md`](../templates/deploy/README.md).

## Formato

Ogni cartella contiene:

- `ci.yml` — workflow GitHub/Gitea Actions: `test` su push/PR, `build-push` su `main`
  (login al registry `git.lab.danielemaraschi.it`, build, push `${{ github.sha }}` e `latest`);
- `Dockerfile` (+ file di supporto: `nginx.conf`) dove l'immagine ha senso;
- `README.md` — stack, segreti, punti da adattare.

Segreti standard del repo: `REGISTRY_USER`, `REGISTRY_PASSWORD`. Per il deploy SSH:
`DEPLOY_HOST`, `DEPLOY_USER`, `SSH_KEY`. Il job `build-push` richiede il docker CLI nel runner:
funziona su GitHub-hosted, mentre sull'`act-runner` del lab (container job senza docker CLI/socket) va
abilitato o sostituito con un runner host — vedi `docs/CI-CD.md` § Uso pratico e Note e limiti.

## Matrice template

| Template | Linguaggio / framework | Test | Build artefatto |
|---|---|---|---|
| `nodejs-express` | Node 20 · Express | `npm run lint` + `npm test` | immagine alpine |
| `typescript-react-vite` | React · Vite · TS | lint + typecheck | bundle → nginx SPA |
| `python-fastapi` | Python 3.12 · FastAPI | ruff + pytest | uvicorn slim |
| `go-service` | Go | `go vet` + `go test -race` | distroless nonroot |
| `java-spring-boot` | Java 21 · Spring Boot (Maven) | `mvn verify` | fat-jar, JRE alpine |
| `dotnet-webapi` | .NET 8 ASP.NET Core | `dotnet test` | SDK → aspnet |
| `rust-axum` | Rust · Axum | fmt, clippy `-D warnings`, test | slim Debian |
| `php-laravel` | PHP 8.3 · Laravel | composer + artisan test | apache + vendor |
| `ruby-rails` | Ruby 3.3 · Rails | RSpec | ruby-slim + puma |
| `kotlin-gradle` | Kotlin (Gradle, JVM) | `./gradlew test build` | JRE 21 |
| `electron` | Electron (desktop) | lint + test | installer/artifact per OS (matrice) |
| `cli-cross` | CLI Go multipiattaforma | `go test` | 6 target (linux/darwin/windows × amd64/arm64) + sha256 |
| `ai-harness` | AI harness / agenti | ruff + pytest + smoke eval | python slim |

## Personalizzazioni comuni

- **Versione**: cambia `node-version`, `python-version`, `go-version`, `java-version`…
  coincidendo con il progetto.
- **Registry**: `REGISTRY` in testa al workflow; il registry del lab è Gitea
  (`git.lab.danielemaraschi.it`), l'immagine si chiama `${{ github.repository }}`.
- **Deploy sul VPS**: aggiungi in coda a `ci.yml`:

```yaml
  deploy:
    needs: build-push
    runs-on: ubuntu-latest
    steps:
      - uses: appleboy/ssh-action@v1.0.0
        with:
          host: ${{ secrets.DEPLOY_HOST }}
          username: ${{ secrets.DEPLOY_USER }}
          key: ${{ secrets.SSH_KEY }}
          script: |
            cd /opt/arch/apps/<app>
            docker compose pull && docker compose up -d
```

- **Matrici**: `electron` e `cli-cross` usano `strategy.matrix`; su Gitea serve un runner per OS
  (su questo lab c'è un runner Linux: le job Windows/macOS girano su GitHub).
- **Template infrastrutturali** (non app): `templates/stacks/observability` e
  `templates/stacks/gitea-runner`, vedi `docs/OBSERVABILITY.md` e `docs/CI-CD.md`.

## Verifica

Tutti i 13 `ci.yml` sono validati come YAML dalla CI del progetto (`python -c yaml.safe_load_all`)
insieme ai workflow `.github/`.
