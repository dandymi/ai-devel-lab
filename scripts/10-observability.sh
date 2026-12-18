#!/bin/bash
# ============================================================================
# ai-devel-lab/scripts/10-observability.sh
# Deploy e gestione dello stack osservabilita':
#   prometheus, node-exporter, cadvisor, loki, alloy, grafana
#
# Uso: source .env && ./scripts/10-observability.sh [deploy|status|logs|restart|down]
# ============================================================================
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'
log_info()  { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

LAB_ROOT="${LAB_ROOT:-/opt/arch}"
PROJECT_PATH="${PROJECT_PATH:-$LAB_ROOT/devel/workspace/myrepos/ai-devel-lab}"
MONITORING_DIR="${MONITORING_DIR:-$LAB_ROOT/monitoring}"
TEMPLATES_SRC="$PROJECT_PATH/templates/stacks/observability"
ACTION="${1:-deploy}"

[ -d "$TEMPLATES_SRC" ] || { log_error "Template osservabilita' mancanti: $TEMPLATES_SRC"; exit 1; }

prepare_dir() {
    mkdir -p "$MONITORING_DIR/data/prometheus" "$MONITORING_DIR/data/loki" \
             "$MONITORING_DIR/data/grafana" "$MONITORING_DIR/data/alloy" \
             "$MONITORING_DIR/grafana"
    cp -a "$TEMPLATES_SRC/docker-compose.yml" "$TEMPLATES_SRC/prometheus.yml" \
          "$TEMPLATES_SRC/loki-config.yml" "$TEMPLATES_SRC/alloy.alloy" "$MONITORING_DIR/"
    cp -a "$TEMPLATES_SRC/grafana/provisioning" "$MONITORING_DIR/grafana/"
    if [ ! -f "$MONITORING_DIR/.env" ]; then
        ( umask 077; printf 'GF_SECURITY_ADMIN_PASSWORD=%s\n' "$(openssl rand -hex 16)" > "$MONITORING_DIR/.env" )
        log_info "Generata password admin Grafana in $MONITORING_DIR/.env (600)"
    fi
}

case "$ACTION" in
    deploy)
        prepare_dir
        cd "$MONITORING_DIR"
        docker compose up -d
        log_info "Stack osservabilita' avviato: Grafana http://127.0.0.1:3300 (grafana.\$DOMAIN), Prometheus :9090, Loki :3100"
        ;;
    status)
        cd "$MONITORING_DIR"
        docker compose ps
        for u in "http://127.0.0.1:9090/-/healthy" "http://127.0.0.1:3100/ready" \
                 "http://127.0.0.1:3300/api/health" "http://127.0.0.1:8088/healthz" \
                 "http://127.0.0.1:12345/-/ready"; do
            code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$u" || true)"
            printf '  %-42s %s\n' "$u" "$code"
        done
        ;;
    logs)
        cd "$MONITORING_DIR"; docker compose logs --tail=100 "${2:-}"
        ;;
    restart)
        cd "$MONITORING_DIR"; docker compose restart "${2:-}"
        ;;
    down)
        cd "$MONITORING_DIR"; docker compose down
        ;;
    *)
        log_error "Azione sconosciuta: $ACTION"
        echo "Usa: deploy|status|logs|restart|down"; exit 2 ;;
esac
