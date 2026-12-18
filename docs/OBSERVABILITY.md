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
Limiti RAM: prometheus 192m, node 48m, cadvisor 160m, loki 224m, alloy 160m, grafana 512m.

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

## Verifica rapida

```bash
curl -s http://127.0.0.1:9090/-/healthy           # Prometheus is Healthy.
curl -s http://127.0.0.1:3100/ready                # ready
curl -s http://127.0.0.1:8088/healthz              # ok
curl -s http://127.0.0.1:12345/-/ready             # Alloy ready
curl -s http://127.0.0.1:3300/api/health           # {"database":"ok",...}
curl -s https://grafana.lab.danielemaraschi.it/api/health
```

## Note operative

- Loki e Grafana girano con `user: 1000:1000` per scrivere nei bind mount dell'utente `agent`.
- `loki-config.yml` ha `reject_old_samples: false` per il primo backfill dei log storici;
  il compactor applica `retention_period: 72h`.
- Prometheus non ha Alertmanager (proposta futura); le soglie si possono aggiungere con regole
  in `prometheus.yml` + Alertmanager oppure con Grafana Alerting.
- Espandere: dashboards JSON in `templates/stacks/observability/grafana/provisioning/dashboards/`
  (poi `docker compose restart grafana`).
