---
name: lab-bootstrap
description: "Avviare o ricostruire da zero il lab AI DM su un VPS nuovo: host, Tailscale/DNS, /opt/arch, segreti, stack, verifica."
---

# Bootstrap / ricostruzione del lab da zero

Obiettivo: da VPS Ubuntu vuoto (o da ripristino su macchina nuova) a lab operativo. Dettaglio esteso:
`/opt/arch/ARCHITETTURA.md`; stato puntuale: `/opt/arch/INVENTARIO-VPS.md`.

## 0. Requisiti e host di base

- Ubuntu 24.04 LTS, x86_64, KVM, ≥2 vCPU (4 raccomandati), 8 GB RAM (16 raccomandati), SSD ≥100 GB
  (160 raccomandati), kernel 6.x, cgroup v2.
- Utente operativo `agent` (uid 1000) nel gruppo `docker`, senza sudo; stessa logica uid 1000 negli home dei container.
- Software host: `docker.io`, `docker-compose-v2`, `tailscale`, `ufw`, `git`, `curl`, `python3`.
- Porta 80 libera (riservata a futuro sito pubblico). SSH host sulla 22; dev box container sulla **2222**
  pubblicata solo sull'IP tailnet. Unica porta verso internet: 443 di tailscaled.
- Swap: `/swapfile` 2 GB (`pri=10`, in `/etc/fstab`), `vm.swappiness=10` in `/etc/sysctl.d/99-swap.conf`,
  **zswap** zstd pool 25%; questo kernel non ha zram (`CONFIG_ZRAM` assente). Persistenza zswap con
  `zswap-tune.service` che riapplica i parametri al boot. Comandi:
  ```bash
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf && sysctl --system
  swapon --show; cat /sys/module/zswap/parameters/{enabled,compressor}
  ```
- UFW: `default deny incoming`; consentire solo traffico in ingresso su `tailscale0` per eventuali servizi host
  (80, 3389, 8000, 8081, 9443). I publish Docker non passano da ufw: bind solo su 127.0.0.1 o IP tailnet.

## 1. Tailscale e front door

```bash
tailscale up --authkey=<KEY> --hostname=vps-ubuntu
tailscale serve --bg --tcp=443 tcp://127.0.0.1:4430   # tailscaled possiede la :443
```
- Caddy gira in network host su :4430 e fa terminazione TLS/SNI; non deve mai bindare :443.
- Se sull'host c'è Tuxee (systemd, PAM) deve avere HTTPS spento:
  `tuxee ports --https-port 0 --config /etc/tuxee/config.json` poi `systemctl restart tuxee` (altrimenti ruba la 443).
- `tailscale serve --bg --tcp=443 tcp://127.0.0.1:4430` va eseguito come root (o operator Tailscale impostato).

## 2. DNS (deSEC)

- Keliweb (zona padre `danielemaraschi.it`) delega `lab` → `ns1.desec.io`, `ns2.desec.org`.
- Zona deSEC `lab.danielemaraschi.it`: `@ A 100.89.99.65` e `* A 100.89.99.65` (TTL minimo 900 s).
  Su un server nuovo aggiornare l'IP tailnet. Propagazione delega Keliweb→deSEC: fino a 30–60 min;
  la propagazione del wildcard/certificati richiede `propagation_delay 16m` (TTL 900) nel blocco TLS DNS-01.
- Verifica: `dig +short A lab.danielemaraschi.it @ns1.desec.io` e da un peer `getent hosts lab.danielemaraschi.it`.

## 3. Struttura `/opt/arch` e segreti

```
/opt/arch/
├── ARCHITETTURA.md       # architettura completa / ricostruzione
├── INVENTARIO-VPS.md     # stato servizi, porte, URL, token, immagini
├── secrets/              # 600, file docker secrets e token
├── ufw/                  # snapshot regole
├── infra/                # caddy, portainer, roundcube, lab-index
├── common/               # dbpgsql, dbmysql
├── devel/                # gitea, dev box, workspace/, multica/
├── agents/               # hermes, opencode, pi, codex, freellmapi, hermes-multica
├── gateway/              # litellm
└── ade/                  # paseo, openchamber
```
- Segreti minimi: `secrets/dbpgsql_password`, `secrets/mysql_root_password` (600); token GitHub
  `secrets/github_token` (dandymi), `gh_nexi_token` (CO09064), `gitea_token`; `.env` per stack sempre 600.
