#!/bin/bash
# ============================================================================
# ai-devel-lab/scripts/11-ci-runner.sh
# Deploy and manage the Gitea Actions runner (act_runner) — "ci" stack.
#
# Usage: source .env && ./scripts/11-ci-runner.sh [deploy|status|logs|restart|down]
#
# Requires: gitea stack reachable (http://gitea:3000 from the devel network),
# Gitea token in $SECRETS_PATH/gitea_token, local API http://127.0.0.1:8082.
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

[ -d "$TEMPLATES_SRC" ] || { log_error "Missing runner templates: $TEMPLATES_SRC"; exit 1; }

prepare_dir() {
    mkdir -p "$CI_DIR/data"
    cp -a "$TEMPLATES_SRC/docker-compose.yml" "$TEMPLATES_SRC/config.yaml" "$CI_DIR/"
    if [ ! -f "$CI_DIR/.env" ]; then
        [ -f "$GITEA_TOKEN_FILE" ] || { log_error "Missing Gitea token: $GITEA_TOKEN_FILE"; exit 1; }
        local gt
        gt="$(cat "$GITEA_TOKEN_FILE")"
        local tok
        tok="$(curl -s -X POST -H "Authorization: token $gt" \
               "$GITEA_API/api/v1/user/actions/runners/registration-token" \
               | python3 -c 'import sys,json; print(json.load(sys.stdin).get("token",""))')"
        [ -n "$tok" ] || { log_error "Cannot get the registration token from Gitea"; exit 1; }
        ( umask 077
          printf 'GITEA_INSTANCE_URL=http://gitea:3000\nGITEA_RUNNER_NAME=%s\nGITEA_RUNNER_LABELS=%s\nGITEA_RUNNER_REGISTRATION_TOKEN=%s\n' \
            "$RUNNER_NAME" "$RUNNER_LABELS" "$tok" > "$CI_DIR/.env" )
        log_info "Runner registered: $RUNNER_NAME ($RUNNER_LABELS) — secrets in $CI_DIR/.env (600)"
    fi
}

case "$ACTION" in
    deploy)
        prepare_dir
        cd "$CI_DIR"
        docker compose up -d
        log_info "Gitea Actions runner started (ci stack). Verify: docker logs act-runner"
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
        log_error "Unknown action: $ACTION"
        echo "Use: deploy|status|logs|restart|down"; exit 2 ;;
esac
