# CI/CD and deploy templates for technology stacks

Each folder contains a ready workflow (`ci.yml`, GitHub/Gitea Actions syntax) and, where it makes sense,
the `Dockerfile` and supporting files. To use it:

1. copy `ci.yml` to `.github/workflows/ci.yml` in the project (Gitea Actions also reads `.github/workflows/`);
2. copy the `Dockerfile` (and supporting files) to the project root;
3. replace `REGISTRY` with the lab registry (`git.lab.danielemaraschi.it`) and create the secrets
   `REGISTRY_USER`, `REGISTRY_PASSWORD` in the repository;
4. adjust versions, test/build commands and project names.

All workflows: `test` on push/PR, `build-push` on `main` (login → build → push `sha` and `latest`).
For VPS deploy add a job with `appleboy/ssh-action@v1` that copies/runs
`docker compose pull && docker compose up -d` in the app directory.

| Folder | Stack | Notes |
|---|---|---|
| `nodejs-express/` | Node.js 20 + Express | alpine Dockerfile, `src/server.js` |
| `typescript-react-vite/` | React + Vite + TypeScript | build → nginx (SPA fallback) |
| `python-fastapi/` | Python 3.12 + FastAPI | uvicorn, ruff + pytest |
| `go-service/` | Go | distroless nonroot, `-race` |
| `java-spring-boot/` | Java 21 + Spring Boot (Maven) | fat-jar, JRE alpine |
| `dotnet-webapi/` | .NET 8 ASP.NET Core | SDK → runtime aspnet |
| `rust-axum/` | Rust + Axum | clippy/fmt/test, builder slim |
| `php-laravel/` | PHP 8.3 + Laravel | composer vendor, apache |
| `ruby-rails/` | Ruby 3.3 + Rails | bundler-cache, RSpec |
| `kotlin-gradle/` | Kotlin (Gradle, JVM) | JDK 21, fat jar |
| `electron/` | Electron (desktop) | Linux/Windows/macOS matrix, installer artifact |
| `cli-cross/` | Cross-platform CLI (Go) | 6-target matrix + checksum + release on tag |
| `ai-harness/` | AI harness / agents | pytest + smoke eval with `LLM_BASE_URL`/`LLM_API_KEY` |

Infrastructure templates in `templates/stacks/`: `observability/` (Prometheus, Grafana, Loki, Alloy,
node-exporter, cAdvisor) and `gitea-runner/` (act_runner for Gitea Actions).
