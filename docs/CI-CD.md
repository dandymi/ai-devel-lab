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

## Uso pratico

### 1. Segreti di progetto (Gitea)

Gitea → repository → **Settings → Actions → Secrets**: aggiungi
`REGISTRY_USER` (es. `admin`), `REGISTRY_PASSWORD` (token/credenziale del registry),
e per il deploy `DEPLOY_HOST`, `DEPLOY_USER`, `SSH_KEY`.

**Registry immagini** (Gitea Container Registry): `git.lab.danielemaraschi.it`.
Login da una macchina del lab:

```bash
docker login git.lab.danielemaraschi.it -u <utente>
```

Il repo `admin/ai-devel-lab` usa il proprio `ci.yml` come esempio funzionante (lint + validate);
per un progetto nuovo copia `templates/deploy/<stack>/ci.yml` in `.github/workflows/ci.yml`
e il `Dockerfile` nella radice.

### 2. Avviare e guardare una pipeline

- Push su `main` (o su una PR): il workflow parte da solo;
  manuale: azione **workflow_dispatch** (se presente nel workflow) dalla scheda Actions.
- Esito: `https://git.lab.danielemaraschi.it/admin/<repo>/actions`.
- Da CLI sul VPS:
  `curl -s -H "Authorization: token $T" "http://127.0.0.1:8082/api/v1/repos/admin/<repo>/actions/runs?limit=3" | python3 -m json.tool | grep -E '"status"|"conclusion"'`.
- Log di un job: `curl -sL -H "Authorization: token $T" "http://127.0.0.1:8082/api/v1/repos/admin/<repo>/actions/jobs/<id>/logs"`.

### 3. Cosa sa fare il runner del lab (`ubuntu-latest`)

- Container job: `node:20-bookworm` → `node`, `npm`, `git`, `python3` (3.11) e `apt-get` (si è root,
  **niente `sudo`**).
- Non usare `actions/setup-python` su questo runner: fallisce con
  `The version '3.11' ... was not found`; usa `python3` di sistema e `apt-get install python3-yaml`
  (come fa il `ci.yml` del lab).
- Il container job **non ha docker CLI né socket**: i job `build-push` dei template con `docker build`
  funzionano su runner GitHub-hosted, non su `act-runner` come configurato ora (vedi Note e limiti).
- `ai-devel-lab run 11 deploy|status|logs|restart|down`; stato runner: `ai-devel-lab module ci-runner status`.

## Note e limiti

- I workflow del repo `ai-devel-lab` sono scritti per funzionare sia su GitHub-hosted runner sia
  su act_runner: i passi che richiedono `pwsh` o `docker` sono opzionali (controllano `command -v`).
- Il container job non ha il docker CLI/socket: per build di immagini dentro il CI il runner di
  default non lo monta (config `valid_volumes` + privileged a proprio rischio), oppure si usa un job
  su un runner host (label `linux:host`).
- Gitea Actions supporta solo runner Linux: la matrice desktop `windows-latest`/`macos-latest`
  del template Electron gira su GitHub o su runner dedicati.
- Capacità 1 (un job alla volta) per non saturare il VPS; alzabile in `config.yaml`.
