---
name: lab-network-frontdoor
description: "Servizio di ingresso del lab AI DM: Tailscale, DNS deSEC, Caddy :4430/TLS, route, porte, ufw, Tuxee."
---

# Rete e front door del lab

## Catena di ingresso

```
client tailnet ──TLS──▶ tailscaled :443 (tailscale serve raw TCP)
                         └─▶ Caddy :4430 (host network, SNI + TLS)
                               ├─▶ 127.0.0.1:<porta> degli stack
                               └─▶ 100.89.99.65:8081 Tuxee (systemd host)
app desktop ──TCP──▶ tailscaled :9119 ─▶ 127.0.0.1:9120 (gateway Hermes, pannello «Agents»)
```

- Tailscale: nodo `vps-ubuntu`, tailnet `jackalope-inanga`; `tailscale serve --bg --tcp=443 tcp://127.0.0.1:4430`
  (tailscaled possiede sempre la 443; Caddy non deve bindarla).
- Secondo gate raw, fuori da Caddy: `tailscale serve --bg --tcp=9119 tcp://127.0.0.1:9120` espone tailnet-only
  il gateway del container `hermes` (stack agents) al pannello «Agents» dell'app desktop. Se il pannello mostra
  «Offline»: il gateway ascolta su **9120 loopback**, non su 9119 — senza questa serve la porta è chiusa.
- Caddy gira in `network_mode: host` su `:4430`; Caddyfile in `/opt/arch/infra/Caddyfile` montato in
  `/etc/caddy/Caddyfile`. Orchestrazione TLS per SNI.
- DNS: Keliweb delega `lab` a deSEC (`ns1.desec.io`, `ns2.desec.org`); deSEC ha `@ A 100.89.99.65` e
  `* A 100.89.99.65` (TTL minimo 900 s). La delega Keliweb può richiedere 30–60 min; non appare in
  `dig +short NS name @parent` (guardare la sezione AUTHORITY).
- Certificati: wildcard `*.lab.danielemaraschi.it` + apex via Let's Encrypt DNS-01/deSEC; per deSEC servono
  `propagation_delay 16m` e `propagation_timeout 25m` (+ resolvers) nel blocco `tls dns`, altrimenti i retry
  falliscono per TTL 900. `*.ts.net` via `tls { get_certificate tailscale }`.

## Mappa route Caddy (stato attuale)

Tutte nel blocco `*.lab.danielemaraschi.it` con `@nome host <fqdn>` + `handle @nome { reverse_proxy … }`:

| Host | Destinazione |
|---|---|
| `lab.danielemaraschi.it` (apex) | `root * /srv/lab-index` + `file_server` (statico, live) |
| `hermes.lab` | `127.0.0.1:9120` |
| `opencode.lab` | `127.0.0.1:4096` |
| `pi.lab` | `127.0.0.1:30141` |
| `paseo.lab` | `127.0.0.1:3022` |
| `chamber.lab` | `127.0.0.1:3023` |
| `freellm.lab` | `127.0.0.1:3040` |
| `litellm.lab` | `127.0.0.1:3050` |
| `git.lab` | `127.0.0.1:8082` |
| `portainer.lab` | `127.0.0.1:9443` |
| `vault.lab` | `127.0.0.1:8222` |
| `mail.lab` | `127.0.0.1:8083` |
| `tuxee.lab` | `100.89.99.65:8081` (host systemd) |
| `vps-ubuntu.jackalope-inanga.ts.net` | `100.89.99.65:8081` (Tuxee; certificato tailscale) |
| `multica.lab` | `127.0.0.1:3000`; `/ws`, `/ws/*`, `/api/daemon/ws`, `/health` → `127.0.0.1:8080` con `flush_interval -1` |
| `multica-api.lab` | `127.0.0.1:8080` con `flush_interval -1` |
| qualsiasi altro `*.lab` | `respond "sconosciuto" 404` |

## Regole porte e firewall

- Porte container solo `127.0.0.1:<porta>` o `100.89.99.65:<porta>` (tailnet); **mai `0.0.0.0`**.
  Docker DNAT bypassa ufw: bind esplicito sull'interfaccia. `127.0.0.1` è raggiungibile da Caddy (host network)
  e dal host, non dagli altri container; per accessi peer diretti (git ssh 2221, DB 5432/3306, dev box 2222)
  serve l'IP tailnet.
- UFW solo per servizi host: `default deny incoming`; allow `in on tailscale0` per 80 (riservata), 3389, 8000,
  8081, 9443. Porta 80 host libera (futuro sito pubblico).
- Cross-gruppo Docker: nome servizio + porta interna (`http://gitea:3000`, `http://multica-backend:8080`,
  `litellm:4000`); **non** URL HTTPS tailnet né 127.0.0.1 di altri container.
- Un servizio che serve anche un altro gruppo va aggiunto a entrambe le reti, con l'altra dichiarata `external: true`.

## Tuxee (systemd host)

- Servizio host con login PAM su `:8081`, non container (serve gli account del server).
- **HTTPS spento**: `tuxee ports --https-port 0 --config /etc/tuxee/config.json` + restart Tuxee. Se si riattiva
  bindando :443 ruba il front door a tailscaled e risponde a qualunque hostname con la sua CA locale.
- Verifica proprietà 443:
  `echo | openssl s_client -connect 100.89.99.65:443 -servername nope.lab.danielemaraschi.it | openssl x509 -noout -issuer`
  → Let's Encrypt/TS, non CA locale.
- HTTP Tuxee resta `100.89.99.65:8081`; Caddy lo inoltra per `tuxee.lab` e per il nome ts.net.

## Operare su Caddy

```bash
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```
- Se sostituisci il Caddyfile con `sed -i`/rename, il container resta sul vecchio inode: modifica in place o
  `docker restart caddy`; verifica `md5sum` dentro/fuori.
- Multi-nome nello stesso site block: ripetere la porta su ogni nome (`a.lab:4430, *.lab:4430`).
- Apex: è `lab.danielemaraschi.it`, non `lab.lab...`; la pagina statica è un volume read-only, live al salvataggio.
- Dopo modifiche prova dal desktop, non solo dall'host.

## Diagnosi DNS/TLS/Tailscale

1. `tailscale status`; `tailscale dns status`; `journalctl -u tailscaled | grep 'dns: using'`.
2. `/etc/resolv.conf` deve essere symlink a `/run/systemd/resolve/stub-resolv.conf`; `resolvectl dns` mostra
   `100.100.100.100` (quad-100) e il dominio tailnet su `tailscale0`.
3. Test nomi: `getent hosts <peer>` e FQDN `<peer>.<tailnet>.ts.net`; `dig @100.100.100.100 <fqdn>`.
   `nsswitch` `files` può rispondere da `/etc/hosts`; il browser con DoH può ignorare il resolver.
4. Shell ok ma browser no: separa i livelli con curl (`http://`, `https://`, `openssl s_client -servername`).
   TLS ok + 502 → backend serve/proxy giù; certificato di CA locale → processo sbagliato sulla 443.
5. Recovery Tailscale DNS (sudo): `ln -sf /run/systemd/resolve/stub-resolv.conf /etc/resolv.conf`, rimuovi backup
   stale, `systemctl restart tailscaled` (symlink prima del restart).

```bash
for u in lab hermes opencode pi paseo chamber freellm litellm git portainer vault mail tuxee multica; do
  printf '%-10s ' "$u"; curl -sk -o /dev/null -w '%{http_code}\n' --max-time 10 "https://$u.lab.danielemaraschi.it/"; done
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
```
