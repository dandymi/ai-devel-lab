# Observability: metrics, logs and dashboards

Stack **`monitoring`** (`/opt/arch/monitoring`), generated from
`templates/stacks/observability/` by the script `scripts/10-observability.sh`:
Prometheus + Grafana + Loki + Alloy + node-exporter + cAdvisor.

## Why these tools

| Need | Choice | Alternative | Why |
|---|---|---|---|
| Metrics | **Prometheus** + node-exporter + cAdvisor | VictoriaMetrics, Zabbix | de-facto standard, lightweight (~50 MB RAM), pull scrape |
| Dashboards | **Grafana** | Kibana, Uptime Kuma | single panel for metrics **and** logs; provisioned from files |
| Logs | **Loki** + **Alloy** | Elasticsearch/Kibana (ELK), Graylog | Loki indexes only labels: ~1/10 of ES resources; Alloy reads docker logs via socket |
| Uptime | (proposal) Uptime Kuma | — | not included: HTTP/TCP watch + alerts, ~100 MB |

Elasticsearch + Kibana (or OpenSearch) remain valid for heavy full-text search, but on this
VPS (2 vCPU, 8 GB of which 1.5 free, disk 90% full) an ES cluster will not stand up.
Jenkins (JVM, ~1 GB) and GitLab CE (≥ 4 GB RAM, ~10 GB disk) were discarded for the same reason.

## Services and ports

| Service | Container | Host bind | Notes |
|---|---|---|---|
| Prometheus | `prometheus` | `127.0.0.1:9090` | retention 7d / 1GB, `--web.enable-lifecycle` |
| node-exporter | `node-exporter` | `127.0.0.1:9100` | host metrics (CPU, RAM, disk, network) |
| cAdvisor | `cadvisor` | `127.0.0.1:8088` | metrics of **all** Docker containers on the host |
| Loki | `loki` | `127.0.0.1:3100` | logs, retention 72h, filesystem storage `./data/loki` |
| Alloy | `alloy` | `127.0.0.1:12345` | tail of docker logs → push to Loki |
| Grafana | `grafana` | `127.0.0.1:3300` | UI: `https://grafana.lab.danielemaraschi.it` (Caddy → 3300) |

Docker network: `monitoring` (internal). Data in bind mount `./data/<service>`.
RAM limits: prometheus 192m, node 48m, cadvisor 384m, loki 224m, alloy 160m, grafana 512m.
cAdvisor runs with `--docker_only=true`, `--housekeeping_interval=15s` and `--disable_metrics=disk,diskIO`
(Docker container metrics only, less frequent scan, no container disk: host disk is provided by
node-exporter): with the 160m limit it was OOM-killed in a loop after the reboot.

