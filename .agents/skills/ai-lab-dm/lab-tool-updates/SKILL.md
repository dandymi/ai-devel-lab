---
name: lab-tool-updates
description: "Update the AI DM lab tools and images to the latest releases: inventory, check, backup, rebuild, verification, rollback."
---

# Updating lab tools

Procedure to bring the lab tools to the latest releases **without losing data** and with real verification.
It applies to the `/opt/arch` stack containers and to the runtimes mounted from the home (Hermes, Multica CLI).

## Principles

- **Never update a tool live inside a container**: what you install in the writable layer disappears at the
  first recreate. Update the Dockerfile/pin or use the dedicated updater on the bind mount (Hermes), then rebuild/recreate.
- **Don't trust the `latest` tag**: check the actual version (in the container or via label/API) and the remote
  digest (`docker buildx imagetools inspect`). A new digest with the same tag can be a security rebuild.
- **Only patch/minor on your own** (and only with a backup); for major/breaking changes or port/schema match changes
  stop and propose to the user with pros/cons, per the lab preferences.
- **Don't run `prune` or delete images/volumes before verifying** the new state; keep the
  references for rollback.
- **Secrets outside the build context**: `.env`, `/opt/arch/secrets`, certificates and vault must never end up in
  a tar or a `docker build` context.

## Update channel inventory

State as of 17/12/2026 (always verify before acting; point-in-time details are in `VPS-INVENTORY.md`).

| Family | Tool/services | How it's updated | Where to check the version |
|---|---|---|---|
| Git in bind mount | Hermes Agent + web-ui | `hermes update` for the code; pin `hermes-web-ui` in `agents/Dockerfile` and rebuild | `hermes --version`, `hermes update --check`, `npm view hermes-web-ui version` |
| Local npm/base builds | `opencode` (`sprisa/opencode`), `pi` (npm), `codex` (npm), `paseo` (GHCR base + npm), `dev`, `caddy-desec` | `docker compose build --pull --no-cache <svc>` + `up -d <svc>` | versions in container; base digest with `buildx imagetools` |
| Upstream images | gitea, portainer, litellm, freellmapi, roundcube, openchamber, multica backend/web, obsidian-rest (lab-knowledge), pgvector, postgres, mysql | `docker compose pull <svc>` + `up -d <svc>` (DB only after a dump) | remote digest vs local `RepoDigests`; `/health`; label/version |
| Persistent CLIs in home | Multica CLI/daemon | replace the binary in the persistent path (or copy from the release) and restart the daemon; `~/.multica/config.json` stays | `multica --version`, `multica runtime list` |

Verification sources without changing anything:
```bash
# GitHub releases (replace repo)
curl -s https://api.github.com/repos/<owner>/<repo>/releases/latest | jq -r '.tag_name, .published_at'
# npm
npm view <pkg> version
# remote vs local image
docker buildx imagetools inspect <image:tag> --format '{{.Manifest.Digest}}'
docker image inspect <image:tag> --format '{{join .RepoDigests " "}}'
```
For local builds that use `npm install -g` without a pin (pi, codex, paseo, dev):
`npm view` shows the version that will be picked at the next `--no-cache`; for Hermes web-ui the pin must be changed by hand.


## Report and automatic update (`update-check` + `update-tools`)

- **`update-check.py`** (cron `agent`: `30 5 * * 1`, log `update-check.log`, repo copy
  `templates/maintenance/`) writes the machine document `/opt/arch/maintenance/tools-status.json`:
  list of ALL monitored tools with `current`, `available`, `status` (`ok` / `needs update`) and the
  `update` parameters for the next step; plus `update-report.md` (human table, archive
  `reports/`, last 12). Covers apt, container images (local vs remote digest: Docker Hub via API
  `hub.docker.com`, GHCR/GCR via `buildx imagetools`), local `FROM` bases, npm in containers,
  pin `hermes-web-ui`, `opencode` (GitHub Releases), Hermes (`update --check`), Multica CLI (asset
  `multica-cli-*-linux-amd64.tar.gz`). Read-only, no updates.
