# VPS backups (tiers 1 and 2)

Versioned copy of the production scripts in `/opt/arch/backups/` (VPS `srv1619230`).
No secrets in the files: they contain only paths and references to files in `/opt/arch/secrets` (600).

| Script | Cron (user `agent`) | What it does |
|---|---|---|
| `backup-daily.sh` | `17 3 * * *` | Local backup in `/opt/arch/backups/daily/backup-<ts>/` (700): `opt-arch.tar.gz` (all of `/opt/arch` minus regenerable files), `db/` logical dumps (gitea, litellm, multica from `dbpgsql`/`multica-db`, hindsight from `memory-db`, roundcube mysqldump), `host-keys.tar.gz` (sshd/gitea keys + Caddy ACME state, root-owned → via `alpine` container), `manifest.txt`. Retention `RETENTION_DAYS=3`. Log `/opt/arch/backups/backup.log`. |
| `backup-offsite.sh` | `20 4 * * *` | Encrypted restic to pCloud via rclone (`rclone:pcloud:lab-backups/vps-srv1619230`), key `/opt/arch/secrets/restic_password` (600). Target: `/opt/arch` + dumps/host-keys from the latest local backup. Retention 7 daily / 5 weekly / 6 monthly + `restic check`. Log `/opt/arch/backups/offsite.log`. |

## Important exclusions

- `monitoring/data/alloy` (Alloy runtime state, root-owned) and `memory/pgdata` (raw DB, there is
  `db/hindsight.dump`) are excluded in both scripts: they were the cause of `rc=2` in the local tar
  and of restic warnings. Without the exclude the log showed `OK ... rc=2` even with an intact tar.
- Other regenerable exclusions: `backups`, hermes cache/tools/installs/hermes-agent, `hermes-web-ui`,
  test ADEs (`ade/t3`, `ade/paseo`, `ade/openhands`), `*/.cache`, `*/node_modules`,
  `multica_workspaces`, `common/mysql`, `common/dbpgsql`, `devel/multica/pgdata`,
  `infra/caddy/{data,config}`, `devel/gitea/ssh`, `devel/sshd-keys`, `*.sock`.
- In restic, excludes must use **absolute paths** (`/opt/arch/...`): relative patterns do not match.

## Checks

```bash
tail -3 /opt/arch/backups/backup.log                     # must end with rc=0
ls -1dt /opt/arch/backups/daily/backup-* | head -3
tar -tzf /opt/arch/backups/daily/backup-<ts>/opt-arch.tar.gz >/dev/null && echo intact
tail -5 /opt/arch/backups/offsite.log                    # offsite rc=0 check=0
```

- Tar `rc=1` ("file changed as we read it" from active containers) is normalized to 0 by the script;
  `rc=2` is a serious error (permissions/missing files) → check the backup's `manifest.txt`.
- Full restore: extract `opt-arch.tar.gz` into `/tmp/rst` and restore the DBs with `pg_restore`/
  `mysql`; always test on a temporary DB, never over the live ones.
- The restic key and the rclone remote (`~/.config/rclone/rclone.conf`, 600) live **outside the repo**
  and the key must also be kept off the VPS (password manager).

Deploying to a new VPS: copy the two scripts to `/opt/arch/backups/`, `chmod 750`, create
`/opt/arch/secrets/restic_password` and the `pcloud` rclone remote, add the two crontab lines.