UIs published via Caddy (wildcard `*.lab.danielemaraschi.it`; reachable from the lab's private network — tailnet with `NETWORK_MODE=tailscale`, or according to your own access with `NETWORK_MODE=direct`):

| UI | URL | What it is for |
|---|---|---|
| Grafana | `https://grafana.lab.danielemaraschi.it` | dashboards, Explore Prometheus+Loki, alerting |
| Prometheus | `https://prometheus.lab.danielemaraschi.it` | query browser, `/targets`, `/alerts`, `/config` |
| Alloy | `https://alloy.lab.danielemaraschi.it` | debug of the collection components (state, targets) |
| Loki | — | no UI of its own: Grafana Explore, `logcli` or `/loki/api/v1/*` API |

## Secrets

- `GF_SECURITY_ADMIN_PASSWORD` in `/opt/arch/monitoring/.env` (600), generated at first deploy.
  Grafana user: `admin`.
- No other credentials: Loki is internal to the stack network.

## Commands

```bash
# deploy (copies the templates, generates .env if missing, docker compose up -d)
./bin/ai-devel-lab run 10 deploy      # or ./scripts/10-observability.sh deploy
./scripts/10-observability.sh status
./scripts/10-observability.sh logs grafana
./scripts/10-observability.sh restart loki
./scripts/10-observability.sh down
```

Via module CLI: `ai-devel-lab module observability status|apply` (priority 95, depends on `configure`).

## Integration with the rest of the architecture

- **Prometheus** scrapes `prometheus`, `node-exporter:9100`, `cadvisor:8080`, `loki:3100` (all targets `up`).
- **cAdvisor** reads the host docker: metrics of all lab containers (gitea, litellm, hermes,
  agents, ade, …) without touching them.
- **Alloy** mounts `/var/run/docker.sock` read-only and collects stdout/stderr of all containers
  with labels `container`, `service_name`, `stream` (verified with `GET /loki/api/v1/labels`).
- **Grafana** has the two datasources already provisioned (`Prometheus` default, `Loki`) and the `Lab`
  dashboard directory provisioned (`grafana/provisioning/`).
- **Caddy** publishes Grafana on `grafana.lab.danielemaraschi.it` (route added to `/opt/arch/infra/Caddyfile`,
  hot reload).

## Practical usage

### Accessing Grafana

- URL: `https://grafana.lab.danielemaraschi.it` (lab private network), user `admin`.
- Password: find it on the VPS in `/opt/arch/monitoring/.env` (`GF_SECURITY_ADMIN_PASSWORD`), file 600.
  From here: `ssh -i ~/.ssh/ed25519.hostinger.agent agent@100.89.99.65 'grep GF_SECURITY_ADMIN_PASSWORD /opt/arch/monitoring/.env'`
  (do not paste it into chat/logs).
- **Explore** (compass icon): choose the `Prometheus` or `Loki` datasource and write a query.

### Example queries — Prometheus (PromQL)

| Query | What it shows |
|---|---|
| `up` | scrape state (all must be `1`) |
| `node_memory_MemAvailable_bytes / 1024 / 1024` | free host RAM in MB |
| `node_filesystem_avail_bytes{mountpoint="/"} / 1024 / 1024 / 1024` | free GB on `/` |
| `sum by (name) (container_memory_working_set_bytes{name!=""}) / 1024 / 1024` | RAM per container (cAdvisor) |
| `sum by (name) (rate(container_cpu_usage_seconds_total{name!=""}[5m]))` | CPU per container |
| `rate(node_network_receive_bytes_total{device!="lo"}[5m])` | inbound network traffic |

From a terminal: `curl -s 'http://127.0.0.1:9090/api/v1/query?query=up'` (on the VPS) or via tunnel
`ssh -L 9090:127.0.0.1:9090 agent@100.89.99.65` and then `http://localhost:9090` in the browser.

### Example queries — Loki (LogQL)

| Query | What it looks for |
|---|---|
| `{container="caddy"}` | latest Caddy logs |
| `{container=~"gitea|act-runner"}` | Gitea and CI runner logs |
| `{container=~".+"} |= "error"` | lines with "error" in all containers |
| `{container="prometheus"} |~ "(?i)error"` | case-insensitive regex filter |
| `sum by (container) (count_over_time({container=~".+"}[1h]))` | log volume per container in the last hour |

From a terminal (on the VPS):
`curl -sG http://127.0.0.1:3100/loki/api/v1/query_range --data-urlencode 'query={container="caddy"}' --data-urlencode limit=5`.

### Dashboards and alerting

Dashboard JSON already provisioned (folder **Lab**, files in
`templates/stacks/observability/grafana/provisioning/dashboards/` → `/opt/arch/monitoring/grafana/provisioning/dashboards/`,
loaded by Grafana at startup or within 30 s of a change):

| UID | Title | Contents |
|---|---|---|
| `lab-host` | Lab · Host (node-exporter) | CPU %, RAM %, disk / free, load, CPU by mode, memory, network in/out, disk I/O |
| `lab-containers` | Lab · Container (cAdvisor) | active containers, total RAM/CPU, top 10 RAM and CPU by container, RAM bargauge, network by container, log errors 5m |
| `lab-logs` | Lab · Log (Loki) | log lines and errors 5m, containers with logs, volume by container, log panel with `Container` and `Text filter` template variables |

Ready-to-import example dashboards (grafana.com): 1860 (Node Exporter Full), 14282 (cAdvisor).

- New dashboard: Grafana → Dashboards → New; to version it, save the JSON in
  `templates/stacks/observability/grafana/provisioning/dashboards/` and `docker compose restart grafana`
  (or copy it to `/opt/arch/monitoring/grafana/provisioning/dashboards/`).
- Alerting: Grafana → Alerting → Contact points (e.g. webhook/e-mail) + Alert rules on the queries above;
  alternatively Prometheus Alertmanager (not installed).
- Adding a target to Prometheus: edit `prometheus.yml` (in `/opt/arch/monitoring/` and in the template),
  then `docker compose restart prometheus`.

## Quick verification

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

## Operational notes

- Loki and Grafana run with `user: 1000:1000` to write to the `agent` user's bind mounts.
- `loki-config.yml` has `reject_old_samples: false` for the first backfill of historical logs;
  the compactor applies `retention_period: 72h`.
- Prometheus has no Alertmanager (future proposal); thresholds can be added with rules
  in `prometheus.yml` + Alertmanager or with Grafana Alerting.
- Expanding: dashboard JSON in `templates/stacks/observability/grafana/provisioning/dashboards/`
  (then `docker compose restart grafana`).
