# Deployment templates for technology stacks

Folder `templates/deploy/`, 13 stacks: 10 for the most common languages/frameworks + Electron,
cross-platform CLI and AI harness projects. Index and general instructions in
[`templates/deploy/README.md`](../templates/deploy/README.md).

## Format

Each folder contains:

- `ci.yml` — GitHub/Gitea Actions workflow: `test` on push/PR, `build-push` on `main`
  (login to the `git.lab.danielemaraschi.it` registry, build, push `${{ github.sha }}` and `latest`);
- `Dockerfile` (+ supporting files: `nginx.conf`) where the image makes sense;
- `README.md` — stack, secrets, points to adapt.

Standard repo secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`. For SSH deploy:
`DEPLOY_HOST`, `DEPLOY_USER`, `SSH_KEY`. The `build-push` job requires the docker CLI in the runner:
it works on GitHub-hosted, while on the lab's `act-runner` (job container without docker CLI/socket) it must be
enabled or replaced with a host runner — see `docs/CI-CD.md` § Practical usage and Notes and limitations.

## Template matrix

| Template | Language / framework | Test | Artifact build |
|---|---|---|---|
| `nodejs-express` | Node 20 · Express | `npm run lint` + `npm test` | alpine image |
| `typescript-react-vite` | React · Vite · TS | lint + typecheck | bundle → nginx SPA |
| `python-fastapi` | Python 3.12 · FastAPI | ruff + pytest | uvicorn slim |
| `go-service` | Go | `go vet` + `go test -race` | distroless nonroot |
| `java-spring-boot` | Java 21 · Spring Boot (Maven) | `mvn verify` | fat-jar, JRE alpine |
| `dotnet-webapi` | .NET 8 ASP.NET Core | `dotnet test` | SDK → aspnet |
| `rust-axum` | Rust · Axum | fmt, clippy `-D warnings`, test | slim Debian |
| `php-laravel` | PHP 8.3 · Laravel | composer + artisan test | apache + vendor |
| `ruby-rails` | Ruby 3.3 · Rails | RSpec | ruby-slim + puma |
| `kotlin-gradle` | Kotlin (Gradle, JVM) | `./gradlew test build` | JRE 21 |
| `electron` | Electron (desktop) | lint + test | installer/artifact per OS (matrix) |
| `cli-cross` | Cross-platform Go CLI | `go test` | 6 targets (linux/darwin/windows × amd64/arm64) + sha256 |
| `ai-harness` | AI harness / agents | ruff + pytest + smoke eval | python slim |

## Common customizations

- **Version**: change `node-version`, `python-version`, `go-version`, `java-version`…
  to match the project.
- **Registry**: `REGISTRY` at the top of the workflow; the lab registry is Gitea
  (`git.lab.danielemaraschi.it`), the image is named `${{ github.repository }}`.
- **Deploy to the VPS**: add at the end of `ci.yml`:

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

- **Matrices**: `electron` and `cli-cross` use `strategy.matrix`; on Gitea you need a runner per OS
  (this lab has a Linux runner: Windows/macOS jobs run on GitHub).
- **Infrastructure templates** (not apps): `templates/stacks/observability` and
  `templates/stacks/gitea-runner`, see `docs/OBSERVABILITY.md` and `docs/CI-CD.md`.

## Verification

All 13 `ci.yml` files are validated as YAML by the project CI (`python -c yaml.safe_load_all`)
together with the `.github/` workflows.
