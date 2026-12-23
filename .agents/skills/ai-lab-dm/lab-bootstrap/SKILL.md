---
name: lab-bootstrap
description: "Boot or rebuild the AI DM lab from scratch on a new VPS: host, Tailscale/DNS, /opt/arch, secrets, stacks, verification."
---

# Bootstrap / rebuilding the lab from scratch

Goal: from an empty Ubuntu VPS (or a restore onto a new machine) to an operational lab. Extended detail:
`/opt/arch/ARCHITECTURE.md`; up-to-date state: `/opt/arch/VPS-INVENTORY.md`.

## 0. Requirements and base host

- Ubuntu 24.04 LTS, x86_64, KVM, ≥2 vCPU (4 recommended), 8 GB RAM (16 recommended), SSD ≥100 GB
  (160 recommended), kernel 6.x, cgroup v2.
- Operational user `agent` (uid 1000) in group `docker`, no sudo; same uid 1000 logic in the container homes.
- Host software: `docker.io`, `docker-compose-v2`, `tailscale`, `ufw`, `git`, `curl`, `python3`.
- Port 80 free (reserved for a future public site). Host SSH on 22; dev box container on **2222**
  published only on the tailnet IP. Only port to the internet: tailscaled's 443.
- Swap: `/swapfile` 2 GB (`pri=10`, in `/etc/fstab`), `vm.swappiness=10` in `/etc/sysctl.d/99-swap.conf`,
  **zswap** zstd pool 25%; this kernel has no zram (`CONFIG_ZRAM` absent). zswap persistence with
  `zswap-tune.service` which reapplies the parameters at boot. Commands:
  ```bash
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf && sysctl --system
  swapon --show; cat /sys/module/zswap/parameters/{enabled,compressor}
  ```
- UFW: `default deny incoming`; allow only incoming traffic on `tailscale0` for any host services
  (80, 3389, 8000, 8081, 9443). Docker publishes don't pass through ufw: bind only on 127.0.0.1 or the tailnet IP.

## 1. Tailscale and front door

```bash
tailscale up --authkey=<KEY> --hostname=vps-ubuntu
tailscale serve --bg --tcp=443 tcp://127.0.0.1:4430   # tailscaled owns :443
```
- Caddy runs in host network on :4430 and does TLS/SNI termination; it must never bind :443.
- If Tuxee is on the host (systemd, PAM) it must have HTTPS off:
  `tuxee ports --https-port 0 --config /etc/tuxee/config.json` then `systemctl restart tuxee` (otherwise it steals 443).
- `tailscale serve --bg --tcp=443 tcp://127.0.0.1:4430` must be run as root (or Tailscale operator configured).

## 2. DNS (deSEC)

- Keliweb (parent zone `danielemaraschi.it`) delegates `lab` → `ns1.desec.io`, `ns2.desec.org`.
- deSEC zone `lab.danielemaraschi.it`: `@ A 100.89.99.65` and `* A 100.89.99.65` (minimum TTL 900 s).
  On a new server update the tailnet IP. Keliweb→deSEC delegation propagation: up to 30–60 min;
  wildcard/certificate propagation requires `propagation_delay 16m` (TTL 900) in the DNS-01 TLS block.
- Verify: `dig +short A lab.danielemaraschi.it @ns1.desec.io` and from a peer `getent hosts lab.danielemaraschi.it`.

## 3. `/opt/arch` structure and secrets

```
/opt/arch/
├── ARCHITECTURE.md       # complete architecture / rebuild
├── VPS-INVENTORY.md     # state of services, ports, URLs, tokens, images
├── secrets/              # 600, docker secrets and token files
├── ufw/                  # rules snapshot
├── infra/                # caddy, portainer, roundcube, lab-index
├── common/               # dbpgsql, dbmysql
├── devel/                # gitea, dev box, workspace/, multica/
├── agents/               # hermes, opencode, pi, codex, freellmapi, hermes-multica
├── gateway/              # litellm
└── ade/                  # paseo, openchamber
```
- Minimum secrets: `secrets/dbpgsql_password`, `secrets/mysql_root_password` (600); GitHub tokens
  `secrets/github_token` (dandymi), `gh_nexi_token` (CO09064), `gitea_token`; per-stack `.env` always 600.
