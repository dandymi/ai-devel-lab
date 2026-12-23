---
name: lab-data-protection
description: "Lab backup and restore: critical data, tiered strategy, pcloud, Terramaster NAS, restore tests."
---

# Data protection: backup and restore

## Current state (as of 17/12/2026)

- **Tier 1 LOCAL ACTIVE**: cron `17 3 * * *` of user `agent` runs
  `/opt/arch/backups/backup-daily.sh` → `/opt/arch/backups/daily/backup-<ts>/` (700/600):
  `opt-arch.tar.gz` (all of `/opt/arch` minus regenerables: cache, tools/installs/hermes-agent checkout,
  node_modules, DB raw data-dir, ADE test data), `db/` logical dumps (gitea, litellm from dbpgsql;
  multica from multica-db; roundcube mysqldump --single-transaction), `host-keys.tar.gz` (sshd/gitea host keys
  + Caddy ACME/cert state, root-owned → via `docker run alpine`), `manifest.txt`.
  Retention `RETENTION_DAYS` (default 3, ~1.7 GB/run); log `backups/backup.log` and `cron.log`.
  (20/12/2026: added excludes `monitoring/data/alloy` and `memory/pgdata`, root-owned directories that
  made the tar end with `rc=2`; versioned copy in repo `templates/backups/`; manual check `rc=0`.)
  Restore test run on 17/12: tar extraction + pg_restore gitea into temp DB (count ok) + valid mysqldump.
- **Tier 2 OFF-SITE ACTIVE on pCloud (restic via rclone)**: `backup-offsite.sh` cron `20 4 * * *` —
  repo `rclone:pcloud:lab-backups/vps-srv1619230` encrypted (key `/opt/arch/secrets/restic_password`),
  retention 7d/5w/6m + `restic check` each run, log `backups/offsite.log`. Static binaries in
  `~/.local/bin` (rclone 1.76, restic 0.20); pCloud OAuth remote in `~/.config/rclone/rclone.conf` (600).
  Offsite also excludes `/opt/arch/monitoring/data/alloy` and `/opt/arch/memory/pgdata`.
  Pitfall: restic excludes need ABSOLUTE paths (/opt/arch/...), relative patterns don't match;
  rc=3 = unreadable files (root-owned → exclude them, already in host-keys.tar.gz via container).
  Restore: `restic -r <repo> restore latest --target /tmp/rst`. **The restic key must also exist
  outside the VPS** (copy it to the personal password manager).
