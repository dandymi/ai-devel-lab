---
name: lab-host-maintenance
description: "Manutenzione host del lab AI DM: swap/zswap, disco e prune, systemd host, accesso root via Docker, controlli."
---

# Manutenzione dell'host del lab

## Host e risorse

- VPS Hostinger `srv1619230` «vps-ubuntu»: Ubuntu 24.04.5 LTS, kernel 6.8, x86_64, KVM; 2 vCPU, 7,8 GiB RAM,
  96 GB SSD (a regime ~79 GB usati / 18 GB liberi, 82%). Tenere ≥20% libero.
- Utente `agent` uid 1000, gruppo `docker`, **senza sudo**; container `dev` uid 1000; home/bind mount uid 1000.
- Uptime/load: `uptime`, `free -h`, `df -h /`, `nproc`.

## Swap e memoria

- `/swapfile` 2 GB (`pri=10`, `/etc/fstab`) + **zswap** attivo, compressore **zstd**, pool 25%;
  `vm.swappiness=10` (`/etc/sysctl.d/99-swap.conf`); `zswap-tune.service` riapplica i parametri al boot.
- Su questo kernel **zram non esiste** (`CONFIG_ZRAM` assente, niente `/sys/class/zram-control`): non installare
  zram-tools; usare swapfile+zswap.
- Perché: senza swap un picco (build immagini, `hermes update`, più agenti) può far scattare l'OOM killer su
  hermes/litellm/db. Lo swap è assicurazione per picchi, non sostituto della RAM; se swappa spesso, la risposta
  è portare la RAM a 16 GB.
- Verifica: `swapon --show`, `cat /sys/module/zswap/parameters/{enabled,compressor}`, `systemctl status zswap-tune`.
- Non testare lo swap con `docker run -m 600m` + allocazione più grande del limite: il cgroup thrasha e il comando
  resta appeso. Controlla `dmesg -T | grep -i oom` solo in lettura.

## Disco e pulizia

- Immagini ~28 GB (22), container ~1,4 GB (21); build cache azzerabile.
- Ordine: misura read-only → rimuovi cache rigenerabile (`docker buildx prune -af`, `docker image prune -f`,
  eventualmente cache pacchetti/apt) → per dati/servizi chiedi autorizzazione voce per voce (non cancellare stack
  interi per "pulizia").
- `docker compose down` senza `-v` conserva i volumi nominati; file scritti da uid interni richiedono un
  container temporaneo con quel path montato; una directory stack è un mount point docker.
- Dopo build o immagini grandi: `df -h /`, `docker system df`. Riporta lo spazio recuperato.
- Pulizia mensile automatica: crontab agent `0 5 1 * * /bin/bash /opt/arch/maintenance/cleanup-monthly.sh`
  (primo del mese 05:00, log `/opt/arch/maintenance/cleanup.log`; copia nel repo `templates/maintenance/`).
  Svuota cache agenti (hermes pnpm/uv, opencode mise, pi npm), /root/.cache via container helper
  (`postgres:18`), apt cache/lists, journal archiviati, immagini Docker dangling + build cache >7g,
  e lascia solo le 2 versioni recenti di `.vscode-server/cli/servers`. NON rimuove immagini in uso
  (es. `node:20-bookworm` di act-runner) né progetti/backup/stack. Eseguita a mano il 20/12/2026:
  disco da 93G/97% a 76G/79%; la pulizia manuale aveva incluso anche backup vecchio, browser cache
  e immagini non usate, non ripetute dal cron.

## Servizi host (systemd)

- `sshd :22` per amministrazione; `tailscaled :443` per il front door; `xrdp :3389` (ufw scoped);
  **Tuxee** su `:8081` con login PAM e **HTTPS spento** (`tuxee ports --https-port 0 --config /etc/tuxee/config.json`).
  Porta 80 libera (riservata sito pubblico).
- Se Tuxee viene aggiornato/reinstallato, verificare che non abbia riattivato la :443:
  `echo | openssl s_client -connect 100.89.99.65:443 -servername nope.lab.danielemaraschi.it | openssl x509 -noout -issuer`
  deve mostrare Let's Encrypt (o TS), non una CA locale.
- UFW: `default deny incoming`; allow solo `in on tailscale0` per 80/3389/8000/8081/9443. I publish Docker
  **bypassano ufw**: le porte vanno bindate su loopback/tailnet nel compose. `ufw status` lanciato da un
  container helper richiede `--network=host`, altrimenti legge il netns del container e dice «inactive».
- `lightdm.service` disabilitato e mascherato (20/12/2026, alias `/etc/systemd/system/display-manager.service`
  rimosso): host headless, il display manager falliva a ogni boot; `xrdp` resta `active` (non dipende da
  lightdm). `systemctl --failed` = 0.
- NTP sincronizzato (TLS e token dipendono dall'orologio).

## Root senza sudo (host)

L'utente `agent` non ha sudo ma il gruppo docker è root-equivalente. Per systemd/sysctl/fstab/moduli:
```bash
docker run --rm --privileged --pid=host --network=host -v /:/host --entrypoint /bin/sh debian:12 \
  -c 'chroot /host bash /tmp/script.sh'
```
`/tmp` dell'host è visibile come `/tmp` nel chroot; copia lo script prima con `scp`. Per file root posseduti:
`docker run --rm -v /path:/w alpine sh -c '...'`; backup e eventuale riga di revert sempre. I comandi che
richiedono approvazione (delete root path, restart container) vanno in chiamate separate.

## Controlli periodici

- `docker ps --format '{{.Names}} {{.Status}}'` → 29 container up, 0 unhealthy, 9 stack; `docker system df`;
  `df -h /`; `free -h`; `systemctl --failed` (deve essere vuoto).
- Dopo un riavvio: `uname -r` = kernel atteso, `/var/run/reboot-required` assente, 29 container e stack up,
  endpoint HTTPS 200, Hermes gateway running/Telegram connected/PONG, cron presenti, ultimo backup integro.
- Monitoring (`/opt/arch/monitoring`): cAdvisor ha `mem_limit: 384m` e `--docker_only=true
  --housekeeping_interval=15s --disable_metrics=disk,diskIO`; con 160m e i default (scan di tutti i cgroup,
  housekeeping 1s) andava OOM-killato in loop (restarts continui, `dmesg` «Memory cgroup out of memory»).
  Loki `/ready` può dare 503 per qualche secondo dopo un recreate: attendere, non è un guasto.
- `tailscale status`, `swapon --show`, `systemctl status zswap-tune`.
- `docker exec caddy caddy list-certificates` (scadenze wildcard/apex).
- `docker compose pull && docker compose up -d` per stack quando si aggiornano immagini (verificare dopo calore/log);
  Hermes: `hermes update --check` poi `--plan`/`--yes`, standalone/background, poi recreate container.
- Token in scadenza: tabella in `/opt/arch/INVENTARIO-VPS.md` (rotazione = sovrascrivere il file, nessun rebuild).

## Cosa non fare

- Non usare `sudo` interattivo né chiedere password; usa Docker o passa all'utente un unico blocco sudo con backup/revert.
- Non modificare `tuxee.service`/unit host senza necessità; non riattivare HTTPS Tuxee.
- Non spostare/rinominare directory stack senza aggiornare compose, reti, `ARCHITETTURA.md`, `INVENTARIO-VPS.md`, lab page.
