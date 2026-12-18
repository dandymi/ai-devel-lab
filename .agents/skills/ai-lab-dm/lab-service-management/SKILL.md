---
name: lab-service-management
description: "Gestione ordinaria degli stack del lab AI DM: compose, modifiche servizi, Caddy, recreate sicuri, verifica e pulizia."
---

# Gestione ordinaria dei servizi

## Accesso e contesto

- Host: `ssh -i ~/.ssh/ed25519.hostinger.agent vps-agent` → utente `agent`, gruppo docker, no sudo;
  tutto sotto `/opt/arch`.
- Dev box: `ssh -i ~/.ssh/ed25519.hostinger.agent -p 2222 dev@100.89.99.65` → container `dev` (non host):
  `/opt/arch` visibile e socket Docker montato, ma `127.0.0.1` è il loopback del container.
  Per testare porte dell'host: nomi container sulla rete Docker (`docker exec dev curl http://multica-backend:8080/health`)
  o `curl` dal desktop.
- Plugin `docker compose` per `dev`: se manca, scarica il binario in `~/.docker/cli-plugins/docker-compose`
  (GitHub releases, `chmod +x`); `docker-compose` v1 non esiste.

## Modificare un servizio o aggiungerne uno

1. **Prima di scrivere**: `ls -la` nella directory (eventuali compose abbandonati); verifica con
   `docker inspect <c> --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}'` a quale
   stack appartiene un container; non ridichiarare un servizio di un altro stack.
2. Segui le policy: stack in `/opt/arch/<gruppo>/`, bind mount (mai volumi nominati tranne `portainer_data`),
   un network per gruppo, porte solo `127.0.0.1`/IP tailnet, segreti in `.env` 600/secrets.
3. Per un nuovo servizio aggiungi: blocco compose, eventuale `.env`, dati bind, rete, porta loopback, route Caddy
   in `infra/Caddyfile`, voce su lab page e documenti (`lab-documentation`), test.
4. Modifica i file con script Python/patch o scrivendo in locale e copiando con `scp`; **mai** un heredoc dentro
   `ssh "cat > file << EOF"` con quoting complesso. Dopo ogni modifica:
   `cd /opt/arch/<stack> && docker compose config -q`.
5. Applica: `docker compose up -d` per lo stack. Se aggiungi servizi a uno stack con incumbent i cui segreti
   esistono solo nel container, usa `--no-recreate` e verifica `docker inspect -f '{{.State.StartedAt}}' <c>` invariato.
   `docker compose restart` **non** rilegge `.env`: per cambi di configurazione serve `up -d`.
6. Un recreate richiede warm-up (5xx per 20–30 s): 503 = app up ma non pronta, 502 = proxy senza backend;
   aspetta e guarda i log prima di intervenire. Verifica con `docker logs <c> --tail 100`.
7. Dopo: test dal desktop (non solo host) e aggiorna documenti/lab page/skill.

### Regole e trappole compose

- `docker compose config -q` sempre dopo editing manuale (indica indice/errore).
- In `.env`/compose i `$` vanno raddoppiati (`$$`, es. hash argon2); una variabile con `$` non raddoppiata arriva mangiata.
- `environment:` è o mapping (`KEY: value`) o lista (`- KEY=value`), non mischiare; un volume dichiarato in `volumes:`
  senza `:` finale rompe il parse.
- Valori `${VAR}` richiedono `KEY=VALUE` in `.env`; una riga senza `=` viene ignorata silenziosamente.
- **Mai** `docker rm -f` filtrato per immagine/ancestor: uccide anche i servizi prod. Nome esatto o ID letto prima.
- Mai pipe di `docker compose up -d` in `grep -m N` (SIGPIPE a metà create): usa `tail -n`.
- Container→servizio del lab: usa nome servizio e porta interna (`http://gitea:3000`, `http://multica-backend:8080`);
  il nome HTTPS tailnet :443 non è raggiungibile dai bridge e i `127.0.0.1` pubblicati non esistono negli altri container.

## Caddy (front door)

```bash
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```
- Zero downtime con reload; **non** ricreare il container per una modifica di rotta.
- **Inode**: il Caddyfile è bind mount di singolo file; `sed -i`/rename cambia inode e il container continua a
  leggere il vecchio file (anche `reload` valida il vecchio). Modifica in place (python `open('w')`) o
  `docker restart caddy`; verifica `md5sum` dentro il container e fuori.
- Route/back-end in `lab-network-frontdoor`; per WebSocket usare `reverse_proxy 127.0.0.1:<porta> { flush_interval -1 }`.

## Root senza sudo / permessi

L'utente `agent` non ha sudo ma il gruppo docker è root-equivalente. Comandi host (systemd, sysctl, fstab,
moduli) da un container privilegiato con chroot:
```bash
docker run --rm --privileged --pid=host --network=host -v /:/host --entrypoint /bin/sh debian:12 \
  -c 'chroot /host bash /tmp/script.sh'
```
`/tmp` dell'host è visibile anche dentro `chroot /host`; copia prima lo script con `scp`.
File root posseduti: `docker run --rm -v /path:/w alpine sh -c '...'` (backup prima). Mai riscrivere un config
live a partire da una copia con segreti mascherati; per annotare usa script che inseriscono solo commenti.

## Verifica finale

```bash
for d in infra common devel agents gateway ade; do (cd /opt/arch/$d && docker compose config -q && echo "$d ok"); done
docker ps --format '{{.Names}} {{.Status}}' | sort        # 21 container attesi
for u in lab git portainer mail tuxee hermes opencode pi paseo chamber freellm litellm multica; do
  printf '%-11s ' "$u"; curl -sk -o /dev/null -w '%{http_code}\n' --max-time 10 "https://$u.lab.danielemaraschi.it/"
done
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
docker exec agent-opencode sh -c 'multica runtime list'
```
Attesi 200/302/307 (multica-api root 404, `/health` 200), apex 200, 6/6 compose validi, pagina lab 200.

## Pulizia e chiusura sessione

- Dopo build: `docker buildx prune -af` (più efficace di `builder prune -f`), `docker image prune -f`.
- Tieni ≥20% disco libero; prima di cancellare dati misura e chiedi autorizzazione per ogni voce.
- A fine sessione: aggiorna lab page + ARCHITETTURA.md + INVENTARIO-VPS.md (`lab-documentation`), header
  commentati nei file toccati, rimuovi script/`.bak`/scratch temporanei (non gli snapshot gestiti dai servizi),
  riporta cosa è cambiato e lo spazio liberato.
