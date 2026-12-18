#!/bin/bash
# ============================================================================
# ai-devel-lab/script/04-aggiornamenti.sh
# Aggiornamento componenti dell'ambiente
# ============================================================================
# 
# Uso: source .env && ./scripts/04-aggiornamenti.sh
# 
# Aggiorna:
# - Immagini Docker
# - Tool nel dev box
# - Configurazioni
# - Knowledge sync
# ============================================================================

set -euo pipefail

# Colori output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Parametri
LAB_ROOT="${LAB_ROOT:-/opt/arch}"
PROJECT_PATH="${PROJECT_PATH:-$LAB_ROOT/devel/workspace/myrepos/ai-devel-lab}"
MONITORING_DIR="${MONITORING_DIR:-$LAB_ROOT/monitoring}"
CI_DIR="${CI_DIR:-$LAB_ROOT/ci}"
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"

check_env() {
    local required_vars=("PROJECT_PATH" "DOMAIN")
    local missing=()
    
    for var in "${required_vars[@]}"; do
        if [[ -z "${!var:-}" ]]; then
            missing+=("$var")
        fi
    done
    
    if [[ ${#missing[@]} -gt 0 ]]; then
        log_error "Variabili mancanti in .env: ${missing[*]}"
        exit 1
    fi
}

# Aggiorna immagini Docker
update_docker_images() {
    log_info "Aggiornamento immagini Docker..."
    
    cd "$PROJECT_PATH"
    
    # Pull ultime versioni
    docker compose pull
    
    # Restart containers
    docker compose up -d --remove-orphans
    
    log_info "Immagini Docker aggiornate"
}

# Aggiorna stack aggiuntivi (osservabilita, ci)
update_extra_stacks() {
    local dir name
    for dir in "$MONITORING_DIR" "$CI_DIR"; do
        [ -f "$dir/docker-compose.yml" ] || continue
        name="$(basename "$dir")"
        log_info "Aggiornamento stack $name..."
        if ( cd "$dir" && docker compose pull && docker compose up -d --remove-orphans ); then
            log_info "Stack $name aggiornato"
        else
            log_warn "Aggiornamento stack $name fallito"
        fi
    done
}

# Aggiorna tool nel dev box
update_dev_tools() {
    log_info "Aggiornamento tool dev box..."
    
    # Esegui dentro il container dev
    docker exec -it "$DEV_BOX_NAME" bash -c '
        echo "Aggiornando tool di sviluppo..."
        
        # Python tools
        pip install --upgrade pip uv 2>/dev/null || true
        uv pip install --upgrade black mypy ruff 2>/dev/null || true
        
        # Node tools
        npm update -g npm typescript 2>/dev/null || true
        npm update -g @anthropics/claude-cli 2>/dev/null || true
        
        # System update
        apt-get update -qq && apt-get upgrade -y -qq 2>/dev/null || true
        
        echo "Tool aggiornati"
    '
    
    log_info "Tool dev box aggiornati"
}

# Aggiorna LiteLLM
update_litellm() {
    log_info "Aggiornamento LiteLLM..."
    
    docker exec litellm bash -c '
        pip install --upgrade litellm 2>/dev/null || pip install litellm
    ' 2>/dev/null || true
    
    # Riavvia container
    docker restart litellm 2>/dev/null || true
    
    log_info "LiteLLM aggiornato"
}

# Aggiorna FreeLLMAPI
update_freellmapi() {
    log_info "Aggiornamento FreeLLMAPI..."
    
    # Pull nuova immagine
    docker pull freellmapi/freellmapi:latest
    
    # Riavvia container
    docker restart freellmapi 2>/dev/null || true
    
    log_info "FreeLLMAPI aggiornato"
}

# Aggiorna knowledge sync
update_knowledge() {
    log_info "Aggiornamento knowledge condivisa..."
    
    cd "$PROJECT_PATH"
    
    # Sync script
    if [[ -x "scripts/06-knowledge-shared.sh" ]]; then
        ./scripts/06-knowledge-shared.sh
    else
        log_warn "Script sync knowledge non trovato"
    fi
}

# Aggiorna certificati SSL
update_ssl_certs() {
    log_info "Rinnovo certificati SSL..."
    
    # Forza rinnovo ACME
    docker exec caddy bash -c '
        caddy reload --config /etc/caddy/Caddyfile
    ' 2>/dev/null || true
    
    log_info "Certificati rinnovati"
}

# Aggiorna strumenti di sistema
update_system_tools() {
    log_info "Aggiornamento strumenti di sistema..."
    
    # System packages
    apt-get update -qq
    apt-get upgrade -y -qq
    
    # Clean
    apt-get autoremove -y -qq
    apt-get clean
    
    # Docker cleanup
    docker image prune -f
    docker container prune -f
    
    log_info "Sistema aggiornato"
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - Aggiornamenti"
    log_info "=========================================="
    
    check_env
    update_docker_images
    update_extra_stacks
    update_dev_tools
    update_litellm
    update_freellmapi
    update_knowledge
    update_ssl_certs
    update_system_tools
    
    log_info "=========================================="
    log_info " Aggiornamenti completati!"
    log_info "=========================================="
    log_info ""
    log_info "Verifica:"
    log_info "  docker compose ps"
    log_info "  docker images | grep $(basename $PROJECT_PATH)"
}

main "$@"