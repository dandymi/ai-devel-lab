# CI/CD: pipelines, runner and deploy

## Proposed tools and choice

| Option | Where it runs | Weight | Integration | Verdict |
|---|---|---|---|---|
| **Gitea Actions** (`act_runner`) | `act-runner` container, stack `/opt/arch/ci` | ~50 MB RAM at rest, ~100 MB image; jobs in containers | native with Gitea (already the lab's registry), GitHub Actions syntax | **chosen** |
| Woodpecker CI | server + agent + DB | ~300 MB | Gitea OAuth plugin | valid alternative, more pieces to manage |
| Jenkins | JVM + agents | ~1 GB RAM, ~500 MB disk | Git/SSH/Docker plugins | mature but heavy for this VPS |
| GitLab CE | omnibus | ≥ 4 GB RAM, ~10 GB disk | all-in-one | **not sustainable** here (VPS 2 vCPU / 8 GB / 90% disk) |
| Drone CI (harness) | server + runner | ~200 MB | Gitea OAuth | project stalled (fork: Gitea actions) |

Pipelines live in the repo (`.github/workflows/*.yml`): Gitea Actions reads them from the same
GitHub folder, so the same files work for both remotes.

## CI stack: `/opt/arch/ci`

| Service | Container | Image | Network |
|---|---|---|---|
| Gitea Actions runner | `act-runner` | `gitea/act_runner:latest` | `devel` (external) + host docker socket |

- Config: `config.yaml` (capacity 1, `container.network: devel`, cache active).
- Secrets in `/opt/arch/ci/.env` (600): `GITEA_INSTANCE_URL=http://gitea:3000`,
  `GITEA_RUNNER_NAME=lab-runner`, `GITEA_RUNNER_LABELS=ubuntu-latest:docker://node:20-bookworm`,
  `GITEA_RUNNER_REGISTRATION_TOKEN` (obtained from `POST /api/v1/user/actions/runners/registration-token`).
- Runner label: `ubuntu-latest` → jobs run in the `node:20-bookworm` container (Node + apt + git).
- The runner launches job containers on the host's docker (socket mounted): same engine as the lab images.
- Verified RAM limit: with 128 MB the process was OOM-killed on the first job → `mem_limit: 384m`.
- The lab's `gitea_token` has scope `write:repository,write:user` (not `write:admin`):
  that is why the runner **user** endpoint is used (`/user/actions/runners/...`), not `/admin/...`.

## Commands

```bash
./bin/ai-devel-lab run 11 deploy       # creates .env with token and starts act-runner
./scripts/11-ci-runner.sh status       # compose ps + runner list via Gitea API
./scripts/11-ci-runner.sh logs
./scripts/11-ci-runner.sh restart
./scripts/11-ci-runner.sh down
```

CLI module: `ai-devel-lab module ci-runner status|apply` (priority 115, depends on `ci`).

## How it works for a project

1. In the project repo: `.github/workflows/ci.yml` (start from `templates/deploy/<stack>/ci.yml`).
2. Push → Gitea queues the workflow → `act-runner` creates the job container with `node:20-bookworm`,
   clones the repo via `http://gitea:3000` (network `devel`), runs the jobs.
3. Image registry: `git.lab.danielemaraschi.it` (Gitea container registry); repo secrets:
   `REGISTRY_USER`, `REGISTRY_PASSWORD`.
4. Deploy: job with `appleboy/ssh-action@v1` (secrets `DEPLOY_HOST`, `DEPLOY_USER`, `SSH_KEY`)
   that runs in the app directory `docker compose pull && docker compose up -d`.

## Practical usage

### 1. Project secrets (Gitea)

Gitea → repository → **Settings → Actions → Secrets**: add
`REGISTRY_USER` (e.g. `admin`), `REGISTRY_PASSWORD` (registry token/credential),
and for deploy `DEPLOY_HOST`, `DEPLOY_USER`, `SSH_KEY`.

**Image registry** (Gitea Container Registry): `git.lab.danielemaraschi.it`.
Login from a lab machine:

```bash
docker login git.lab.danielemaraschi.it -u <user>
```

The `admin/ai-devel-lab` repo uses its own `ci.yml` as a working example (lint + validate);
for a new project copy `templates/deploy/<stack>/ci.yml` into `.github/workflows/ci.yml`
and the `Dockerfile` into the root.

### 2. Starting and watching a pipeline

- Push to `main` (or on a PR): the workflow starts on its own;
  manual: **workflow_dispatch** action (if present in the workflow) from the Actions tab.
- Result: `https://git.lab.danielemaraschi.it/admin/<repo>/actions`.
- From the CLI on the VPS:
  `curl -s -H "Authorization: token $T" "http://127.0.0.1:8082/api/v1/repos/admin/<repo>/actions/runs?limit=3" | python3 -m json.tool | grep -E '"status"|"conclusion"'`.
- Job log: `curl -sL -H "Authorization: token $T" "http://127.0.0.1:8082/api/v1/repos/admin/<repo>/actions/jobs/<id>/logs"`.

### 3. What the lab runner can do (`ubuntu-latest`)

- Job container: `node:20-bookworm` → `node`, `npm`, `git`, `python3` (3.11) and `apt-get` (you are root,
  **no `sudo`**).
- Do not use `actions/setup-python` on this runner: it fails with
  `The version '3.11' ... was not found`; use the system `python3` and `apt-get install python3-yaml`
  (as the lab's `ci.yml` does).
- The job container **has no docker CLI or socket**: the template `build-push` jobs with `docker build`
  work on GitHub-hosted runners, not on `act-runner` as currently configured (see Notes and limitations).
- `ai-devel-lab run 11 deploy|status|logs|restart|down`; runner state: `ai-devel-lab module ci-runner status`.

## Notes and limitations

- The `ai-devel-lab` repo workflows are written to work both on GitHub-hosted runners and on
  act_runner: steps requiring `pwsh` or `docker` are optional (they check `command -v`).
- The job container has no docker CLI/socket: to build images inside CI the default runner does not
  mount it (config `valid_volumes` + privileged at your own risk), or you use a job
  on a host runner (label `linux:host`).
- Gitea Actions supports Linux runners only: the desktop matrix `windows-latest`/`macos-latest`
  of the Electron template runs on GitHub or dedicated runners.
- Capacity 1 (one job at a time) to avoid saturating the VPS; can be raised in `config.yaml`.
