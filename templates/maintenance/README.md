# Manutenzione periodica del VPS

`cleanup-monthly.sh` è la pulizia mensile mirata installata sul VPS in
`/opt/arch/maintenance/cleanup-monthly.sh` (log `/opt/arch/maintenance/cleanup.log`),
eseguita dal crontab dell'utente `agent`:

```cron
0 5 1 * * /bin/bash /opt/arch/maintenance/cleanup-monthly.sh >> /opt/arch/maintenance/cleanup-cron.log 2>&1
```

Cosa fa:
- `docker image prune -f` (solo dangling) e `docker builder prune -f --filter until=168h`
  — non rimuove immagini in uso (es. `node:20-bookworm` usata da act-runner);
- svuota le cache degli agenti: `agents/hermes/cache/{pnpm,uv}`, `agents/opencode/home/.cache/mise`,
  `agents/pi/home/.npm`;
- VS Code Remote: tiene le 2 versioni più recenti in `~/.vscode-server/cli/servers` e aggiorna `lru.json`;
- via container helper (`postgres:18`, niente sudo): `/root/.cache` (uv, pip, node-gyp, electron,
  ms-playwright, camoufox), `/root/.npm`, apt cache + lists, journal archiviati
  (`system@*.journal`);
- `sync` e log di `df -h /` prima/dopo.

Non tocca: container/volumi, stack, progetti in `/home/agent/projects`, backup, database, segreti.
Installazione su un VPS nuovo: copiare lo script in `/opt/arch/maintenance/`, `chmod 750`,
aggiungere la riga di crontab qui sopra con `crontab -e`.

## Altri interventi sull'host (20/12/2026)

- `lightdm.service` disabilitato e mascherato (`systemctl disable --now lightdm` + `mask`, rimosso
  l'alias `/etc/systemd/system/display-manager.service`): il VPS è headless, il display manager
  falliva a ogni boot (`systemctl --failed`), mentre `xrdp` resta attivo e non dipende da lightdm.
- Backup locale/off-site: vedi `templates/backups/` (esclusi `monitoring/data/alloy` e `memory/pgdata`,
  backup verificato con `rc=0`).

## Report e aggiornamento tool (`update-check` + `update-tools`)

Due script separati, entrambi in `/opt/arch/maintenance/` (copia versionata in questo repo):

**`update-check.py`** — inventario, **solo report** (cron `agent`: `30 5 * * 1`):
confronta ogni tool con la sua origine e scrive
- `/opt/arch/maintenance/tools-status.json` (documento macchina, schema 1): array `tools` con
  `id`, `kind`, `name`, `current`, `available`, `status` (`"ok"` | `"da aggiornare"`), `target`,
  `update` (parametri per `update-tools`) e `note`; più `summary`, `errors`, `notes`;
- `/opt/arch/maintenance/update-report.md` (stessa lista in tabella; archivio `reports/`, ultimi 12).

Copre: pacchetti apt upgradable (uno per pacchetto), immagini Docker dei container in esecuzione
(digest locale vs remoto: Docker Hub via API `hub.docker.com`, GHCR/GCR via `docker buildx imagetools
inspect`), basi `FROM` presenti in locale, pacchetti npm nei container dei build locali (`agent-pi`,
`agent-codex`, `ade-paseo`, `dev`), pin `hermes-web-ui` nel Dockerfile, `opencode` (pin + GitHub
Releases), Hermes (`hermes update --check`), Multica CLI (release GitHub, asset `multica-cli-*-linux-amd64.tar.gz`).
Le basi `FROM` non presenti in locale sono solo elencate nelle note. Durata ~13 s; nessun segreto
nel report (token GitHub letto da `/opt/arch/secrets/github_token` solo per le API).

**`update-tools.py`** — aggiorna i tool con `status == "da aggiornare"` leggendo `tools-status.json`:
```
/opt/arch/maintenance/update-tools.py --dry-run          # piano senza modifiche
/opt/arch/maintenance/update-tools.py                    # applica tutti i "da aggiornare"
/opt/arch/maintenance/update-tools.py --only <substr>    # solo id/nome che contengono substr
```
Procedure per tipo:
- `apt_package`: `apt-get update && apt-get -y --only-upgrade install <pkg...>` via container helper
  privilegiato con chroot sull'host;
- `docker_image`: `docker compose pull` + `up -d` nella directory compose del container (per un DB
  `db_backup: true` richiede il backup del giorno); `docker_image_base`: `docker pull`;
- `npm_package` / `dockerfile_pin` / `github_release_pin`: aggiorna il pin nel Dockerfile (backup
  `.bak-update-tools-<ts>`) e fa `docker compose build --pull --no-cache <svc>` + `up -d <svc>`,
  con verifica della versione (npm ls / comando di verifica);
- `hermes`: `docker exec hermes hermes update --yes`;
- `github_release_cli` (Multica): scarica l'asset, backup del binario in
  `/opt/arch/maintenance/backups/`, installa in `/usr/local/bin` via helper e verifica `--version`.
Prima di qualsiasi modifica controlla che esista il backup daily di oggi; se manca esegue
`/opt/arch/backups/backup-daily.sh` e abortisce se fallisce. Al termine (salvo `--no-refresh`)
rilancia `update-check.py` per aggiornare `tools-status.json`. Log in `update-tools.log`.
**Non è configurato in cron**: si lancia a mano. Per i dettagli operativi vedi la skill
`ai-lab-dm/lab-tool-updates`.
