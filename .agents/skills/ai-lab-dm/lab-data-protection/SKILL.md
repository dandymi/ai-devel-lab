---
name: lab-data-protection
description: "Backup e ripristino del lab: dati critici, strategia a livelli, pcloud, NAS Terramaster, test di restore."
---

# Protezione dati: backup e ripristino

## Stato attuale (dal 17/12/2026)

- **Livello 1 LOCALE ATTIVO**: cron `17 3 * * *` dell'utente `agent` esegue
  `/opt/arch/backups/backup-daily.sh` → `/opt/arch/backups/daily/backup-<ts>/` (700/600):
  `opt-arch.tar.gz` (tutto `/opt/arch` meno rigenerabili: cache, tools/installs/hermes-agent checkout,
  node_modules, data-dir DB raw, dati ADE in prova), `db/` dump logici (gitea, litellm da dbpgsql;
  multica da multica-db; roundcube mysqldump --single-transaction), `host-keys.tar.gz` (host key sshd/gitea
  + stato ACME/cert di Caddy, root-posseduti → via `docker run alpine`), `manifest.txt`.
  Retention `RETENTION_DAYS` (default 3, ~1,7 GB/giro); log `backups/backup.log` e `cron.log`.
  (20/12/2026: aggiunti exclude `monitoring/data/alloy` e `memory/pgdata`, directory root-possedute che
  facevano finire il tar con `rc=2`; copia versionata in repo `templates/backups/`; verifica manuale `rc=0`.)
  Test di ripristino eseguito il 17/12: estrazione tar + pg_restore gitea in DB temp (count ok) + mysqldump valido.
- **Livello 2 OFF-SITE ATTIVO su pCloud (restic via rclone)**: `backup-offsite.sh` cron `20 4 * * *` —
  repo `rclone:pcloud:lab-backups/vps-srv1619230` cifrato (chiave `/opt/arch/secrets/restic_password`),
  retention 7g/5s/6m + `restic check` ogni giro, log `backups/offsite.log`. Binari statici in
  `~/.local/bin` (rclone 1.76, restic 0.20); remote OAuth pCloud in `~/.config/rclone/rclone.conf` (600).
  Anche offsite esclude `/opt/arch/monitoring/data/alloy` e `/opt/arch/memory/pgdata`.
  Pitfall: gli exclude restic vanno con path ASSOLUTI (/opt/arch/...), i pattern relativi non matchano;
  rc=3 = file non leggibili (root-posseduti → escluderli, già in host-keys.tar.gz via container).
  Restore: `restic -r <repo> restore latest --target /tmp/rst`. **La chiave restic deve esistere anche
  fuori dal VPS** (copiarla nel password manager personale).
- **Livello 3 non implementato**: NAS Terramaster in LAN (il VPS non lo raggiunge senza tunnel Tailscale).
- L'utente ha un account **pcloud** e un NAS locale **Terramaster F4-425** (4×8 TB), non ancora integrati.
- Prima di implementare: proposta motivata (opzioni con pro/contro, shortlist) e autorizzazione dell'utente;
  niente riformattazioni/cancellazioni senza ok. Dopo l'implementazione aggiorna `ARCHITETTURA.md`,
  `INVENTARIO-VPS.md`, lab page e questa skill.

## Dati critici

- `/opt/arch/ARCHITETTURA.md`, `INVENTARIO-VPS.md`, `infra/Caddyfile`, `lab-index/`, compose e Dockerfile.
- Segreti: `/opt/arch/secrets/` (600) e tutti i `.env` per stack (caddy, common, devel, agents, gateway, ade).
- DB dump logici coerenti: `dbpgsql` → database `gitea`, `litellm`, `multica`; `memory-db` → database `hindsight`
  (banche `lab`+`handoffs`); `dbmysql` → schema `roundcube`.
- `/opt/arch/devel/gitea`, `/opt/arch/devel/workspace` (repo git, sottospazi), `/opt/arch/devel/multica` (pgdata, uploads).
- `/opt/arch/agents/{hermes,hermes-web-ui,opencode,pi,codex,freellmapi,hermes-multica}`.
- `/opt/arch/infra/{caddy/data,caddy/config,roundcube,lab-index}`, `/opt/arch/memory/{pgdata,handoff/data}`
  (banca Hindsight e checkpoint handoff) e `/opt/arch/ade/*`.
- Config host: `/etc/systemd/system/zswap-tune.service`, `/etc/sysctl.d/99-swap.conf`, `/etc/fstab`, `/opt/arch/ufw/`.

## Opzioni e scelta consigliata

