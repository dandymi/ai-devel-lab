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

## Report settimanale aggiornamenti (solo report)

`update-check.py` gira ogni lunedì alle 05:30 (crontab `agent`: `30 5 * * 1 /usr/bin/python3
/opt/arch/maintenance/update-check.py >> /opt/arch/maintenance/update-check-cron.log 2>&1`).
**Non applica nulla**: confronta e scrive il report.

Cosa confronta:
- host Ubuntu: `apt list --upgradable`, `reboot-required`, stato di `unattended-upgrades`;
- immagini dei container in esecuzione: digest locale (`RepoDigests`) vs remoto per ogni immagine non `:local`
  (Docker Hub via API pubblica `hub.docker.com` per evitare il pull rate limit di `registry-1.docker.io`;
  GHCR/GCR/quay via `docker buildx imagetools inspect`).
- basi `FROM` dei Dockerfile dei build locali (`agents`, `ade`, `devel`, `memory`, `infra`);
- pacchetti npm installati nei container (`agent-pi`, `agent-codex`, `ade-paseo`, `dev`) + pin
  `hermes-web-ui` nel Dockerfile; versione `opencode` vs GitHub Releases; `hermes update --check`;
- Multica CLI (solo versione, canale automatico non mappato).

Output: report `/opt/arch/maintenance/update-report.md` (archivio in `reports/update-report-<data>.md`,
ultimi 12) e riga di log in `update-check.log`. Richiede python3, docker CLI con buildx e accesso rete
(Token GitHub opzionale da `/opt/arch/secrets/github_token` per il rate-limit API; nessun segreto nel report).
Durata ~16 s. Per aggiornare: seguire la skill `ai-lab-dm/lab-tool-updates` (backup, pull/rebuild,
verifica, rollback). Le basi `FROM` non presenti in locale (rimosse da prune) sono elencate a parte:
il confronto di digest avviene al primo rebuild con `--pull`.
