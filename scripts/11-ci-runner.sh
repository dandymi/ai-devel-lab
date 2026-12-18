#!/bin/bash
# ============================================================================
# ai-devel-lab/scripts/11-ci-runner.sh
# Deploy e gestione del runner Gitea Actions (act_runner) — stack «ci».
#
# Uso: source .env && ./scripts/11-ci-runner.sh [deploy|status|logs|restart|down]
#
# Richiede: stack gitea raggiungibile (http://gitea:3000 dalla rete devel),
# token Gitea in $SECRETS_PATH/gitea_token, API locale http://127.0.0.1:8082.
# ============================================================================
set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'
log_info()  { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

LAB_ROOT="${LAB_ROOT:-/opt/arch}"
PROJECT_PATH="${PROJECT_PATH:-$LAB_ROOT/devel/workspace/myrepos/ai-devel-lab}"
CI_DIR="${CI_DIR:-$LAB_ROOT/ci}"
SECRETS_PATH="${SECRETS_PATH:-$LAB_ROOT/secrets}"
GITEA_API="${GITEA_API:-http://127.0.0.1:8082}"
GITEA_TOKEN_FILE="${GITEA_TOKEN_FILE:-$SECRETS_PATH/gitea_token}"
RUNNER_NAME="${RUNNER_NAME:-lab-runner}"
RUNNER_LABELS="${RUNNER_LABELS:-ubuntu-latest:docker://node:20-bookworm}"
TEMPLATES_SRC="$PROJECT_PATH/templates/stacks/gitea-runner"
ACTION="${1:-deploy}"

[ -d "$TEMPLATES_SRC" ] || { log_error "Template runner mancanti: $TEMPLATES_SRC"; exit 1; }

prepare_dir() {
    mkdir -p "$CI_DIR/data"
    cp -a "$TEMPLATES_SRC/docker-compose.yml" "$TEMPLATES_SRC/config.yaml" "$CI_DIR/"
    if [ ! -f "$CI_DIR/.env" ]; then
        [ -f "$GITEA_TOKEN_FILE" ] || { log_error "Token Gitea mancante: $GITEA_TOKEN_FILE"; exit 1; }
        local gt
        gt="$(cat "$GITEA_TOKEN_FILE")"
        local tok
        tok="$(curl -s -X POST -H "Authorization: token $gt" \
               "$GITEA_API/api/v1/user/actions/runners/registration-token" \
               | python3 -c 'import sys,json; print(json.load(sys.stdin).get("token",""))')"
        [ -n "$tok" ] || { log_error "Impossibile ottenere il registration token da Gitea"; exit 1; }
        ( umask 077
          printf 'GITEA_INSTANCE_URL=http://gitea:3000\nGITEA_RUNNER_NAME=%s\nGITEA_RUNNER_LABELS=%s\nGITEA_RUNNER_REGISTRATION_TOKEN=%s\n' \
            "$RUNNER_NAME" "$RUNNER_LABELS" "$tok" > "$CI_DIR/.env" )
        log_info "Runner registrato: $RUNNER_NAME ($RUNNER_LABELS) — segreti in $CI_DIR/.env (600)"
    fi
}

case "$ACTION" in
    deploy)
        prepare_dir
        cd "$CI_DIR"
        docker compose up -d
        log_info "Runner Gitea Actions avviato (stack ci). Verifica: docker logs act-runner"
        ;;
    status)
        cd "$CI_DIR"; docker compose ps
        if [ -f "$GITEA_TOKEN_FILE" ]; then
            gt="$(cat "$GITEA_TOKEN_FILE")"
            curl -s -H "Authorization: token $gt" "$GITEA_API/api/v1/user/actions/runners" \
              | python3 -c 'import sys,json; d=json.load(sys.stdin); rs=d.get("runners") if isinstance(d,dict) else d; [print("  runner:", r.get("name"), r.get("status"), [l.get("name") for l in r.get("labels",[])]) for r in (rs or [])]' || true
        fi
        ;;
    logs)
        cd "$CI_DIR"; docker compose logs --tail=100 "${2:-}"
        ;;
    restart)
        cd "$CI_DIR"; docker compose restart
        ;;
    down)
        cd "$CI_DIR"; docker compose down
        ;;
    *)
        log_error "Azione sconosciuta: $ACTION"
        echo "Usa: deploy|status|logs|restart|down"; exit 2 ;;
esac