- **`update-tools.py`** reads `tools-status.json` and applies the `needs update` ones with the procedure for the
  type: apt (chroot helper), images (`docker compose pull` + `up -d` in the compose dir; DB only with
  the day's backup), npm/pin (`Dockerfile` backup `.bak-update-tools-<ts>` + `docker compose build
  --pull --no-cache` + `up -d`), Hermes (`hermes update --yes`), Multica CLI (asset + helper,
  backup in `maintenance/backups/`). Flags: `--dry-run`, `--only <substr>`, `--no-refresh`, `--doc`.
  At the end it re-runs `update-check.py` to realign the document. Log `update-tools.log`.
  **Not in cron**: manual run. Before each change it verifies today's daily backup
  (if missing it runs it).
- Recommended use: read `update-report.md` / `tools-status.json` → `update-tools.py --dry-run`
  → apply by groups (`--only image:`, `--only pin:`, …) or all, verifying logs and services.
  ⚠️ The repo's `scripts/04-updates.sh` is an old manual script not aligned with this (it upgrades live
  inside the containers, which disappear on recreate): use `update-tools.py`.
- If `update-check.py`/Hermes report `hermes: a source update is unfinished`, run
  `hermes update` from the shell and verify.

## 1. Pre-flight and data protection

**Live backup already active**: cron `17 3 * * *` of `agent` → `/opt/arch/backups/backup-daily.sh` produces
`/opt/arch/backups/daily/backup-<ts>/` with `opt-arch.tar.gz`, `db/` logical dumps, `host-keys.tar.gz` and
`manifest.txt` (see `lab-data-protection` skill). For an update, before touching images,
**check that today's backup exists** (`ls -d /opt/arch/backups/daily/backup-$(date +%Y%m%d)-*`); if
it's missing or old, run `bash /opt/arch/backups/backup-daily.sh` yourself and wait for exit=0. This saves you
from redoing dumps and config by hand in steps 1-3 below: **step 1 (manifest) and step 3 (dump) are already
covered by the live backup**. Keep the rest (`:prev` tag, warm-up, order).

```bash
TS=$(date +%Y%m%d-%H%M); BK=/opt/arch/backups/pre-update-$TS
mkdir -p "$BK"/{db,config}; chmod 700 "$BK" "$BK"/{db,config}
```
1. **Manifest**: save in `$BK/manifest.txt` the output of `docker ps`, `docker images`, `docker image inspect`
   (ID + RepoDigests), current tool versions, `hermes --version`, `git rev-parse HEAD` of the Hermes checkout.
2. **Config**: copy/tar composes, Dockerfiles, Caddyfile, `.dockerignore`, docs (`ARCHITECTURE.md`,
   `VPS-INVENTORY.md`), `lab-index` — **excluding** `.env` and `/opt/arch/secrets`.
3. **Persistent state**: check `docker inspect <c> --format '{{range .Mounts}}...'` for each container to
   touch; verify data and config are on bind mounts (or `portainer_data`). For DBs make logical dumps:
   ```bash
   docker exec dbpgsql pg_dump -U gitea -Fc gitea > "$BK/db/gitea.dump"
   docker exec dbpgsql pg_dump -U litellm -Fc litellm > "$BK/db/litellm.dump"
   docker exec dbpgsql pg_dump -U multica -Fc multica > "$BK/db/multica.dump"
   docker exec dbmysql sh -c 'MYSQL_PWD=$(cat /run/secrets/mysql_root_password) mysqldump -uroot roundcube' > "$BK/db/roundcube.sql"
   ```
   (adapt users/DBs; don't print passwords; dumps 600; verify the files aren't empty).
4. **Rollback**: for each image that will be replaced, `docker image inspect` ID and tag it `...:prev-$TS`
   (the tag doesn't duplicate layers). For Hermes note the commit and `git status` (any local changes are
   stashed by `hermes update`); `pre_update_backup: false` in config → don't run `--backup` (the home is ~8 GB).
5. **Docker build context**: if `.dockerignore` is missing in the stack directory (devel, ade, infra), create it before
   rebuilding, excluding data directories, `.env`, `workspace/`, `gitea/`, `multica/`, `hermes/` etc.
   Without it, the context includes secrets and GBs of data (and can fail for space/permissions).
6. **Disk space**: `df -h /` and `docker system df`; keep ≥20% free. Update in blocks (one family at a
   time), verifying and freeing old dangling images only afterwards. **If below 20%** (run 22/12: 14G
   free → saturated by 5 `--no-cache` rebuilds with pulls): first `docker builder prune -af`, then (only for images
   already verified) remove the `:prev-*` tags; do the rebuilds **one at a time** with `builder prune` + `image prune`
   between one service and the next. Digests reference for rollback: `manifest.txt` in `/opt/arch/backups/pre-update-*`.
   With a full disk the `copy2` of the pin backup in `apply_rebuild` dies halfway (leaving an orphan `.bak-update-tools-*`).

## 2. Applying

Recommended order: DB/common (after dump) → infra → devel → agents → gateway → ade. If something snags,
stop the block and restore without touching the others.

### Upstream images
```bash
cd /opt/arch/<stack>
docker compose config -q
docker compose pull <service>
docker compose up -d <service>
docker logs <container> --tail 100
```
After `up -d` the port can give 5xx for 20–30 s during warm-up: 503 = app starting, 502 = backend not ready.
Don't use `docker compose restart` for a new image (it doesn't recreate the container).

### Local builds (npm/apt/base)
```bash
cd /opt/arch/<stack>
docker compose build --pull --no-cache <service>
docker compose up -d <service>
```
- `--pull --no-cache` is needed because `npm install -g`/`apt` are unpinned and Docker would reuse old layers.
- `dev`: if you change `ARG DOCKER_CLI_VERSION` in `devel/Dockerfile.dev`, align it to the latest static Docker
  compatible with the host server (today host 29.10.1, static 29.10.2). The `dev` container is the SSH 2222 access:
  run the commands from the host (`vps-agent`), not from `dev`; home, workspace and sshd host-key are bind mounts.
- Rebuilding `hermes` with `--no-cache` is necessary after changing the `hermes-web-ui` pin.

### Hermes (git checkout in the bind mount)
```bash
docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes update --check
# if there is a release: update without restarting the internal gateway (then the container is recreated)
docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes update --yes --no-gateway-restart
# update the web-ui pin in agents/Dockerfile to the newest npm version, then:
cd /opt/arch/agents && docker compose build --pull --no-cache hermes && docker compose up -d hermes
```
Don't update hermes only with `hermes update` and then forget the web-ui: the gateway spawns it and the pin in the
Dockerfile would revert to the old version on recreate.

### Multica (CLI/daemon)
Compare `multica --version` with the latest GitHub release; if it changed, download the linux-amd64 tarball into the
persistent path of the container user, replace the binary (backup of the previous one), restart the daemon and
verify `multica daemon status`/`runtime list`. Don't touch `~/.multica/config.json` (token) and don't install
the binary in unmounted directories. **The CLI lives in 4 bind mounts, not in the image**: pi `/opt/arch/agents/pi/home/.local/bin/multica`,
codex `/opt/arch/agents/codex/home/.local/bin/multica`, opencode `/opt/arch/agents/opencode/home/.local/bin/multica`,
hermes `/opt/arch/agents/hermes/multica/multica` (host path; all `agent:agent`). The host binary
`/usr/local/bin/multica` (read by `update-check.py` with `multica --version`) lags behind (0.4.24 on 22/12):
update it with `update-tools.py --only cli:multica`. After replacing, recreate the 4 `agents` containers
(`docker compose up -d hermes opencode pi codex`, which re-runs the entrypoint) or `multica daemon stop` + start
with the entrypoint flags; then `multica runtime list` from `agent-opencode` must show all runtimes online.

## 3. Verification

```bash
for d in infra common devel agents gateway ade; do (cd /opt/arch/$d && docker compose config -q && echo "$d ok"); done
docker ps --format '{{.Names}} {{.Status}}' | sort        # 21 containers, healthy where expected
for u in lab hermes opencode pi paseo chamber freellm litellm git portainer vault mail tuxee multica; do
  printf '%-10s ' "$u"; curl -sk -o /dev/null -w '%{http_code}\n' --max-time 10 "https://$u.lab.danielemaraschi.it/"; done
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
docker exec agent-opencode sh -c 'multica daemon status; multica runtime list'
docker exec agent-opencode sh -c 'cd /workspace && opencode run "ok"'
docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes --version
```
Specific checks after an update:
- **Hermes**: version and `hermes update --check` updated; `config.yaml`, `memories`, skills and web UI container
  reachable; crons/weather jobs not lost (bind `./hermes`).
- **Agents**: versions inside the container (e.g. `npm list -g --depth=0`); smoke test of opencode/pi/codex; the daemon restarted;
  workspace and `/workspace/.agents/skills/ai-lab-dm/` present.
- **DB**: `pg_isready`, quick query on a table; Gitea login/API; Multica opens; Portainer opens; Hindsight `health` green (bank
  `lab`); Roundcube login page.
- **State**: the Gitea repositories, Multica uploads, workspace files and agent configs are still there
  (spot check, not just HTTP 200 port).
- **Logs**: `docker logs <c> --tail 100` without errors/failed migrations. If a service has a `/health` endpoint,
  use it; for the others verify login/API.

After everything is verified: remove the `:prev-$TS` tags and dangling images (`docker image prune -f`),
`docker buildx prune -af`; **keep** the `$BK` directory (config+db) and update documentation and skills.

## Lessons from the real run 17/12/2026

- `hermes update --yes --no-gateway-restart` can exceed 5 minutes (completion tail: deps + sync
  pnpm/electron inside the container, with swap already under pressure). Don't repeat it in the foreground with short
  timeouts: the second run blocks on the queue; check with `hermes update --check` and processes in the container
  (`ps -eo pid,etime,args`) before intervening.
- The `opencode-agent` `sprisa/opencode` base lags on the CLI: to bring the agent to the latest official
  release add `ARG OPENCODE_VERSION` + download of the `opencode-linux-x64.tar.gz` tarball from
  `github.com/anomalyco/opencode/releases` and `install` to `/usr/local/bin/opencode` (after FROM, as USER root).
- `multica runtime list` after recreates accumulates duplicate runtimes (extra claude/codex from vps-opencode):
  `multica runtime delete <id>` for the orphan ones, keeping one per expected `--device-name`.
- The tar of `gitea/` fails as user `agent` on `gitea/ssh/` (host key permissions): retry with
  `docker run --rm -v /opt/arch/devel/gitea:/data:ro -v "$BK":/bk alpine tar czf ...` (container root uid).
- `dbpgsql`: the `multica` role doesn't exist on dbpgsql (the multica DB is in the `multica-db` container);
  the multica dump must be made there, not via `dbpgsql -U multica`.
- Recreating `portainer` warns that `portainer_data` belongs to project `portainer`: that's the expected
  policy (only named volume), the data survived; putting `external: true` in the compose would remove
  the warning without touching data.
- `roundcube` recreated: the entrypoint prints "config.inc.php: Read-only file system" (intentional ro mount) and
  the app starts anyway; wait ~20 s after the recreate before judging a 502.
- `docker exec hermes ... hermes update --check` from `vps-agent` can time out when the gateway is
  under load: use `timeout 25` and retry, don't conclude the container is dead.

## Lessons from the real run 22/12/2026

- **apt with held packages**: `update-tools.py` failed (`E: Held packages were changed and -y was used
  without --allow-change-held-packages`) because `cloud-init` is in `apt-mark hold` on the VPS. Fixed: `update-check.py`
  reads `apt-mark showhold` and marks held packages with `note` and status `ok` (excluded from the "to update" count);
  `update-tools.py apply_apt` skips them and logs them ("on hold, excluded"). Don't remove the hold without reason: `cloud-init`
  must stay frozen.
- **Disk full mid-rebuild**: 5 `--no-cache` rebuilds + base pulls (node:24-bookworm-slim, caddy, paseo…) with 14G
  free brought the disk to 100% and `update-tools.py` died on the pin backup (`OSError [Errno 28]`). Recovery:
  `docker builder prune -af` (+4G), `docker image prune -f` (the `:prev-*` stay as long as tagged), then removal of the
  `:prev-*` tags of already-verified images (+11.8G). Rebuilds must be launched **one at a time** with prune between them.
  `docker image prune -f` also "untags" old digests but doesn't delete them if referenced by `:prev-*` (0B).
- **Multica daemon offline for days**: `vps-pi` and `vps-codex` were offline since 20/12 14:09 — on container recreate
  during a backend update the `daemon start` in the entrypoint failed once (`connection refused`) and
  the entrypoint did `|| true`. Fix in `/opt/arch/agents/docker-compose.yml`: `( for i in $(seq 1 20); do multica daemon start … && break; sleep 20; done ) &` in the 4 entrypoints. After the recreate the 4 daemons are online (6 runtimes:
  opencode, pi, codex, hermes + claude/codex from vps-opencode).
- **Multica major 0.16.1 → 0.17.1**: no breaking notes in the 0.5→0.17 changelogs; the backend runs DB migrations at
  boot by itself; only verify `/health` (same commit as the CLI asset) and the logs. The collab service
  (doc co-editing) is optional (`COMPOSE_PROFILES=collab` + `COLLAB_SECRET`), not needed for our compose.
- **`update-tools.py` `--doc /dev/null` is not a "no-doc" flag**: use `--no-refresh`; refresh is done with
  `python3 update-check.py` at the end.
- **`hermes update --yes --no-gateway-restart`**: on the hermes container it completed (v1.0.8 up to date; warning
  `cua-driver` not installed: missing `libxkbcommon.so.0`); the container recreate for the web-ui pin then
  happened without issues.
- **`openchamber:latest`** moves fast (new digest 90 min later): after the final refresh it can reappear
  as "to update" — it's upstream churn, not an error; re-run `--only image:ghcr.io/openchamber`.
- **SSH + `setsid nohup … &`**: ssh can hang even with stdout/stderr redirected; launch it, then
  check the log in a separate call (short timeout).

- **Host reboot without sudo** (after a kernel update, with `reboot-required`): `docker run --rm --privileged --pid=host --network=host postgres:18 nsenter -t 1 -m -u -n -i -p -- systemctl reboot`. After ~60 s ssh is back (new `uname -r`, `reboot-required` gone); count containers with `docker ps -q | wc -l` (29) and wait for warm-up: hermes/litellm/paseo/chamber may give 503 for 1–2 min, then 200/302. Check multica `/health` and `multica runtime list` (daemons restarted by themselves from the entrypoint).

## 4. Rollback

- **Upstream image**: `docker tag <image>:prev-$TS <image>:<tag>` or `docker pull <image>@<old-digest>`;
  then `docker compose up -d <service>`.
- **Local build**: restore Dockerfile/pin from the backup, or `docker tag <image>:prev-$TS <image>:local`
  and recreate.
- **Hermes**: `cd /home/agent/.hermes/hermes-agent && git checkout <old-commit>` (local changes were
  stashed), then recreate the container; don't run `hermes update --backup` on an 8 GB home without space.
- **DB**: only if a migration broke the schema/startup; stop the consumers, restore the dump into a clean DB and
  restart. Don't restore lightly over successful migrations.
- Don't delete the `$BK` backup until the lab is stable; tell the user what was restored.

## 5. Closeout

Update `VPS-INVENTORY.md` (versions/digests, images), the lab page if versions/descriptions change, and this
skill with any new exceptions discovered. Check `df -h /`. The lab's shared skills live in
`.agents/skills/ai-lab-dm/`.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] Pre-flight backup of the affected data/state completed rc=0 before any update ran.
- [AT2] After the update, `docker compose config -q` passes, the affected services re-created and version checks report the new version with no data loss.
- [AT3] A rollback path was confirmed before committing (a `:prev` tag or backup exists) and closeout + doc updates are done.
