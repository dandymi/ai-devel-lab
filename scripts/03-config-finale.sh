#!/bin/bash
# ============================================================================
# ai-devel-lab/script/03-config-finale.sh
# Configurazione post-deploy dell'ambiente
# ============================================================================
# 
# Uso: source .env && ./scripts/03-config-finale.sh
# 
# Configura:
# - Git settings per agenti (config globale)
# - Rete Docker e risoluzione nomi
# - Configurazione LiteLLM/FreeLLMAPI
# - Knowledge sync
# - Permessi IDE/ADE
# - Inizializzazione Gitea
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
SECRETS_PATH="${SECRETS_PATH:-$LAB_ROOT/secrets}"
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"
DEV_BOX_NAME="${DEV_BOX_NAME:-dev}"
SERVER_NAME="${SERVER_NAME:-srv1619230}"
SERVER_IP="${SERVER_IP:-}"
NETWORK_MODE="${NETWORK_MODE:-tailscale}"
TAILNET_NAME="${TAILNET_NAME:-}"
SSH_HOST="${SSH_HOST:-$SERVER_IP}"
SSH_USER="${SSH_USER:-agent}"
SSH_PORT="${SSH_PORT:-22}"
IDE_ACCESS="${IDE_ACCESS:-true}"

check_env() {
    local required_vars=("PROJECT_PATH" "DOMAIN" "SERVER_IP")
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

# Configura Git globale per agenti
setup_git_config() {
    log_info "Configurazione Git globale per agenti..."
    
    local git_config_dir="$PROJECT_PATH/containers/agents/git"
    mkdir -p "$git_config_dir"
    
    # Gitconfig
    cat > "$git_config_dir/gitconfig" << 'GITCONFIG_EOF'
[user]
    name = AI Lab Agent
    email = agent@lab.danielemaraschi.it
    signingkey = 
[core]
    autocrlf = input
    safecrlf = warn
[init]
    defaultBranch = main
[fetch]
    writeback = true
[push]
    default = current
[pull]
    rebase = true
[merge]
    ff = only
GITCONFIG_EOF

    chmod 600 "$git_config_dir/gitconfig"
    
    # Git credentials (token)
    cat > "$git_config_dir/credentials" << 'CREDENTIALS_EOF'
# Git credentials per agenti
# Non committare questo file!
machine github.com
  login dandymi
  password <GITHUB_TOKEN>
machine gitea.lab.danielemaraschi.it
  login agent
  password <GITEA_ACCESS_TOKEN>
CREDENTIALS_EOF

    chmod 600 "$git_config_dir/credentials"
    
    log_info "Git config creato in $git_config_dir"
    log_warn "Aggiorna le credenziali nel file credentials"
}

# Configura git insteadOf per gli agenti
setup_git_ssh() {
    log_info "Configurazione Git SSH..."
    
    local ssh_dir="$PROJECT_PATH/containers/agents/git/ssh"
    mkdir -p "$ssh_dir"
    
    # Genera chiave SSH se non esiste
    if [[ ! -f "$ssh_dir/id_ed25519" ]]; then
        log_info "Generazione chiave SSH agent..."
        ssh-keygen -t ed25519 -f "$ssh_dir/id_ed25519" -N "" -C "agent@lab"
        chmod 600 "$ssh_dir/id_ed25519"
        chmod 644 "$ssh_dir/id_ed25519.pub"
    fi
    
    # Known hosts
    mkdir -p "$ssh_dir/.ssh"
    
    log_info "Chiave SSH generata"
    log_warn "Aggiungi la chiave pubblica al Gitea/GitHub"
}

# Configura network Docker
setup_docker_network() {
    log_info "Configurazione rete Docker..."
    
    # Verifica reti esistenti
    docker network ls --format "table {{Name}}" | grep -E "ai-devel-lab" || {
        log_info "Reti Docker non trovate, verranno create da compose"
    }
    
    # Injected network aliases
    log_info "Imposto hostname per container..."
    
    # Get container IPs
    for svc in gitea db-postgres litellm freellmapi dev vaultwarden portainer multica-backend multica-db; do
        local_name="${svc}"
        docker exec "$svc" hostname "$local_name" 2>/dev/null || true
    done
    
    log_info "Rete Docker configurata"
}

# Configura LiteLLM
setup_litellm() {
    log_info "Configurazione LiteLLM..."
    
    local litellm_dir="$PROJECT_PATH/containers/litellm"
    mkdir -p "$litellm_dir"
    
    # LiteLLM config
    cat > "$litellm_dir/config.yaml" << 'CONFIG_EOF'
model_alias_map:
  gpt-4:
    model: openai/gpt-4
  gpt-4-turbo:
    model: openai/gpt-4-turbo
  gpt-3.5-turbo:
    model: openai/gpt-3.5-turbo
  llama-3-70b:
    model: groq/llama-3.1-70b-versatile
  gemini-pro:
    model: gemini/gemini-pro

provider_init_timeout: 300
telemetry:
  enable_telemetry: false
CONFIG_EOF

    log_info "Config LiteLLM creata"
}

# Configura FreeLLMAPI
setup_freellmapi() {
    log_info "Configurazione FreeLLMAPI..."
    
    local freellmapi_dir="$PROJECT_PATH/containers/freellmapi/config"
    mkdir -p "$freellmapi_dir"
    
    # FreeLLMAPI config
    cat > "$freellmapi_dir/config.json" << 'CONFIG_EOF'
{
  "apiKeys": {
    "default": {
      "enabled": true,
      "key": "sk-lab-default-key-CHANGE-ME"
    }
  },
  "providers": {
    "openai": {
      "api_base": "https://api.openai.com/v1"
    },
    "groq": {
      "api_base": "https://api.groq.com/openai"
    },
    "google": {
      "api_base": "https://generativelanguage.googleapis.com"
    }
  }
}
CONFIG_EOF

    log_info "Config FreeLLMAPI creata"
}

# Configura Vaultwarden
setup_vaultwarden() {
    log_info "Configurazione Vaultwarden..."
    
    local vault_dir="$PROJECT_PATH/containers/vaultwarden"
    mkdir -p "$vault_dir"
    
    # Enable admin token
    echo "ADMIN_TOKEN=$(cat "$SECRETS_PATH/vault_admin_token")" > "$vault_dir/admin-token.env"
    chmod 600 "$vault_dir/admin-token.env"
    
    log_info "Vaultwarden configurato"
    log_info "Admin panel: http://vault.$DOMAIN/admin"
}

# Configura Gitea inizializzazione
setup_gitea() {
    log_info "Configurazione Gitea iniziale..."
    
    # Attendi Gitea ready
    local max_attempts=30
    local attempt=0
    
    while [[ $attempt -lt $max_attempts ]]; do
        if curl -sf "http://localhost:3000" > /dev/null 2>&1; then
            log_info "Gitea è pronto"
            break
        fi
        ((attempt++))
        sleep 2
    done
    
    if [[ $attempt -eq $max_attempts ]]; then
        log_error "Gitea non è disponibile"
        return 1
    fi
    
    log_info "Configurazione Gitea richiede intervento manuale"
    log_info "Visita: http://$SERVER_IP:3000/setup"
}

# Configura knowledge sync
setup_knowledge_sync() {
    log_info "Configurazione sync knowledge..."
    
    local knowledge_script="$PROJECT_PATH/scripts/06-knowledge-shared.sh"
    
    cat > "$knowledge_script" << 'KNOWLEDGE_SCRIPT_EOF'
#!/bin/bash
# Sync knowledge con Gitea/Git

source .env 2>/dev/null

REPO_NAME="knowledge"
GIT_URL="http://gitea:3000/admin/knowledge.git"
LOCAL_PATH="${KNOWLEDGE_PATH:-@LAB_ROOT@/devel/workspace/.agents/skills/ai-lab-dm}"

cd "$LOCAL_PATH"

# Commit changes
git add -A
git commit -m "Knowledge sync $(date +%Y-%m-%d\ %H:%M:%S)" 2>/dev/null || true

# Push
git push origin main 2>/dev/null || true

echo "Knowledge synced to $GIT_URL"
KNOWLEDGE_SCRIPT_EOF

    sed -i "s|@LAB_ROOT@|$LAB_ROOT|g" "$knowledge_script"

    chmod +x "$knowledge_script"
    
    log_info "Script knowledge sync creato"
}

# Configura tunneling IDE/ADE
setup_ide_tunnel() {
    log_info "Configurazione tunneling IDE/ADE..."
    
    if [[ "$IDE_ACCESS" != "true" ]]; then
        log_info "IDE access disabilitato"
        return
    fi
    
    # SSH config per tunneling
    local ssh_config="$PROJECT_PATH/config/ssh-config"
    
    cat > "$ssh_config" << SSHCONFIG_EOF
# SSH config per AI Dev Lab
# Usa: ssh -F config/ai-ide-tunnel dev

Host dev-tunnel
    HostName $SSH_HOST
    User $SSH_USER
    Port $SSH_PORT
    LocalForward 8081 localhost:8081
    LocalForward 9222 localhost:9222
    ServerAliveInterval 60

Host dev-ade
    HostName $SSH_HOST
    User $SSH_USER
    Port $SSH_PORT
    RemoteForward 8081 localhost:8081
SSHCONFIG_EOF

    chmod 600 "$ssh_config"
    
    log_info "SSH config creato in $ssh_config"
    log_info "Tunnel IDE: ssh -F $ssh_config dev-tunnel"
}

# Configura Tailscale (solo con NETWORK_MODE=tailscale)
setup_tailscale() {
    if [[ "$NETWORK_MODE" != "tailscale" ]]; then
        log_info "NETWORK_MODE=$NETWORK_MODE: Tailscale non richiesto, salto la configurazione"
        return 0
    fi
    log_info "Configurazione Tailscale..."
    
    # Aggiungi tag per il server
    if command -v tailscale &> /dev/null; then
        local tailscale_file="/etc/default/tailscale"
        cat > "$tailscale_file" << TAILESCALE_EOF
# Tailscale config per AI Dev Lab
ACCEPTED_ROUTES=${SERVER_IP}/32
TAGGED_ROUTES=true
DAEMON_ARGS="--ssh --advertise-routes=${SERVER_IP}/32"
TAILESCALE_EOF
        
        log_info "Config Tailscale aggiornata"
    fi
}

# Configura .gitignore
setup_gitignore() {
    log_info "Configurazione .gitignore..."
    
    cat > "$PROJECT_PATH/.gitignore" << 'GITIGNORE_EOF'
# Env files
.env
*.env

# IDE
.vscode/
.idea/
*.swp
*.swo

# OS
.DS_Store
Thumbs.db

# Logs
*.log
logs/

# Backup
backups/

# Node
node_modules/
npm-debug.log*

# Python
__pycache__/
*.pyc
*.pyo
.env/
.venv/
venv/

# Docker
docker-compose.override.yml

# Secrets
/opt/arch/secrets/

# Knowledge (se non versionato)
# knowledge/
GITIGNORE_EOF

    sed -i "s|/opt/arch|$LAB_ROOT|g" "$PROJECT_PATH/.gitignore"

    log_info ".gitignore creato"
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - Configurazione finale"
    log_info "=========================================="
    
    check_env
    setup_git_config
    setup_git_ssh
    setup_docker_network
    setup_litellm
    setup_freellmapi
    setup_vaultwarden
    setup_gitea
    setup_knowledge_sync
    setup_ide_tunnel
    setup_tailscale
    setup_gitignore
    
    log_info "=========================================="
    log_info " Configurazione finale completata!"
    log_info "=========================================="
    log_info ""
    log_info "Passi successivi:"
    log_info "  - Configura Gitea: http://$SERVER_IP:3000/setup"
    log_info "  - Configura Vaultwarden: http://vault.$DOMAIN/admin"
    log_info ""
    log_info "Tunnel IDE:"
    log_info "  ssh -F $PROJECT_PATH/config/ssh-config dev-tunnel"
}

main "$@"