#!/usr/bin/env bash
# backup-daily.sh — local tier of the AI DM lab backups (VPS srv1619230).
# Production: /opt/arch/backups/daily/backup-YYYYMMDD-HHMM/ with tar.gz of critical
# data + logical DB dumps + manifest. Rotation: configurable retention days.
# Run by cron as user agent (no sudo). Secrets INSIDE the tar
# (./secrets and .env): the backup directory stays 700 and outside every repo.
# References: ai-lab-dm/lab-data-protection · INVENTARIO-VPS.md §Backup
set -uo pipefail

RETENTION_DAYS=${RETENTION_DAYS:-3}
SRC=/opt/arch
DEST=$SRC/backups/daily
TS=$(date +%Y%m%d-%H%M)
RUN=$DEST/backup-$TS
LOG=$SRC/backups/backup.log

mkdir -p "$RUN" && chmod 700 "$RUN" "$DEST" "$SRC/backups"

# manifest: containers, images, versions, hermes commit
{
  echo "# backup manifest $TS"; date -Is
  docker ps --format '{{.Names}}\t{{.Image}}\t{{.Status}}'
  echo "-- versions"
  docker exec gitea sh -c 'gitea --version 2>/dev/null | head -1'
  docker inspect litellm --format 'litellm {{.Config.Image}}' 2>/dev/null
  docker exec hermes sh -c 'cd /home/agent/.hermes/hermes-agent && echo "hermes $(git rev-parse HEAD)"' 2>/dev/null
} > "$RUN/manifest.txt" 2>&1

# logical DB dumps (consistent, via containers' internal socket)
mkdir -p "$RUN/db"
docker exec dbpgsql pg_dump -U gitea -Fc gitea > "$RUN/db/gitea.dump" 2>>"$RUN/manifest.txt" || echo "ERR gitea dump" >> "$RUN/manifest.txt"
docker exec dbpgsql pg_dump -U litellm -Fc litellm > "$RUN/db/litellm.dump" 2>>"$RUN/manifest.txt" || echo "ERR litellm dump" >> "$RUN/manifest.txt"
docker exec multica-db pg_dump -U multica -Fc multica > "$RUN/db/multica.dump" 2>>"$RUN/manifest.txt" || echo "ERR multica dump" >> "$RUN/manifest.txt"
docker exec memory-db pg_dump -U hindsight -Fc hindsight > "$RUN/db/hindsight.dump" 2>>"$RUN/manifest.txt" || echo "ERR hindsight dump" >> "$RUN/manifest.txt"
docker exec dbmysql sh -c 'MYSQL_PWD=$(cat /run/secrets/mysql_root_password) mysqldump -uroot --single-transaction --routines --triggers roundcube' > "$RUN/db/roundcube.sql" 2>>"$RUN/manifest.txt" || echo "ERR roundcube dump" >> "$RUN/manifest.txt"

# archive of critical data: all of /opt/arch except regenerable stuff and backups themselves.
# Exclude: reproducible build cache/hermes runtime, heavy data of test ADEs.
tar czf "$RUN/opt-arch.tar.gz" -C "$SRC" \
  --exclude='backups' \
  --exclude='agents/hermes/cache' \
  --exclude='agents/hermes/tools' \
  --exclude='agents/hermes/installs' \
  --exclude='agents/hermes/hermes-agent' \
  --exclude='agents/hermes-web-ui' \
  --exclude='ade/t3' \
  --exclude='ade/paseo' \
  --exclude='ade/openhands' \
  --exclude='*/.cache' \
  --exclude='*/node_modules' \
  --exclude='*/multica_workspaces' \
  --exclude='common/mysql' --exclude='common/dbpgsql' \
  --exclude='infra/caddy/data' --exclude='infra/caddy/config' \
  --exclude='devel/multica/pgdata' \
  --exclude='devel/gitea/ssh' --exclude='devel/sshd-keys' \
  --exclude='monitoring/data/alloy' \
  --exclude='memory/pgdata' \
  --exclude='*.sock' \
  --warning=no-file-changed \
  . 2>>"$RUN/manifest.txt"
rc=$?
[ $rc -eq 1 ] && rc=0   # "file changed as we read it" from active containers: acceptable
chmod -R go-rwx "$RUN" 2>/dev/null
chmod 600 "$RUN"/*.tar.gz "$RUN"/db/* 2>/dev/null

# root-owned host keys via container (the sshd/gitea host keys are NOT
# recoverable from a logical dump: without them, SSH fingerprints change)
docker run --rm -v "$SRC/devel/sshd-keys:/k1:ro" -v "$SRC/devel/gitea/ssh:/k2:ro" \
  -v "$SRC/infra/caddy/data:/c1:ro" -v "$SRC/infra/caddy/config:/c2:ro" \
  -v "$RUN:/bk" alpine:latest sh -c "tar czf /bk/host-keys.tar.gz -C / k1 k2 c1 c2 && chown 1000:1000 /bk/host-keys.tar.gz && chmod 600 /bk/host-keys.tar.gz" 2>>"$RUN/manifest.txt"

# rotation
find "$DEST" -maxdepth 1 -name 'backup-*' -type d -mtime +"$RETENTION_DAYS" -print -exec rm -rf {} + 2>/dev/null

# summary in the log
SIZE=$(du -sh "$RUN" | cut -f1)
echo "$(date -Is) OK $RUN size=$SIZE rc=$rc" >> "$LOG"
sync
exit $rc
