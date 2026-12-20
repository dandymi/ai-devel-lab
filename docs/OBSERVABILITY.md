# Osservabilità: metriche, log e dashboard

Stack **`monitoring`** (`/opt/arch/monitoring`), generato da
`templates/stacks/observability/` con lo script `scripts/10-observability.sh`:
Prometheus + Grafana + Loki + Alloy + node-exporter + cAdvisor.

## Perché questi tool

| Esigenza | Scelta | Alternativa | Perché |
|---|---|---|---|
| Metriche | **Prometheus** + node-exporter + cAdvisor | VictoriaMetrics, Zabbix | standard de-facto, leggero (~50 MB RAM), scrape pull |
| Dashboard | **Grafana** | Kibana, Uptime Kuma | unico pannello per metriche **e** log; provisioning da file |
| Log | **Loki** + **Alloy** | Elasticsearch/Kibana (ELK), Graylog | Loki indicizza solo le label: ~1/10 delle risorse di ES; Alloy legge i log docker via socket |
| Uptime | (proposta) Uptime Kuma | — | non incluso: watch HTTP/TCP + alert, ~100 MB |

Elasticsearch + Kibana (o OpenSearch) restano validi per ricerca full-text spinta, ma su questo
VPS (2 vCPU, 8 GB di cui 1,5 liberi, disco 90% pieno) un cluster ES non sta in piedi.
Jenkins (JVM, ~1 GB) e GitLab CE (≥ 4 GB RAM, ~10 GB disco) sono stati scartati per lo stesso motivo.

## Servizi e porte

| Servizio | Container | Bind host | Note |
|---|---|---|---|
| Prometheus | `prometheus` | `127.0.0.1:9090` | retention 7d / 1GB, `--web.enable-lifecycle` |
| node-exporter | `node-exporter` | `127.0.0.1:9100` | metriche host (CPU, RAM, disco, rete) |
| cAdvisor | `cadvisor` | `127.0.0.1:8088` | metriche di **tutti** i container Docker dell'host |
| Loki | `loki` | `127.0.0.1:3100` | log, retention 72h, storage filesystem `./data/loki` |
| Alloy | `alloy` | `127.0.0.1:12345` | tail dei log docker → push verso Loki |
| Grafana | `grafana` | `127.0.0.1:3300` | UI: `https://grafana.lab.danielemaraschi.it` (Caddy → 3300) |

Rete docker: `monitoring` (interna). Dati in bind mount `./data/<servizio>`.
Limiti RAM: prometheus 192m, node 48m, cadvisor 384m, loki 224m, alloy 160m, grafana 512m.
cAdvisor gira con `--docker_only=true`, `--housekeeping_interval=15s` e `--disable_metrics=disk,diskIO`
(metriche solo dei container Docker, scan meno frequente, niente disco container: il disco host lo dà
node-exporter): con il limite di 160m veniva OOM-killato in loop dopo il reboot.

UI pubblicate via Caddy (wildcard `*.lab.danielemaraschi.it`; raggiungibili dalla rete privata del lab — tailnet con `NETWORK_MODE=tailscale`, oppure secondo il proprio accesso con `NETWORK_MODE=direct`):

| UI | URL | A cosa serve |
|---|---|---|
| Grafana | `https://grafana.lab.danielemaraschi.it` | dashboard, Explore Prometheus+Loki, alerting |
| Prometheus | `https://prometheus.lab.danielemaraschi.it` | query browser, `/targets`, `/alerts`, `/config` |
| Alloy | `https://alloy.lab.danielemaraschi.it` | debug dei componenti di raccolta (stato, target) |
| Loki | — | nessuna UI propria: Grafana Explore, `logcli` o API `/loki/api/v1/*` |

## Segreti

- `GF_SECURITY_ADMIN_PASSWORD` in `/opt/arch/monitoring/.env` (600), generata al primo deploy.
  Utente Grafana: `admin`.
- Nessuna altra credenziale: Loki è interno alla rete dello stack.

## Comandi

```bash
# deploy (copia i template, genera .env se manca, docker compose up -d)
./bin/ai-devel-lab run 10 deploy      # oppure ./scripts/10-observability.sh deploy
./scripts/10-observability.sh status
./scripts/10-observability.sh logs grafana
./scripts/10-observability.sh restart loki
./scripts/10-observability.sh down
```

Via CLI a moduli: `ai-devel-lab module observability status|apply` (priorità 95, dipende da `configure`).

## Integrazione con il resto dell'architettura

- **Prometheus** scrapa `prometheus`, `node-exporter:9100`, `cadvisor:8080`, `loki:3100` (target tutti `up`).
- **cAdvisor** legge il docker dell'host: metriche di tutti i container del lab (gitea, litellm, hermes,
  agenti, ade, …) senza toccarli.
- **Alloy** monta `/var/run/docker.sock` in sola lettura e raccoglie stdout/stderr di tutti i container
  con label `container`, `service_name`, `stream` (verificato con `GET /loki/api/v1/labels`).
- **Grafana** ha i due datasource già provisionati (`Prometheus` default, `Loki`) e directory dashboard
  `Lab` provisionata (`grafana/provisioning/`).
- **Caddy** pubblica Grafana su `grafana.lab.danielemaraschi.it` (route aggiunta a `/opt/arch/infra/Caddyfile`,
  reload a caldo).

