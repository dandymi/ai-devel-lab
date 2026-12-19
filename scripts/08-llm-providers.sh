#!/bin/bash
# ============================================================================
# ai-devel-lab/script/08-llm-providers.sh
# Gestione provider LLM
# ============================================================================
# 
# Uso: source .env && ./scripts/08-llm-providers.sh [list|add|remove|test|status]
# 
# Opzioni:
# list    Elenca provider configurati
# add     Aggiunge provider (richiede nome e API key)
# remove  Rimuove provider
# test    Testa connessione provider
# status  Mostra stato provider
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
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"
SERVER_IP="${SERVER_IP:-}"
NETWORK_MODE="${NETWORK_MODE:-tailscale}"
TAILNET_NAME="${TAILNET_NAME:-}"

# Default action
ACTION="${1:-status}"

check_env() {
    local required_vars=("PROJECT_PATH" "SERVER_IP")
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

# Elenca provider
list_providers() {
    log_info "Provider LLM configurati..."
    
    echo ""
    echo "Provider supportati:"
    echo "  - openai     (GPT-4, GPT-3.5-turbo)"
    echo "  - groq       (Llama, Gemma, Mistral)"
    echo "  - google     (Gemini Pro)"
    echo "  - anthropic  (Claude)"
    echo "  - azure      (Azure OpenAI)"
    echo "  - aws        (Bedrock)"
    echo "  - ollama     (Locale)"
    echo ""
    
    if [[ -f "$PROJECT_PATH/containers/freellmapi/config/config.json" ]]; then
        log_info "Configurazione FreeLLMAPI:"
        cat "$PROJECT_PATH/containers/freellmapi/config/config.json" | jq . 2>/dev/null || cat "$PROJECT_PATH/containers/freellmapi/config/config.json"
    fi
}

# Aggiungi provider
add_provider() {
    local provider="${1:-}"
    local api_key="${2:-}"
    
    if [[ -z "$provider" ]]; then
        log_error "Provider non specificato"
        echo "Usa: $0 add <provider> <api_key>"
        exit 1
    fi
    
    log_info "Aggiungo provider: $provider"
    
    local config_file="$PROJECT_PATH/containers/freellmapi/config/config.json"
    
    if [[ ! -f "$config_file" ]]; then
        log_error "Config FreeLLMAPI non trovata: $config_file"
        exit 1
    fi
    
    # Aggiorna config con jq
    if command -v jq &> /dev/null; then
        local tmp_file=$(mktemp)
        jq --arg provider "$provider" --arg key "$api_key" \
            '.providers[$provider].api_key = $key' \
            "$config_file" > "$tmp_file" && mv "$tmp_file" "$config_file"
        
        log_info "Provider $provider aggiunto alla configurazione"
    else
        log_warn "jq non installato - modifica manuale richiesta"
    fi
}

# Rimuovi provider
remove_provider() {
    local provider="${1:-}"
    
    if [[ -z "$provider" ]]; then
        log_error "Provider non specificato"
        echo "Usa: $0 remove <provider>"
        exit 1
    fi
    
    log_info "Rimuovo provider: $provider"
    
    local config_file="$PROJECT_PATH/containers/freellmapi/config/config.json"
    
    if command -v jq &> /dev/null; then
        local tmp_file=$(mktemp)
        jq --arg provider "$provider" \
            'del(.providers[$provider])' \
            "$config_file" > "$tmp_file" && mv "$tmp_file" "$config_file"
        
        log_info "Provider $provider rimosso"
    else
        log_warn "jq non installato - modifica manuale richiesta"
    fi
}

# Testa connessione provider
test_provider() {
    local provider="${1:-openai}"
    
    log_info "Test connessione provider: $provider"
    
    local api_key_var="${provider^^}_API_KEY"
    local api_key="${!api_key_var:-}"
    
    if [[ -z "$api_key" ]]; then
        log_warn "API key non trovata per $provider"
        log_warn "Aggiungi in .env: ${provider^^}_API_KEY=your-key"
        return 1
    fi
    
    local url=""
    case "$provider" in
        openai) url="https://api.openai.com/v1/models" ;;
        groq) url="https://api.groq.com/openai/v1/models" ;;
        google) url="https://generativelanguage.googleapis.com/v1/models" ;;
        anthropic) url="https://api.anthropic.com/v1/messages" ;;
        *) url="https://api.$provider.com/v1/models" ;;
    esac
    
    # Test API call
    local response
    response=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $api_key" \
        -H "Content-Type: application/json" "$url" 2>/dev/null)
    
    if [[ "$response" == "200" ]]; then
        log_info "Provider $provider OK (HTTP $response)"
    elif [[ "$response" == "401" ]]; then
        log_error "Provider $provider - Autenticazione fallita (HTTP 401)"
    elif [[ "$response" == "000" ]]; then
        log_error "Provider $provider - Impossibile connettersi"
    else
        log_warn "Provider $provider - HTTP $response"
    fi
}