- **What is not in the files** (to recreate by hand): deSEC token, Tailscale auth key, cloud vault master password,
  Hermes web UI password, FreeLLMAPI license/provider keys, LiteLLM master key + virtual keys,
  dev box SSH host key and public keys, gh credentials, `ENCRYPTION_KEY`/`LITELLM_SALT_KEY`,
  Multica secrets `MULTICA_*` and daemon tokens. Details in `lab-security-and-access`.
- Policy: one Docker network per group; bind mounts only (the only named volume is `portainer_data`);
  ports only loopback/tailnet; a service that talks to another group is added to both networks
  with `<other>: { external: true }`.

### Git registry access (host + workstation)

Set up so that pushes work in all four directions (details/matrix in `lab-agent-development`,
"Git push access"):

- **Gitea (origin)** — the VPS host pushes over loopback `http://127.0.0.1:8082` using
  `secrets/gitea_token` (one-off in the URL, never in `git remote`, masked). Agent containers use the
  shared gitconfig `insteadOf` → `http://gitea:3000`. The **desktop** pushes to Gitea over git-SSH on the
  Tailscale IP (`git@<TAILNET_IP>:admin/<repo>.git`, port 2221) using a desktop Gitea key
  (`ed25519.lab-gitea`) exposed as the `gitea-lab:` SSH alias; the desktop clone's `origin` points at
  `gitea-lab:admin/<repo>.git` (not the loopback URL, which the desktop can't reach).
- **GitHub (secondary `github` remote)** — register a **dedicated SSH key on the VPS host**:
  ```bash
  # on the VPS host user agent
  ssh-keygen -t ed25519 -N "" -C "vps-lab agent (<repo>)" -f ~/.ssh/github_vps
  cat ~/.ssh/github_vps.pub          # register from the workstation: gh ssh-key add <file> --title "vps-lab (agent) — <repo>"
  cat > ~/.ssh/config <<'EOF'
  Host github.com
      HostName github.com
      User git
      IdentityFile ~/.ssh/github_vps
      IdentitiesOnly yes
  EOF
  git remote set-url github git@github.com:dandymi/<repo>.git   # colon form, not slash
  ```
  `git push github main` then works with no token. Fallback (flaky, 401 under rapid-fire):
  `git push https://dandymi:$(cat /opt/arch/secrets/github_token)@github.com/dandymi/<repo>.git main`.
- **Desktop** — `~/.ssh/config` aliases `gitea-lab` (tailnet Gitea) and `github.com` (`ed25519.github`);
  clone remotes `origin`=gitea-lab, `github`=GitHub SSH. On a different VPS, redo the `github_vps` key +
  register it on GitHub; the tailnet IP in the `gitea-lab`/Gitea SSH hosts must match the new machine's IP.

## 4. Stack build order

Mandatory order: `common → infra → devel → agents → gateway → ade` (shared networks must exist).
For each stack: `.env` file 600, `docker compose config -q`, then `docker compose up -d`.

### 4.1 `common` — shared databases
- **dbpgsql** postgres:18, bind `100.89.99.65:5432`, data `./dbpgsql`, password via docker secret in `/run/secrets`.
- **dbmysql** mysql:8.4, bind `100.89.99.65:3306`, data `./mysql`, root pw in `.env` 600.
- Create the application DBs: `gitea`, `litellm`, `multica` (with dedicated roles) and the `roundcube` schema on mysql.

### 4.2 `infra` — front door and base services
- **caddy** (local build caddy:2 + caddy-dns/desec plugin), `network_mode: host`, `:4430`, Caddyfile +
  `.env` with `DESEC_TOKEN`; wildcard/apex certificates via deSEC DNS-01, ts.net via `get_certificate tailscale`.
- **portainer** 127.0.0.1:9443 (+ 8000 tailnet edge), volume `portainer_data`.
- **roundcube** 127.0.0.1:8083, schema on dbmysql, .env 600.
- **lab-index** apex static page `/opt/arch/infra/lab-index/index.html` mounted read-only at `/srv/lab-index`.
- Validate/reload: `docker exec caddy caddy validate --config /etc/caddy/Caddyfile` and
  `docker exec caddy caddy reload --config /etc/caddy/Caddyfile` (after Caddyfile changes; if replaced with
  `sed -i` restart `caddy` because of the inode change).

### 4.3 `devel` — development and orchestration
- **gitea** (gitea/gitea) 127.0.0.1:8082→3000, ssh `100.89.99.65:2221→22`, networks devel+common+agents,
  data `./gitea`, app.ini with ROOT_URL/SSH_*; default git registry.
- **dev** (`dev-box:local` from Dockerfile.dev), SSH `100.89.99.65:2222→22`, user `dev` uid 1000,
  home `./home:/home/dev`, `./workspace:/workspace` and `/home/dev/workspace`, `/opt/arch:/opt/arch`,
  `/var/run/docker.sock`, persistent host key `./sshd-keys:/etc/ssh/host-keys`; lab toolbox.
- **multica-db** (`pgvector/pgvector:pg17`, DB `multica`, user `multica`, data `./multica/pgdata`).
- **multica-backend** (`ghcr.io/multica-ai/multica-backend:latest`, `127.0.0.1:8080`, uploads `./multica/uploads`,
  networks devel+agents); env `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_ORIGIN`/`MULTICA_APP_URL` = app URL,
  `MULTICA_PUBLIC_URL` = API URL, `MULTICA_VCS_INTEGRATION_ENABLED=true` + `MULTICA_VCS_SECRET_KEY`,
  `ALLOW_SIGNUP=true`, loopback trusted proxies.
- **multica-web** (`ghcr.io/multica-ai/multica-web:latest`, `127.0.0.1:3000`, `REMOTE_API_URL=http://multica-backend:8080`).
- Secrets in `devel/.env`: `MULTICA_JWT_SECRET`, `MULTICA_DB_PASSWORD`, `MULTICA_VCS_SECRET`. Private ghcr images:
  login `docker login ghcr.io -u dandymi` with `/opt/arch/secrets/github_token`. See `lab-agent-workbench`.

### 4.4 `agents` — agents and LLM router
- **hermes** (`hermes-agent:local`): gateway + web UI 0.8.44 on 127.0.0.1:9120, ACP `hermes acp`, bind
  `./hermes:/home/agent/.hermes`, `./hermes-web-ui`; details: see `lab-agent-development`.
- **agent-opencode** (`opencode-agent:local` from sprisa/opencode + rsync/tool), 127.0.0.1:4096.
- **agent-pi** (`pi-agent:local`: pi-coding-agent + pi-web + pi-acp), 127.0.0.1:30141.
- **agent-codex** (`codex-agent:local`: codex CLI + codex-acp), no port, `sleep infinity`.
- **freellmapi** (`ghcr.io/tashfeenahmed/freellmapi`, 127.0.0.1:3040→3001, `./freellmapi/data`, `ENCRYPTION_KEY`).
- All: network `agents`, shared workspace in `/workspace`, `/run/git:ro`, env `FREELM_API_KEY` +
  `LITELLM_KEY_<AGENT>`, `GIT_CONFIG_GLOBAL=/run/git/gitconfig`. Multica daemon with automatic start
  via the entrypoint wrapper in compose: see `lab-agent-workbench`.
- Adjust hermes PATH: it includes `/home/agent/.hermes/hermes-agent/.hermes/bin`; don't use `sh -lc` in the
  wrappers (resets PATH).

### 4.5 `gateway` — LLM governance
- **litellm** (`ghcr.io/berriai/litellm:main-stable`, 127.0.0.1:3050→4000, networks gateway_gateway+common+agents),
  `config.yaml` with model_list + fallbacks, `.env` (MASTER_KEY, SALT_KEY, DATABASE_URL, FREELM_API_KEY),
  `keys.env` 600 with virtual keys per agent; DB `litellm` on dbpgsql. Details and models in `lab-llm-access`.

### 4.6 `ade` — interfaces/ADE
  **ade-paseo** 3022 (`PASEO_HOSTNAMES`, `PASEO_PASSWORD`); **ade-openchamber** 3023 (`OPENCHAMBER_UI_PASSWORD`).
  ade+agents network, shared workspace, `.env` 600. Details in `lab-agent-workbench`.

## 5. Caddy routes

Block `*.lab.danielemaraschi.it`: one `@name host <fqdn>` + `handle @name { reverse_proxy 127.0.0.1:<port> }`
per service (full list in `lab-network-frontdoor`). Apex `lab.danielemaraschi.it` → static page
(`root * /srv/lab-index; file_server`); fallback `respond "unknown" 404`. For `multica.lab`:
`/ws /ws/* /api/daemon/ws /health` → 8080 with `flush_interval -1`, the rest → 3000; `multica-api.lab` → 8080.
Validate, reload, verify with curl from the desktop.

## 6. Restore onto a new machine (existing data)

1. Phases 0–3 (host, Tailscale, DNS, `/opt/arch`, secrets).
2. `rsync -a` from the old one: `/opt/arch/secrets`, all `.env` files, `/opt/arch/infra/{caddy,roundcube,lab-index}`,
   `/opt/arch/devel/{gitea,workspace,multica}`, `/opt/arch/agents/{hermes,hermes-web-ui,opencode,pi,codex,freellmapi,hermes-multica}`,
   `/opt/arch/ade/*`, `/opt/arch/common` DB data (or dump/restore).
3. Consistent DB dumps before shutting down the old one: `pg_dump` of `gitea`, `litellm`, `multica`; `mysqldump` of `roundcube`.
4. Recreate `secrets/` with the same values (or files), then `docker compose up -d` in order common→infra→devel→agents→gateway→ade.
5. Update the deSEC records (`@` and `*`) with the new tailnet IP; verify certificates:
   `docker exec caddy caddy list-certificates`.
6. Run the verification checklist and redo the restore test. Agent configs use service names
   (`litellm:4000`, `freellmapi:3001`, `dbpgsql:5432`), so they don't change with the server.

## 7. End-of-bootstrap checklist

```bash
for d in infra common devel agents gateway ade; do (cd /opt/arch/$d && docker compose config -q && echo "$d ok"); done
docker ps --format '{{.Names}} {{.Status}}' | sort        # 21 containers
curl -sk -o /dev/null -w 'lab=%{http_code}\n' https://lab.danielemaraschi.it/
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
docker exec agent-opencode sh -c 'multica runtime list'
docker exec caddy caddy list-certificates
```

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] All six stacks pass `docker compose config -q` and `docker ps` shows the expected container count, all running.
- [AT2] Reachability verified from a peer: `curl -sk -o /dev/null -w '%{http_code}' https://lab.danielemaraschi.it/` is 200 and `multica-api.../health` is OK.
- [AT3] Tailscale+DNS verified: `dig +short A lab.danielemaraschi.it @ns1.desec.io` returns the tailnet IP and `getent hosts` resolves; `caddy list-certificates` shows valid certs.
- [AT4] Git registry access works in all four directions (desktop->Gitea via gitea-lab, desktop->GitHub, VPS->Gitea loopback, VPS->GitHub via github_vps SSH key).
