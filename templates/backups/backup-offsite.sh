#!/usr/bin/env bash
# backup-offsite.sh — level 2 off-site tier of the AI DM lab on pCloud.
# restic (client-side encrypted repo) on top of rclone remote "pcloud:".
# Cron 20 4 * * * (after the local backup at 3:17). User agent, no sudo.
# Repo: pcloud:lab-backups/vps-srv1619230 · key: /opt/arch/secrets/restic_password (600)
# Retention: 7 daily, 5 weekly, 6 monthly (~space: 8 TB total, 1 TB free — wide margins).
# References: ai-lab-dm/lab-data-protection · INVENTARIO-VPS.md §Backup
set -uo pipefail
export PATH=/home/agent/.local/bin:$PATH
export RESTIC_REPOSITORY="rclone:pcloud:lab-backups/vps-srv1619230"
export RESTIC_PASSWORD_FILE=/opt/arch/secrets/restic_password
LOG=/opt/arch/backups/offsite.log
mkdir -p /opt/arch/backups && chmod 700 /opt/arch/backups

# target: /opt/arch (without regenerable files) + dumps from the latest local backup
TARGETS="/opt/arch"
LATEST=$(ls -d /opt/arch/backups/daily/backup-*/db 2>/dev/null | tail -1)
[ -n "$LATEST" ] && TARGETS="$TARGETS $LATEST $(dirname $LATEST)/host-keys.tar.gz"

restic backup $TARGETS \
  --exclude '/opt/arch/backups' \
  --exclude /opt/arch/common/mysql --exclude /opt/arch/common/dbpgsql --exclude /opt/arch/devel/multica/pgdata \
  --exclude /opt/arch/agents/hermes/cache --exclude /opt/arch/agents/hermes/tools --exclude /opt/arch/agents/hermes/installs \
  --exclude /opt/arch/agents/hermes/hermes-agent --exclude /opt/arch/agents/hermes-web-ui \
  --exclude /opt/arch/ade/t3 --exclude /opt/arch/ade/paseo --exclude /opt/arch/ade/openhands \
  --exclude '.cache' --exclude 'node_modules' --exclude 'multica_workspaces' \
  --exclude '*.sock' \
  --exclude /opt/arch/infra/caddy/data --exclude /opt/arch/infra/caddy/config \
  --exclude /opt/arch/devel/gitea/ssh --exclude '/opt/arch/devel/sshd-keys/ssh_host_*' \
  --exclude /opt/arch/monitoring/data/alloy \
  --exclude /opt/arch/memory/pgdata \
  >> "$LOG" 2>&1
rc=$?

restic forget --keep-daily 7 --keep-weekly 5 --keep-monthly 6 --prune >> "$LOG" 2>&1
restic check --no-lock >> "$LOG" 2>&1
chk=$?

# summary + remote space
{
  echo "$(date -Is) offsite rc=$rc check=$chk"
  restic snapshots 2>/dev/null | tail -3
  rclone size pcloud:lab-backups 2>/dev/null
  df -h / | tail -1
  echo "-----"
} >> "$LOG" 2>&1
exit $rc