| Soluzione | Pro | Contro |
|---|---|---|
| Snapshot VM/volume | ripristino rapido; nessuna modifica al fs | spazio; dipende dal provider |
| rsync + cron verso NAS/VPS | incrementale, semplice, poca banda | ripristino manuale; sconsigliato su DB a caldo |
| Dump DB + object storage (S3/B2/MinIO) | coerenza transazionale; durevole | script dump/rotate; import manuale |
| Restic/Borg verso SSH/S3/B2/pcloud | dedup, cifratura, retention | config e chiavi da custodire |
| rsync over SSH verso VPS secondario | ridondanza geografica | costo secondo nodo, banda iniziale |
| Locale NAS + replica off-site pcloud | 3-2-1 completo | serve NAS configurato + tunnel/VPN |

Piano consigliato:
1. **Livello 1**: snapshot VPS dal provider (o LVM/ZFS) per ripristino rapido.
2. **Livello 2**: backup incrementale cifrato (restic/borg o rclone crypt) di `/opt/arch` critico + dump DB
   con retention (giornaliera/settimanale/mensile), `systemd timer`, log e alert.
3. **Livello 3**: copia off-site settimanale/mensile su pcloud cifrata.
4. Dump DB prima di ogni backup; prova di ripristino mensile su ambiente temporaneo.
5. Monitoraggio dimensione/esito ultimo backup; non fidarsi finché il restore test non passa.

## pcloud

- Adatto come **off-site secondario**, non primo strato.
- WebDAV: `https://webdav.pcloud.com`; rclone supporta nativamente il remote `pcloud` (upload resumable,
  crittografia opzionale rclone; nessuna dedup/incrementale nativa lato pcloud).
- Contro: latenza WebDAV, copia completa occupa spazio reale, banda upload limitata nei piani base, poco adatto a
  flussi grandi/continui o restore di singoli file.
- Workflow: staging locale (es. `/srv/backup`), `rclone sync <staging> pcloud:backup-vps
  --backup-dir=pcloud:backup-vps-old/$(date +%Y%m%d-%H%M%S)`, retention, timer notturno, notifica esito, test restore.
- Costi indicativi extra: ~5 €/mese 500 GB, ~9,5 €/mese 2 TB (Europa); incluso nello spazio già acquistato = zero.

## NAS Terramaster F4-425

- 4×8 TB: RAID5 ~24 TB utili (1 parity), RAID6 ~16 TB (2 parity), RAID10 ~16 TB. Per questo lab RAID5/6 basta.
- IP LAN rilevato: `192.168.1.101`; interfaccia TOS con «Checking file system...» al primo accesso (può durare ore).
  Al controllo: 3 dischi su 4 `normali`, 4° senza stato → verificare cavo/bay/disco (prova scambio slot), firmware
  TOS e stato volume. **Non riformattare/ripulire prima del completamento check e diagnosi.**
- È sulla LAN dell'utente; il VPS remoto **non lo raggiunge** (`192.168.1.101` non instradabile da Internet).
  Per usarlo dal VPS serve un tunnel (es. subnet router Tailscale sulla LAN) oppure backup spinti dal desktop.
- Uso consigliato: prima linea locale via rsync quando raggiungibile; replica off-site su pcloud cifrata.

## Pitfall del livello locale (imparati attivandolo)

- I tar `sed`/ricreati lasciano file root-posseduti dentro `$RUN` (host-keys.tar.gz creato da container
  root): il `chmod` finale va fatto DENTRO il container alpine, non come agent.
- `tar` di `/opt/arch` totale fallisce/disordina su: data-dir mysql/postgres e pgdata (permessi + coerenza —
  escludere, ci sono i dump), `gitea/ssh` e `devel/sshd-keys` (600 root — nel tar via container),
  stato ACME di Caddy (`infra/caddy/{data,config}` — idem), socket (`*.sock` — escludere),
  file aperti dai container (`--warning=no-file-changed` + accettare rc=1).
- Dump `multica` SOLO da `multica-db` (il ruolo non esiste su dbpgsql).
- Il restore è testabile in loco: `pg_restore` in DB temporaneo (`CREATE DATABASE` come owner del ruolo),
  poi `dropdb`; mai ripristinare sopra DB vivi per "provare".
- Retention legata allo spazio: `df -h /` prima di alzare `RETENTION_DAYS` (soglia ≥20% libero).

## Comandi utili

```bash
docker exec dbpgsql pg_isready -U postgres
docker exec multica-db pg_isready -U multica -d multica
# dump (eseguire dal host/dev con accesso ai container; output fuori dai repo, 600):
docker exec dbpgsql pg_dump -U gitea -Fc gitea > /tmp/gitea.dump
docker exec dbpgsql pg_dump -U litellm -Fc litellm > /tmp/litellm.dump
docker exec multica-db pg_dump -U multica -Fc multica > /tmp/multica.dump
docker exec dbmysql sh -c 'MYSQL_PWD=$(cat /run/secrets/mysql_root_password) mysqldump -uroot --single-transaction roundcube' > /tmp/roundcube.sql
```
Non includere segreti in dump pubblici; prima del restore ricreare ruoli/schemi. Verificare sempre un restore
su ambiente temporaneo.
