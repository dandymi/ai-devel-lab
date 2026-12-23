---
name: lab-network-frontdoor
description: "AI DM lab ingress service: Tailscale, deSEC DNS, Caddy :4430/TLS, routes, ports, ufw, Tuxee."
---

# Lab network and front door

## Ingress chain

```
client tailnet ──TLS──▶ tailscaled :443 (tailscale serve raw TCP)
                         └─▶ Caddy :4430 (host network, SNI + TLS)
                               ├─▶ 127.0.0.1:<port> of the stacks
                               └─▶ 100.89.99.65:8081 Tuxee (host systemd)
desktop app ──TCP──▶ tailscaled :9119 ─▶ 127.0.0.1:9120 (Hermes gateway, "Agents" panel)
```

- Tailscale: node `vps-ubuntu`, tailnet `jackalope-inanga`; `tailscale serve --bg --tcp=443 tcp://127.0.0.1:4430`
  (tailscaled always owns 443; Caddy must not bind it).
- Second raw gate, outside Caddy: `tailscale serve --bg --tcp=9119 tcp://127.0.0.1:9120` exposes tailnet-only
  the gateway of the `hermes` container (agents stack) to the desktop app's "Agents" panel. If the panel shows
  "Offline": the gateway listens on **9120 loopback**, not 9119 — without this serve the port is closed.
- Caddy runs in `network_mode: host` on `:4430`; Caddyfile in `/opt/arch/infra/Caddyfile` mounted at
  `/etc/caddy/Caddyfile`. Per-SNI TLS orchestration.
- DNS: Keliweb delegates `lab` to deSEC (`ns1.desec.io`, `ns2.desec.org`); deSEC has `@ A 100.89.99.65` and
  `* A 100.89.99.65` (minimum TTL 900 s). The Keliweb delegation can take 30–60 min; it doesn't show in
  `dig +short NS name @parent` (look at the AUTHORITY section).
- Certificates: wildcard `*.lab.danielemaraschi.it` + apex via Let's Encrypt DNS-01/deSEC; for deSEC you need
  `propagation_delay 16m` and `propagation_timeout 25m` (+ resolvers) in the `tls dns` block, otherwise retries
  fail due to the 900 TTL. `*.ts.net` via `tls { get_certificate tailscale }`.

## Caddy route map (current state)

All in the `*.lab.danielemaraschi.it` block with `@name host <fqdn>` + `handle @name { reverse_proxy … }`:

| Host | Destination |
|---|---|
| `lab.danielemaraschi.it` (apex) | `root * /srv/lab-index` + `file_server` (static, live) |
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
| `vps-ubuntu.jackalope-inanga.ts.net` | `100.89.99.65:8081` (Tuxee; tailscale certificate) |
| `multica.lab` | `127.0.0.1:3000`; `/ws`, `/ws/*`, `/api/daemon/ws`, `/health` → `127.0.0.1:8080` with `flush_interval -1` |
| `multica-api.lab` | `127.0.0.1:8080` with `flush_interval -1` |
| any other `*.lab` | `respond "unknown" 404` |

## Port and firewall rules

- Container ports only `127.0.0.1:<port>` or `100.89.99.65:<port>` (tailnet); **never `0.0.0.0`**.
  Docker DNAT bypasses ufw: bind explicitly on the interface. `127.0.0.1` is reachable from Caddy (host network)
  and from the host, not from other containers; for direct peer access (git ssh 2221, DB 5432/3306, dev box 2222)
  you need the tailnet IP.
- UFW only for host services: `default deny incoming`; allow `in on tailscale0` for 80 (reserved), 3389, 8000,
  8081, 9443. Host port 80 free (future public site).
- Cross-group Docker: service name + internal port (`http://gitea:3000`, `http://multica-backend:8080`,
  `litellm:4000`); **not** the tailnet HTTPS URL nor another container's 127.0.0.1.
- A service that also serves another group must be added to both networks, with the other declared `external: true`.

## Tuxee (host systemd)

- Host service with PAM login on `:8081`, not a container (it serves the server accounts).
- **HTTPS off**: `tuxee ports --https-port 0 --config /etc/tuxee/config.json` + restart Tuxee. If re-enabled
  by binding :443 it steals the front door from tailscaled and answers any hostname with its local CA.
- Verify ownership of 443:
  `echo | openssl s_client -connect 100.89.99.65:443 -servername nope.lab.danielemaraschi.it | openssl x509 -noout -issuer`
  → Let's Encrypt/TS, not local CA.
- Tuxee HTTP stays on `100.89.99.65:8081`; Caddy forwards it for `tuxee.lab` and the ts.net name.

## Operating on Caddy

```bash
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```
- If you replace the Caddyfile with `sed -i`/rename, the container stays on the old inode: edit in place or
  `docker restart caddy`; check `md5sum` inside/outside.
- Multiple names in the same site block: repeat the port on each name (`a.lab:4430, *.lab:4430`).
- Apex: it's `lab.danielemaraschi.it`, not `lab.lab...`; the static page is a read-only volume, live on save.
- After changes, test from the desktop, not just from the host.

## DNS/TLS/Tailscale diagnosis

1. `tailscale status`; `tailscale dns status`; `journalctl -u tailscaled | grep 'dns: using'`.
2. `/etc/resolv.conf` must be a symlink to `/run/systemd/resolve/stub-resolv.conf`; `resolvectl dns` shows
   `100.100.100.100` (quad-100) and the tailnet domain on `tailscale0`.
3. Name tests: `getent hosts <peer>` and FQDN `<peer>.<tailnet>.ts.net`; `dig @100.100.100.100 <fqdn>`.
   `nsswitch` `files` may answer from `/etc/hosts`; a browser with DoH can ignore the resolver.
4. Shell ok but browser not: separate the layers with curl (`http://`, `https://`, `openssl s_client -servername`).
   TLS ok + 502 → backend service/proxy down; local CA certificate → wrong process on 443.
5. Tailscale DNS recovery (sudo): `ln -sf /run/systemd/resolve/stub-resolv.conf /etc/resolv.conf`, remove stale
   backups, `systemctl restart tailscaled` (symlink before the restart).

```bash
for u in lab hermes opencode pi paseo chamber freellm litellm git portainer vault mail tuxee multica; do
  printf '%-10s ' "$u"; curl -sk -o /dev/null -w '%{http_code}\n' --max-time 10 "https://$u.lab.danielemaraschi.it/"; done
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
```

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] From a peer, each routed host returns its expected code (e.g. `multica-api.../health` -> 200) and `caddy validate` passes.
- [AT2] No container publishes a port on 0.0.0.0; public ingress is only via tailscale 443->4430.
- [AT3] Certificates are Let's Encrypt/Tailscale (not a local CA) and `caddy list-certificates` shows valid expiry.
