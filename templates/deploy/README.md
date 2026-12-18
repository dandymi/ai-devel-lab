# Template CI/CD e deploy per stack tecnologici

Ogni cartella contiene un workflow pronto (`ci.yml`, sintassi GitHub/Gitea Actions) e, dove ha senso,
il `Dockerfile` e i file di supporto. Per usarlo:

1. copia `ci.yml` in `.github/workflows/ci.yml` del progetto (Gitea Actions legge anche `.github/workflows/`);
2. copia il `Dockerfile` (e i file di supporto) nella radice del progetto;
3. sostituisci `REGISTRY` con il registry del lab (`git.lab.danielemaraschi.it`) e crea i secrets
   `REGISTRY_USER`, `REGISTRY_PASSWORD` nel repository;
4. adegua versioni, comandi di test/build e nomi dei progetti.

Tutti i workflow: `test` su push/PR, `build-push` su `main` (login → build → push `sha` e `latest`).
Per il deploy sul VPS aggiungi un job con `appleboy/ssh-action@v1` che copia/esegue
`docker compose pull && docker compose up -d` nella directory dell'app.

| Cartella | Stack | Note |
|---|---|---|
| `nodejs-express/` | Node.js 20 + Express | Dockerfile alpine, `src/server.js` |
| `typescript-react-vite/` | React + Vite + TypeScript | build → nginx (SPA fallback) |
| `python-fastapi/` | Python 3.12 + FastAPI | uvicorn, ruff + pytest |
| `go-service/` | Go | distroless nonroot, `-race` |
| `java-spring-boot/` | Java 21 + Spring Boot (Maven) | fat-jar, JRE alpine |
| `dotnet-webapi/` | .NET 8 ASP.NET Core | SDK → runtime aspnet |
| `rust-axum/` | Rust + Axum | clippy/fmt/test, builder slim |
| `php-laravel/` | PHP 8.3 + Laravel | composer vendor, apache |
| `ruby-rails/` | Ruby 3.3 + Rails | bundler-cache, RSpec |
| `kotlin-gradle/` | Kotlin (Gradle, JVM) | JDK 21, fat jar |
| `electron/` | Electron (desktop) | matrice Linux/Windows/macOS, artifact installer |
| `cli-cross/` | CLI multipiattaforma (Go) | matrice 6 target + checksum + release su tag |
| `ai-harness/` | AI harness / agenti | pytest + smoke eval con `LLM_BASE_URL`/`LLM_API_KEY` |

Template infrastrutturali in `templates/stacks/`: `observability/` (Prometheus, Grafana, Loki, Alloy,
node-exporter, cAdvisor) e `gitea-runner/` (act_runner per Gitea Actions).
