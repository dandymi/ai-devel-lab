# CI/CD: pipeline, runner e deploy

## Strumenti proposti e scelta

| Opzione | Dove gira | Peso | Integrazione | Verdetto |
|---|---|---|---|---|
| **Gitea Actions** (`act_runner`) | container `act-runner`, stack `/opt/arch/ci` | ~50 MB RAM a riposo, immagine ~100 MB; job in container | nativa con Gitea (già registry del lab), sintassi GitHub Actions | **scelta** |
| Woodpecker CI | server + agent + DB | ~300 MB | plugin Gitea OAuth | valida alternativa, più pezzi da gestire |
| Jenkins | JVM + agenti | ~1 GB RAM, ~500 MB disco | plugin Git/SSH/Docker | maturo ma pesante per questo VPS |
| GitLab CE | omnibus | ≥ 4 GB RAM, ~10 GB disco | tutto-in-uno | **non sostenibile** qui (VPS 2 vCPU / 8 GB / disco 90%) |
| Drone CI (harness) | server + runner | ~200 MB | OAuth Gitea | progetto in stallo (fork: Gitea actions) |

Le pipeline stanno nel repo (`.github/workflows/*.yml`): Gitea Actions le legge dalla stessa
cartella GitHub, quindi gli stessi file valgono per entrambi i remoti.

## Stack CI: `/opt/arch/ci`

| Servizio | Container | Immagine | Rete |
|---|---|---|---|
| runner Gitea Actions | `act-runner` | `gitea/act_runner:latest` | `devel` (esterna) + socket docker host |

- Config: `config.yaml` (capacity 1, `container.network: devel`, cache attiva).
- Segreti in `/opt/arch/ci/.env` (600): `GITEA_INSTANCE_URL=http://gitea:3000`,
  `GITEA_RUNNER_NAME=lab-runner`, `GITEA_RUNNER_LABELS=ubuntu-latest:docker://node:20-bookworm`,
  `GITEA_RUNNER_REGISTRATION_TOKEN` (ottenuto da `POST /api/v1/user/actions/runners/registration-token`).
- Label runner: `ubuntu-latest` → i job girano in container `node:20-bookworm` (Node + apt + git).
- Il runner lancia container job sul docker dell'host (socket montato): stesso motore delle immagini del lab.
- Limite RAM verificato: con 128 MB il processo veniva OOM-killato al primo job → `mem_limit: 384m`.
- Il token `gitea_token` del lab ha scope `write:repository,write:user` (non `write:admin`):
  per questo si usa l'endpoint **user** dei runner (`/user/actions/runners/...`), non `/admin/...`.

## Comandi

```bash
./bin/ai-devel-lab run 11 deploy       # crea .env con token e avvia act-runner
./scripts/11-ci-runner.sh status       # compose ps + elenco runner via API Gitea
./scripts/11-ci-runner.sh logs
./scripts/11-ci-runner.sh restart
./scripts/11-ci-runner.sh down
```

Modulo CLI: `ai-devel-lab module ci-runner status|apply` (priorità 115, dipende da `ci`).

## Come funziona per un progetto

1. Nel repo del progetto: `.github/workflows/ci.yml` (parti da `templates/deploy/<stack>/ci.yml`).
2. Push → Gitea accoda il workflow → `act-runner` crea il container job con `node:20-bookworm`,
   clona il repo via `http://gitea:3000` (rete `devel`), esegue i job.
3. Registry immagini: `git.lab.danielemaraschi.it` (container registry di Gitea); secrets del repo:
   `REGISTRY_USER`, `REGISTRY_PASSWORD`.
4. Deploy: job con `appleboy/ssh-action@v1` (secrets `DEPLOY_HOST`, `DEPLOY_USER`, `SSH_KEY`)
   che esegue nella directory dell'app `docker compose pull && docker compose up -d`.

## Note e limiti

- I workflow del repo `ai-devel-lab` sono scritti per funzionare sia su GitHub-hosted runner sia
  su act_runner: i passi che richiedono `pwsh` o `docker` sono opzionali (controllano `command -v`).
- Il container job non ha il docker CLI/socket: per build di immagini dentro il CI il runner di
  default non lo monta (config `valid_volumes` + privileged a proprio rischio), oppure si usa un job
  su un runner host (label `linux:host`).
- Gitea Actions supporta solo runner Linux: la matrice desktop `windows-latest`/`macos-latest`
  del template Electron gira su GitHub o su runner dedicati.
- Capacità 1 (un job alla volta) per non saturare il VPS; alzabile in `config.yaml`.