- **Cosa non è nei file** (da ricreare a mano): token deSEC, auth key Tailscale, master password cassaforte cloud,
  password web UI Hermes, licenza/chiavi provider FreeLLMAPI, master key LiteLLM + chiavi virtuali,
  host key SSH del dev box e chiavi pubbliche, credenziali gh, `ENCRYPTION_KEY`/`LITELLM_SALT_KEY`,
  segreti Multica `MULTICA_*` e token dei daemon. Dettagli in `lab-security-and-access`.
- Policy: un network Docker per gruppo; solo bind mount (unico volume nominato `portainer_data`);
  porte solo loopback/tailnet; un servizio che parla con un altro gruppo si aggiunge a entrambe le reti
  con `<altra>: { external: true }`.

## 4. Ordine di costruzione degli stack

Ordine obbligato: `common → infra → devel → agents → gateway → ade` (le reti condivise devono esistere).
Per ogni stack: file `.env` 600, `docker compose config -q`, poi `docker compose up -d`.

### 4.1 `common` — database condivisi
- **dbpgsql** postgres:18, bind `100.89.99.65:5432`, dati `./dbpgsql`, password via docker secret in `/run/secrets`.
- **dbmysql** mysql:8.4, bind `100.89.99.65:3306`, dati `./mysql`, root pw in `.env` 600.
- Creare DB applicativi: `gitea`, `litellm`, `multica` (con ruoli dedicati) e schema `roundcube` su mysql.

### 4.2 `infra` — front door e servizi di base
- **caddy** (build locale caddy:2 + plugin caddy-dns/desec), `network_mode: host`, `:4430`, Caddyfile +
  `.env` con `DESEC_TOKEN`; certificati wildcard/apex via DNS-01 deSEC, ts.net via `get_certificate tailscale`.
- **portainer** 127.0.0.1:9443 (+ 8000 tailnet edge), volume `portainer_data`.
- **roundcube** 127.0.0.1:8083, schema su dbmysql, .env 600.
- **lab-index** pagina statica apex `/opt/arch/infra/lab-index/index.html` montata read-only in `/srv/lab-index`.
- Validare/ricaricare: `docker exec caddy caddy validate --config /etc/caddy/Caddyfile` e
  `docker exec caddy caddy reload --config /etc/caddy/Caddyfile` (dopo modifiche al Caddyfile; se sostituito con
  `sed -i` riavviare `caddy` per il cambio inode).

### 4.3 `devel` — sviluppo e orchestrazione
- **gitea** (gitea/gitea) 127.0.0.1:8082→3000, ssh `100.89.99.65:2221→22`, reti devel+common+agents,
  dati `./gitea`, app.ini con ROOT_URL/SSH_*; registry git di default.
- **dev** (`dev-box:local` da Dockerfile.dev), SSH `100.89.99.65:2222→22`, utente `dev` uid 1000,
  home `./home:/home/dev`, `./workspace:/workspace` e `/home/dev/workspace`, `/opt/arch:/opt/arch`,
  `/var/run/docker.sock`, host key persistente `./sshd-keys:/etc/ssh/host-keys`; toolbox del lab.
- **multica-db** (`pgvector/pgvector:pg17`, DB `multica`, utente `multica`, dati `./multica/pgdata`).
- **multica-backend** (`ghcr.io/multica-ai/multica-backend:latest`, `127.0.0.1:8080`, uploads `./multica/uploads`,
  reti devel+agents); env `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_ORIGIN`/`MULTICA_APP_URL` = app URL,
  `MULTICA_PUBLIC_URL` = API URL, `MULTICA_VCS_INTEGRATION_ENABLED=true` + `MULTICA_VCS_SECRET_KEY`,
  `ALLOW_SIGNUP=true`, trusted proxies loopback.
- **multica-web** (`ghcr.io/multica-ai/multica-web:latest`, `127.0.0.1:3000`, `REMOTE_API_URL=http://multica-backend:8080`).
- Segreti in `devel/.env`: `MULTICA_JWT_SECRET`, `MULTICA_DB_PASSWORD`, `MULTICA_VCS_SECRET`. Immagini ghcr private:
  login `docker login ghcr.io -u dandymi` con `/opt/arch/secrets/github_token`. Vedi `lab-agent-workbench`.

### 4.4 `agents` — agenti e router LLM
- **hermes** (`hermes-agent:local`): gateway + web UI 0.8.44 su 127.0.0.1:9120, ACP `hermes acp`, bind
  `./hermes:/home/agent/.hermes`, `./hermes-web-ui`; dettagli: vedi `lab-agent-development`.