- **Tier 3 not implemented**: Terramaster NAS on the LAN (the VPS can't reach it without a Tailscale tunnel).
- The user has a **pcloud** account and a local **Terramaster F4-425** NAS (4×8 TB), not yet integrated.
- Before implementing: reasoned proposal (options with pros/cons, shortlist) and user authorization;
  no reformatting/deletions without ok. After implementation update `ARCHITECTURE.md`,
  `VPS-INVENTORY.md`, lab page and this skill.

## Critical data

- `/opt/arch/ARCHITECTURE.md`, `VPS-INVENTORY.md`, `infra/Caddyfile`, `lab-index/`, composes and Dockerfiles.
- Secrets: `/opt/arch/secrets/` (600) and all per-stack `.env` files (caddy, common, devel, agents, gateway, ade).
- Consistent logical DB dumps: `dbpgsql` → databases `gitea`, `litellm`, `multica`; `memory-db` → database `hindsight`
  (banks `lab`+`handoffs`); `dbmysql` → schema `roundcube`.
- `/opt/arch/devel/gitea`, `/opt/arch/devel/workspace` (git repos, subspaces), `/opt/arch/devel/multica` (pgdata, uploads).
- `/opt/arch/agents/{hermes,hermes-web-ui,opencode,pi,codex,freellmapi,hermes-multica}`.
- `/opt/arch/infra/{caddy/data,caddy/config,roundcube,lab-index}`, `/opt/arch/memory/{pgdata,handoff/data}`
  (Hindsight bank and handoff checkpoints) and `/opt/arch/ade/*`.
- Host config: `/etc/systemd/system/zswap-tune.service`, `/etc/sysctl.d/99-swap.conf`, `/etc/fstab`, `/opt/arch/ufw/`.

## Options and recommended choice

| Solution | Pros | Cons |
|---|---|---|
| VM/volume snapshot | fast restore; no fs changes | space; depends on the provider |
| rsync + cron to NAS/VPS | incremental, simple, low bandwidth | manual restore; not recommended on hot DBs |
| DB dump + object storage (S3/B2/MinIO) | transactional consistency; durable | dump/rotate scripts; manual import |
| Restic/Borg to SSH/S3/B2/pcloud | dedup, encryption, retention | config and keys to safeguard |
| rsync over SSH to a secondary VPS | geographic redundancy | second-node cost, initial bandwidth |
| Local NAS + pcloud off-site replica | full 3-2-1 | requires configured NAS + tunnel/VPN |

Recommended plan:
1. **Tier 1**: VPS snapshot from the provider (or LVM/ZFS) for fast restore.
2. **Tier 2**: encrypted incremental backup (restic/borg or rclone crypt) of critical `/opt/arch` + DB dumps
   with retention (daily/weekly/monthly), `systemd timer`, logs and alerts.
3. **Tier 3**: weekly/monthly encrypted off-site copy to pcloud.
4. DB dump before every backup; monthly restore test in a temporary environment.
5. Monitor size/outcome of the last backup; don't trust it until the restore test passes.

## pcloud

- Suitable as a **secondary off-site**, not as the first tier.
- WebDAV: `https://webdav.pcloud.com`; rclone natively supports the `pcloud` remote (resumable upload,
  optional rclone encryption; no native dedup/incremental on the pcloud side).
- Cons: WebDAV latency, a full copy takes real space, limited upload bandwidth on base plans, poorly suited to
  large/continuous streams or single-file restores.
- Workflow: local staging (e.g. `/srv/backup`), `rclone sync <staging> pcloud:backup-vps
  --backup-dir=pcloud:backup-vps-old/$(date +%Y%m%d-%H%M%S)`, retention, nightly timer, outcome notification, restore test.
- Indicative extra costs: ~€5/month 500 GB, ~€9.5/month 2 TB (Europe); included in already-purchased space = zero.

## Terramaster F4-425 NAS

- 4×8 TB: RAID5 ~24 TB usable (1 parity), RAID6 ~16 TB (2 parity), RAID10 ~16 TB. For this lab RAID5/6 is enough.
- LAN IP found: `192.168.1.101`; TOS interface with "Checking file system..." on first access (can take hours).
  On check: 3 of 4 disks `normal`, 4th with no status → check cable/bay/disk (try swapping slots), TOS
  firmware and volume state. **Do not reformat/wipe before the check and diagnosis complete.**
- It's on the user's LAN; the remote VPS **cannot reach it** (`192.168.1.101` not routable from the Internet).
  To use it from the VPS you need a tunnel (e.g. Tailscale subnet router on the LAN) or backups pushed from the desktop.
- Recommended use: local first tier via rsync when reachable; encrypted off-site replica on pcloud.

## Local tier pitfalls (learned while activating it)

- `sed`/recreated tars leave root-owned files inside `$RUN` (host-keys.tar.gz created by a root container):
  the final `chmod` must be done INSIDE the alpine container, not as agent.
- `tar` of the whole `/opt/arch` fails/misbehaves on: mysql/postgres data-dirs and pgdata (permissions + consistency —
  exclude, the dumps are there), `gitea/ssh` and `devel/sshd-keys` (600 root — in the tar via container),
  Caddy ACME state (`infra/caddy/{data,config}` — same), sockets (`*.sock` — exclude),
  files open by containers (`--warning=no-file-changed` + accept rc=1).
- Dump `multica` ONLY from `multica-db` (the role doesn't exist on dbpgsql).
- The restore is testable in place: `pg_restore` into a temporary DB (`CREATE DATABASE` as the role owner),
  then `dropdb`; never restore over live DBs to "try".
- Retention tied to space: `df -h /` before raising `RETENTION_DAYS` (threshold ≥20% free).

## Useful commands

```bash
docker exec dbpgsql pg_isready -U postgres
docker exec multica-db pg_isready -U multica -d multica
# dump (run from the host/dev with container access; output outside repos, 600):
docker exec dbpgsql pg_dump -U gitea -Fc gitea > /tmp/gitea.dump
docker exec dbpgsql pg_dump -U litellm -Fc litellm > /tmp/litellm.dump
docker exec multica-db pg_dump -U multica -Fc multica > /tmp/multica.dump
docker exec dbmysql sh -c 'MYSQL_PWD=$(cat /run/secrets/mysql_root_password) mysqldump -uroot --single-transaction roundcube' > /tmp/roundcube.sql
```
Don't include secrets in public dumps; before a restore recreate roles/schemas. Always verify a restore
in a temporary environment.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] A test backup (dump) completes rc=0 and a restore into a scratch target succeeds without errors.
- [AT2] Every item listed under 'Critical data' is present in the backup artifact and its integrity check passes.
- [AT3] No secret value is present in any public/committed dump (grep for token/KEY patterns returns nothing).