# Mostra stato provider
show_status() {
    log_info "Stato provider LLM..."
    
    echo ""
    echo "=== LiteLLM Router (localhost:3050) ==="
    
    if docker ps | grep -q litellm; then
        echo "Status: Running"
        echo "Port: 3050"
        echo "Endpoint: http://$SERVER_IP:3050"
    else
        echo "Status: Not running"
    fi
    
    echo ""
    echo "=== FreeLLMAPI Proxy (localhost:3040) ==="
    
    if docker ps | grep -q freellmapi; then
        echo "Status: Running"
        echo "Port: 3040"
        echo "Endpoint: http://$SERVER_IP:3040"
    else
        echo "Status: Not running"
    fi
    
    echo ""
    echo "=== Configurazione ==="
    echo "Provider in .env:"
    grep "_API_KEY" "$PROJECT_PATH/.env" 2>/dev/null | grep -v "^#" || echo "Nessun API key configurato"
    
    echo ""
    echo "Modelli disponibili in LiteLLM:"
    docker exec litellm bash -c "cat /app/.litellm/config.yaml 2>/dev/null | head -30" 2>/dev/null || echo "Config non trovata"
}

# Aggiorna configurazione LiteLLM
update_litellm_config() {
    log_info "Aggiornamento configurazione LiteLLM..."
    
    local config_file="$PROJECT_PATH/containers/litellm/config.yaml"
    mkdir -p "$(dirname "$config_file")"
    
    cat > "$config_file" << 'LITELLM_EOF'
# LiteLLM Configuration
model_alias_map:
  # OpenAI
  gpt-4:
    model: openai/gpt-4
  gpt-4-turbo:
    model: openai/gpt-4-turbo
  gpt-3.5-turbo:
    model: openai/gpt-3.5-turbo
  gpt-4o:
    model: openai/gpt-4o
  
  # Groq
  llama-3-70b:
    model: groq/llama-3.1-70b-versatile
  llama-3-8b:
    model: groq/llama-3.1-8b-versatile
  gemma-2-9b:
    model: groq/gemma-2-9b-it
  mistral-7b:
    model: groq/mistral-7b-instruct-vision
  
  # Google
  gemini-pro:
    model: gemini/gemini-pro
  gemini-pro-vision:
    model: gemini/gemini-pro-vision
  
  # Anthropic
  claude-3-opus:
    model: anthropic/claude-3-opus-20240229
  claude-3-sonnet:
    model: anthropic/claude-3-sonnet-20240229
  claude-3-haiku:
    model: anthropic/claude-3-haiku-20240307

# Router settings
provider_init_timeout: 300
telemetry:
  enable_telemetry: false

# Cache settings
cache:
  backend: redis
  host: localhost
  port: 6379
LITELLM_EOF

    log_info "Config LiteLLM aggiornata"
    
    # Riavvia container
    docker restart litellm 2>/dev/null || true
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - LLM Providers"
    log_info "=========================================="
    
    check_env
    
    case "$ACTION" in
        list)
            list_providers
            ;;
        add)
            add_provider "${@:2}"
            ;;
        remove)
            remove_provider "${@:2}"
            ;;
        test)
            test_provider "${@:2}"
            ;;
        status)
            show_status
            ;;
        update-config)
            update_litellm_config
            ;;
        *)
            log_error "Azione sconosciuta: $ACTION"
            echo "Usa: list|add|remove|test|status|update-config"
            exit 1
            ;;
    esac
    
    log_info "=========================================="
    log_info " Operazione completata!"
    log_info "=========================================="
}

main "$@"