- **agent-opencode** (`opencode-agent:local` da sprisa/opencode + rsync/tool), 127.0.0.1:4096.
- **agent-pi** (`pi-agent:local`: pi-coding-agent + pi-web + pi-acp), 127.0.0.1:30141.
- **agent-codex** (`codex-agent:local`: codex CLI + codex-acp), nessuna porta, `sleep infinity`.
- **freellmapi** (`ghcr.io/tashfeenahmed/freellmapi`, 127.0.0.1:3040→3001, `./freellmapi/data`, `ENCRYPTION_KEY`).
- Tutti: rete `agents`, workspace condiviso in `/workspace`, `/run/git:ro`, env `FREELM_API_KEY` +
  `LITELLM_KEY_<AGENTE>`, `GIT_CONFIG_GLOBAL=/run/git/gitconfig`. Daemon Multica con partenza automatica
  via wrapper entrypoint in compose: vedi `lab-agent-workbench`.
- Adattare il PATH di hermes: include `/home/agent/.hermes/hermes-agent/.hermes/bin`; non usare `sh -lc` nei
  wrapper (resetta il PATH).

### 4.5 `gateway` — governance LLM
- **litellm** (`ghcr.io/berriai/litellm:main-stable`, 127.0.0.1:3050→4000, reti gateway_gateway+common+agents),
  `config.yaml` con model_list + fallbacks, `.env` (MASTER_KEY, SALT_KEY, DATABASE_URL, FREELM_API_KEY),
  `keys.env` 600 con chiavi virtuali per agente; DB `litellm` su dbpgsql. Dettagli e modelli in `lab-llm-access`.

### 4.6 `ade` — interfacce/ADE
  **ade-paseo** 3022 (`PASEO_HOSTNAMES`, `PASEO_PASSWORD`); **ade-openchamber** 3023 (`OPENCHAMBER_UI_PASSWORD`).
  Rete ade+agents, workspace condiviso, `.env` 600. Dettagli in `lab-agent-workbench`.

## 5. Route Caddy

Blocco `*.lab.danielemaraschi.it`: un `@nome host <fqdn>` + `handle @nome { reverse_proxy 127.0.0.1:<porta> }`
per ogni servizio (elenco completo in `lab-network-frontdoor`). Apex `lab.danielemaraschi.it` → pagina statica
(`root * /srv/lab-index; file_server`); fallback `respond "sconosciuto" 404`. Per `multica.lab`:
`/ws /ws/* /api/daemon/ws /health` → 8080 con `flush_interval -1`, il resto → 3000; `multica-api.lab` → 8080.
Validare, ricaricare, verificare con curl dal desktop.

## 6. Ripristino su macchina nuova (dati esistenti)

1. Fasi 0–3 (host, Tailscale, DNS, `/opt/arch`, segreti).
2. `rsync -a` da vecchio: `/opt/arch/secrets`, tutti i `.env`, `/opt/arch/infra/{caddy,roundcube,lab-index}`,
   `/opt/arch/devel/{gitea,workspace,multica}`, `/opt/arch/agents/{hermes,hermes-web-ui,opencode,pi,codex,freellmapi,hermes-multica}`,
   `/opt/arch/ade/*`, `/opt/arch/common` dati DB (oppure dump/restore).
3. Dump DB coerenti prima di spegnere il vecchio: `pg_dump` di `gitea`, `litellm`, `multica`; `mysqldump` di `roundcube`.
4. Ricreare `secrets/` con gli stessi valori (o i file), poi `docker compose up -d` nell'ordine common→infra→devel→agents→gateway→ade.
5. Aggiornare record deSEC (`@` e `*`) col nuovo IP tailnet; verificare certificati:
   `docker exec caddy caddy list-certificates`.
6. Eseguire la checklist di verifica e rifare il test di ripristino. I config degli agenti usano nomi servizio
   (`litellm:4000`, `freellmapi:3001`, `dbpgsql:5432`), quindi non cambiano con il server.

## 7. Checklist di fine bootstrap

```bash
for d in infra common devel agents gateway ade; do (cd /opt/arch/$d && docker compose config -q && echo "$d ok"); done
docker ps --format '{{.Names}} {{.Status}}' | sort        # 21 container
curl -sk -o /dev/null -w 'lab=%{http_code}\n' https://lab.danielemaraschi.it/
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
docker exec agent-opencode sh -c 'multica runtime list'
docker exec caddy caddy list-certificates
```
