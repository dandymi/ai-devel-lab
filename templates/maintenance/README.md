# Periodic VPS maintenance

`cleanup-monthly.sh` is the targeted monthly cleanup installed on the VPS at
`/opt/arch/maintenance/cleanup-monthly.sh` (log `/opt/arch/maintenance/cleanup.log`),
run from user `agent`'s crontab:

```cron
0 5 1 * * /bin/bash /opt/arch/maintenance/cleanup-monthly.sh >> /opt/arch/maintenance/cleanup-cron.log 2>&1
```

What it does:
- `docker image prune -f` (dangling only) and `docker builder prune -f --filter until=168h`
  — does not remove images in use (e.g. `node:20-bookworm` used by act-runner);
- clears the agent caches: `agents/hermes/cache/{pnpm,uv}`, `agents/opencode/home/.cache/mise`,
  `agents/pi/home/.npm`;
- VS Code Remote: keeps the 2 newest versions in `~/.vscode-server/cli/servers` and updates `lru.json`;
- via helper container (`postgres:18`, no sudo): `/root/.cache` (uv, pip, node-gyp, electron,
  ms-playwright, camoufox), `/root/.npm`, apt cache + lists, archived journals
  (`system@*.journal`);
- `sync` and logs of `df -h /` before/after.

Does not touch: containers/volumes, stacks, projects in `/home/agent/projects`, backups, databases, secrets.
Installing on a new VPS: copy the script into `/opt/arch/maintenance/`, `chmod 750`,
add the crontab line above with `crontab -e`.

## Other host interventions (20/12/2026)

- `lightdm.service` disabled and masked (`systemctl disable --now lightdm` + `mask`, removed
  the `/etc/systemd/system/display-manager.service` alias): the VPS is headless, the display manager
  failed at every boot (`systemctl --failed`), while `xrdp` stays active and does not depend on lightdm.
- Local/off-site backup: see `templates/backups/` (excluded `monitoring/data/alloy` and `memory/pgdata`,
  backup verified with `rc=0`).

## Tool report and updates (`update-check` + `update-tools`)

Two separate scripts, both in `/opt/arch/maintenance/` (versioned copy in this repo):

**`update-check.py`** — inventory, **report only** (cron `agent`: `30 5 * * 1`):
compares each tool against its source and writes
- `/opt/arch/maintenance/tools-status.json` (machine document, schema 1): `tools` array with
  `id`, `kind`, `name`, `current`, `available`, `status` (`"ok"` | `"needs update"`), `target`,
  `update` (parameters for `update-tools`) and `note`; plus `summary`, `errors`, `notes`;
- `/opt/arch/maintenance/update-report.md` (same list as a table; archive in `reports/`, last 12).

Covers: upgradable apt packages (one per package), Docker images of running containers
(local vs remote digest: Docker Hub via `hub.docker.com` API, GHCR/GCR via `docker buildx imagetools
inspect`), locally present `FROM` bases, npm packages in the local build containers (`agent-pi`,
`agent-codex`, `ade-paseo`, `dev`), `hermes-web-ui` pin in the Dockerfile, `opencode` (pin + GitHub
Releases), Hermes (`hermes update --check`), Multica CLI (GitHub release, asset `multica-cli-*-linux-amd64.tar.gz`).
`FROM` bases not present locally are only listed in the notes. Runtime ~13 s; no secrets
in the report (GitHub token read from `/opt/arch/secrets/github_token` only for the APIs).

**`update-tools.py`** — updates tools with `status == "needs update"` by reading `tools-status.json`:
```
/opt/arch/maintenance/update-tools.py --dry-run          # plan without changes
/opt/arch/maintenance/update-tools.py                    # apply all "needs update"
/opt/arch/maintenance/update-tools.py --only <substr>    # only id/name containing substr
```
Procedures by type:
- `apt_package`: `apt-get update && apt-get -y --only-upgrade install <pkg...>` via privileged helper
  container with chroot on the host;
- `docker_image`: `docker compose pull` + `up -d` in the container's compose directory (for a DB
  `db_backup: true` requires today's backup); `docker_image_base`: `docker pull`;
- `npm_package` / `dockerfile_pin` / `github_release_pin`: updates the pin in the Dockerfile (backup
  `.bak-update-tools-<ts>`) and runs `docker compose build --pull --no-cache <svc>` + `up -d <svc>`,
  with version verification (npm ls / verify command);
- `hermes`: `docker exec hermes hermes update --yes`;
- `github_release_cli` (Multica): downloads the asset, backs up the binary to
  `/opt/arch/maintenance/backups/`, installs it in `/usr/local/bin` via helper and checks `--version`.
Before any change it checks that today's daily backup exists; if missing it runs
`/opt/arch/backups/backup-daily.sh` and aborts if that fails. At the end (unless `--no-refresh`)
it reruns `update-check.py` to refresh `tools-status.json`. Log in `update-tools.log`.
**Not configured in cron**: run it by hand. For operational details see the skill
`ai-lab-dm/lab-tool-updates`.
