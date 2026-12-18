---
name: lab-data-protection
description: Use when managing backups, snapshots, and data protection for the AI dev lab. Handles full backups, configuration backups, and recovery operations.
tags:
  - backup
  - data-protection
  - disaster-recovery
  - archive
categories:
  - ops
---

# lab-data-protection - Backup and Data Protection

## Triggers

- `backup` command
- Before major changes
- Scheduled backups (cron)

## Usage

```bash
source .env && ./scripts/05-backup.sh --full

# Or specific types
source .env && ./scripts/05-backup.sh --configs
source .env && ./scripts/05-backup.sh --data
source .env && ./scripts/05-backup.sh --knowledge
```

## Backup Types

| Type | Contents | Retention |
|------|----------|-----------|
| `--full` | All configs, data, knowledge | 30 days |
| `--configs` | Scripts, env, Caddyfile, configs | 30 days |
| `--data` | SQL dumps, container data | 30 days |
| `--knowledge` | Skills, AI knowledge | 30 days |

## Backup Locations

```
/opt/arch/backups/
├── full/           # Complete archives
├── configs/        # Configuration files
├── data/           # Database dumps
└── knowledge/      # Skill files
```

## Restore Commands

```bash
# Restore full backup
tar -xzf /opt/arch/backups/full/latest.tar.gz -C /

# Restore PostgreSQL database
docker exec -i postgres pg_restore -U gitea gitea < backup.sql

# Restore from tar.gz
tar -xzf backups/data/data_20240101_120000.tar.gz -C /opt/arch/
```

## Cron Jobs

Add to crontab for automated backups:

```bash
# Daily full backup at 2AM
0 2 * * * cd /opt/arch/devel/workspace/myrepos/ai-devel-lab && source .env && ./scripts/05-backup.sh --full

# Weekly config backup on Sunday
0 3 * * 0 cd /opt/arch/devel/workspace/myrepos/ai-devel-lab && source .env && ./scripts/05-backup.sh --configs

# Monthly knowledge backup
0 4 1 * * cd /opt/arch/devel/workspace/myrepos/ai-devel-lab && source .env && ./scripts/05-backup.sh --knowledge
```

## Encryption

Secrets are stored in:
- `/opt/arch/secrets/` (600 permissions)
- Environment variables (600 permissions)

Never commit secrets to version control.

## Verification

```bash
# List backups
ls -la /opt/arch/backups/full/

# Verify archive integrity
tar -tzf /opt/arch/backups/full/latest.tar.gz | head

# Check disk space
df -h /opt/arch
```

## Related Skills

- `lab-knowledge-shared` - Knowledge synchronization
- `lab-troubleshooting` - Recovery procedures