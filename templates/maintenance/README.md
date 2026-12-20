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
