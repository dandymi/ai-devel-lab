# Backup del VPS (livelli 1 e 2)

Copia versionata degli script in produzione su `/opt/arch/backups/` (VPS `srv1619230`).
Nessun segreto nei file: contengono solo percorsi e riferimenti a file in `/opt/arch/secrets` (600).

| Script | Cron (utente `agent`) | Cosa fa |
|---|---|---|
| `backup-daily.sh` | `17 3 * * *` | Backup locale in `/opt/arch/backups/daily/backup-<ts>/` (700): `opt-arch.tar.gz` (tutto `/opt/arch` meno rigenerabili), `db/` dump logici (gitea, litellm, multica da `dbpgsql`/`multica-db`, hindsight da `memory-db`, roundcube mysqldump), `host-keys.tar.gz` (chiavi sshd/gitea + stato ACME Caddy, root-posseduti → via container `alpine`), `manifest.txt`. Retention `RETENTION_DAYS=3`. Log `/opt/arch/backups/backup.log`. |
| `backup-offsite.sh` | `20 4 * * *` | Restic cifrato verso pCloud via rclone (`rclone:pcloud:lab-backups/vps-srv1619230`), chiave `/opt/arch/secrets/restic_password` (600). Target: `/opt/arch` + dump/host-keys del backup locale più recente. Retention 7 giornalieri / 5 settimanali / 6 mensili + `restic check`. Log `/opt/arch/backups/offsite.log`. |

## Esclusioni importanti

- `monitoring/data/alloy` (stato runtime Alloy, root-posseduto) e `memory/pgdata` (raw DB, c'è
  `db/hindsight.dump`) sono esclusi in entrambi gli script: erano la causa di `rc=2` nel tar locale
  e di warning restic. Senza l'exclude il log segnava `OK ... rc=2` pur con tar integro.
- Altri esclusi rigenerabili: `backups`, cache/tools/installs/hermes-agent di hermes, `hermes-web-ui`,
  ADE in prova (`ade/t3`, `ade/paseo`, `ade/openhands`), `*/.cache`, `*/node_modules`,
  `multica_workspaces`, `common/mysql`, `common/dbpgsql`, `devel/multica/pgdata`,
  `infra/caddy/{data,config}`, `devel/gitea/ssh`, `devel/sshd-keys`, `*.sock`.
- In restic gli exclude vanno con **path assoluti** (`/opt/arch/...`): i pattern relativi non matchano.

## Verifiche

```bash
tail -3 /opt/arch/backups/backup.log                     # deve finire con rc=0
ls -1dt /opt/arch/backups/daily/backup-* | head -3
tar -tzf /opt/arch/backups/daily/backup-<ts>/opt-arch.tar.gz >/dev/null && echo integro
tail -5 /opt/arch/backups/offsite.log                    # offsite rc=0 check=0
```

- `rc=1` del tar ("file changed as we read it" dai container attivi) viene normalizzato a 0 dallo script;
  `rc=2` è errore grave (permessi/file mancanti) → controllare `manifest.txt` del backup.
- Restore completo: estrarre `opt-arch.tar.gz` in `/tmp/rst` e ripristinare i DB con `pg_restore`/
  `mysql`; testare sempre su DB temporaneo, mai sopra quelli vivi.
- La chiave restic e il remote rclone (`~/.config/rclone/rclone.conf`, 600) stanno **fuori dal repo**
  e la chiave va custodita anche fuori dal VPS (password manager).

Deploy su VPS nuovo: copiare i due script in `/opt/arch/backups/`, `chmod 750`, creare
`/opt/arch/secrets/restic_password` e il remote rclone `pcloud`, aggiungere le due righe di crontab.