## Uso pratico

### Accesso a Grafana

- URL: `https://grafana.lab.danielemaraschi.it` (rete privata del lab), utente `admin`.
- Password: la trovi sul VPS in `/opt/arch/monitoring/.env` (`GF_SECURITY_ADMIN_PASSWORD`), file 600.
  Da qui: `ssh -i ~/.ssh/ed25519.hostinger.agent agent@100.89.99.65 'grep GF_SECURITY_ADMIN_PASSWORD /opt/arch/monitoring/.env'`
  (non incollarla in chat/log).
- **Explore** (icona bussola): scegli datasource `Prometheus` o `Loki` e scrivi una query.

### Query di esempio — Prometheus (PromQL)

| Query | Cosa mostra |
|---|---|
| `up` | stato degli scrape (tutti devono essere `1`) |
| `node_memory_MemAvailable_bytes / 1024 / 1024` | RAM libera dell'host in MB |
| `node_filesystem_avail_bytes{mountpoint="/"} / 1024 / 1024 / 1024` | GB liberi su `/` |
| `sum by (name) (container_memory_working_set_bytes{name!=""}) / 1024 / 1024` | RAM per container (cAdvisor) |
| `sum by (name) (rate(container_cpu_usage_seconds_total{name!=""}[5m]))` | CPU per container |
| `rate(node_network_receive_bytes_total{device!="lo"}[5m])` | traffico di rete in ingresso |

Da terminale: `curl -s 'http://127.0.0.1:9090/api/v1/query?query=up'` (sul VPS) oppure via tunnel
`ssh -L 9090:127.0.0.1:9090 agent@100.89.99.65` e poi `http://localhost:9090` nel browser.

### Query di esempio — Loki (LogQL)

| Query | Cosa cerca |
|---|---|
| `{container="caddy"}` | ultimi log di Caddy |
| `{container=~"gitea|act-runner"}` | log di Gitea e del runner CI |
| `{container=~".+"} |= "error"` | righe con "error" in tutti i container |
| `{container="prometheus"} |~ "(?i)error"` | filtro regex case-insensitive |
| `sum by (container) (count_over_time({container=~".+"}[1h]))` | volume log per container nell'ultima ora |

Da terminale (sul VPS):
`curl -sG http://127.0.0.1:3100/loki/api/v1/query_range --data-urlencode 'query={container="caddy"}' --data-urlencode limit=5`.

### Dashboard e alerting

Dashboard JSON già provisionate (folder **Lab**, file in
`templates/stacks/observability/grafana/provisioning/dashboards/` → `/opt/arch/monitoring/grafana/provisioning/dashboards/`,
caricate da Grafana all'avvio o entro 30 s dalla modifica):

| UID | Titolo | Contenuto |
|---|---|---|
| `lab-host` | Lab · Host (node-exporter) | CPU %, RAM %, disco / libero, load, CPU per modo, memoria, rete in/out, disco I/O |
| `lab-containers` | Lab · Container (cAdvisor) | container attivi, RAM/CPU totali, top 10 RAM e CPU per container, bargauge RAM, rete per container, errori log 5m |
| `lab-logs` | Lab · Log (Loki) | righe log e errori 5m, container con log, volume per container, pannello log con filtri variabili `Container` e `Filtro testo` |

Esempi di dashboard pronte da importare (grafana.com): 1860 (Node Exporter Full), 14282 (cAdvisor).

- Nuova dashboard: Grafana → Dashboards → New; per versionarla salva il JSON in
  `templates/stacks/observability/grafana/provisioning/dashboards/` e `docker compose restart grafana`
  (o copia in `/opt/arch/monitoring/grafana/provisioning/dashboards/`).
- Alerting: Grafana → Alerting → Contact points (es. webhook/e-mail) + Alert rules sulle query qui sopra;
  in alternativa Alertmanager Prometheus (non installato).
- Aggiungere un target a Prometheus: modifica `prometheus.yml` (in `/opt/arch/monitoring/` e nel template),
  poi `docker compose restart prometheus`.

## Verifica rapida

```bash
curl -s http://127.0.0.1:9090/-/healthy           # Prometheus is Healthy.
curl -s http://127.0.0.1:3100/ready                # ready
curl -s http://127.0.0.1:8088/healthz              # ok
curl -s http://127.0.0.1:12345/-/ready             # Alloy ready
curl -s http://127.0.0.1:3300/api/health           # {"database":"ok",...}
curl -s https://grafana.lab.danielemaraschi.it/api/health
curl -s -o /dev/null -w '%{http_code}\n' https://prometheus.lab.danielemaraschi.it/query   # 200 (via Caddy)
curl -s -o /dev/null -w '%{http_code}\n' https://alloy.lab.danielemaraschi.it/            # 200 (via Caddy)
```

## Note operative

- Loki e Grafana girano con `user: 1000:1000` per scrivere nei bind mount dell'utente `agent`.
- `loki-config.yml` ha `reject_old_samples: false` per il primo backfill dei log storici;
  il compactor applica `retention_period: 72h`.
- Prometheus non ha Alertmanager (proposta futura); le soglie si possono aggiungere con regole
  in `prometheus.yml` + Alertmanager oppure con Grafana Alerting.
- Espandere: dashboards JSON in `templates/stacks/observability/grafana/provisioning/dashboards/`
  (poi `docker compose restart grafana`).
