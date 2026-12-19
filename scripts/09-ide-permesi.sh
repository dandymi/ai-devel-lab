#!/bin/bash
# ============================================================================
# ai-devel-lab/script/09-ide-permesi.sh
# Configurazione permessi IDE/ADE locali collegati al server
# ============================================================================
# 
# Uso: source .env && ./scripts/09-ide-permesi.sh [setup|tunnel|status|add|remove]
# 
# Questo script configura:
# - Tunneling SSH per IDE/ADE
# - Port forwarding
# - Connessioni VS Code Remote
# - Connessioni Orca/AppImage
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
WORKSPACE_PATH="${WORKSPACE_PATH:-$LAB_ROOT/devel/workspace}"
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"
SERVER_NAME="${SERVER_NAME:-srv1619230}"
SERVER_IP="${SERVER_IP:-}"
NETWORK_MODE="${NETWORK_MODE:-tailscale}"
TAILNET_NAME="${TAILNET_NAME:-}"
SSH_HOST="${SSH_HOST:-$SERVER_IP}"
SSH_USER="${SSH_USER:-agent}"
SSH_PORT="${SSH_PORT:-22}"
DEV_BOX_NAME="${DEV_BOX_NAME:-dev}"
IDE_ACCESS="${IDE_ACCESS:-true}"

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

# Setup tunneling SSH
setup_tunneling() {
    log_info "Configurazione tunneling SSH..."
    
    local config_dir="$PROJECT_PATH/config"
    mkdir -p "$config_dir"
    
    # SSH config principale
    cat > "$config_dir/ssh-config" << 'SSHCONFIG_EOF'
# ============================================================================
# SSH Config per AI Dev Lab
# ============================================================================
# Usa: ssh -F config/ssh-config <host>
# ============================================================================

# ===========================================
# DEV BOX TUNNELING
# ===========================================

# Tunnel port forwarding (client -> server)
Host dev-tunnel
    HostName SERVER_IP_PLACEHOLDER
    User agent
    Port 22
    LocalForward 8081 localhost:8081
    LocalForward 9222 localhost:9222
    LocalForward 9090 localhost:9090
    ServerAliveInterval 60
    ServerAliveCountMax 3
    Compression yes

# Remote port forwarding (server -> client)
Host dev-remote
    HostName SERVER_IP_PLACEHOLDER
    User agent
    Port 22
    RemoteForward 8081 localhost:8081
    RemoteForward 9222 localhost:9222
    ServerAliveInterval 60

# ===========================================
# VS CODE REMOTE SSH
# ===========================================

Host dev-vscode
    HostName SERVER_IP_PLACEHOLDER
    User agent
    Port 22
    ForwardAgent yes
    ServerAliveInterval 60
    Compression yes

# ===========================================
# ORCA MANAGEMENT
# ===========================================

Host dev-orca
    HostName SERVER_IP_PLACEHOLDER
    User agent
    Port 22
    LocalForward 8081 localhost:8081
    ForwardAgent yes

# ===========================================
# MULTICA AGENTS
# ===========================================

Host multica-hermes
    HostName SERVER_IP_PLACEHOLDER
    User agent
    Port 22
    LocalForward 9120 localhost:9120

Host multica-opencode
    HostName SERVER_IP_PLACEHOLDER
    User agent
    Port 22
    LocalForward 8888 localhost:8888

Host multica-codex
    HostName SERVER_IP_PLACEHOLDER
    User agent
    Port 22
    LocalForward 9999 localhost:9999
SSHCONFIG_EOF

    # Sostituisci placeholder
    sed -i -e "s/SERVER_IP_PLACEHOLDER/$SSH_HOST/g" -e "s/User agent/User $SSH_USER/g" -e "s/Port 22/Port $SSH_PORT/g" "$config_dir/ssh-config"
    chmod 600 "$config_dir/ssh-config"
    
    log_info "SSH config creato in $config_dir/ssh-config"
}

# Setup VS Code Remote
setup_vscode() {
    log_info "Configurazione VS Code Remote..."
    
    local ssh_dir="$PROJECT_PATH/config/vscode"
    mkdir -p "$ssh_dir"
    
    # VS Code SSH config
    cat > "$ssh_dir/config" << 'VSCODECONFIG_EOF'
Host dev-lab
    HostName SERVER_IP_PLACEHOLDER
    User agent
    Port 22
    ForwardAgent yes
    ServerAliveInterval 60
VSCODECONFIG_EOF

    sed -i -e "s/SERVER_IP_PLACEHOLDER/$SSH_HOST/g" -e "s/User agent/User $SSH_USER/g" -e "s/Port 22/Port $SSH_PORT/g" "$ssh_dir/config"
    
    # Aggiorna config globale VS Code
    local vscode_settings="$HOME/.config/Code/User/ssh_config"
    if [[ -d "$(dirname "$vscode_settings")" ]]; then
        cat >> "$vscode_settings" << VSCODESSH_EOF

# AI Dev Lab
Include $ssh_dir/config
VSCODESSH_EOF
        log_info "Aggiunto alla configurazione VS Code globale"
    fi
    
    log_info "Configurazione VS Code creata in $ssh_dir"
}

# Setup Orca AppImage tunnel
setup_orca() {
    log_info "Configurazione tunneling Orca AppImage..."
    
    local orca_script="$PROJECT_PATH/config/orca-setup.sh"
    
    cat > "$orca_script" << 'ORCASETUP_EOF'
#!/bin/bash
# Script per configurare Orca AppImage

# Variabili
DEV_HOST="${DEV_HOST:-dev-lab}"
DEV_PORT="${DEV_PORT:-8081}"
WORKSPACE_PATH="${WORKSPACE_PATH:-@LAB_ROOT@/devel/workspace}"

echo "Configurazione Orca per AI Dev Lab..."

# 1. Verifica connessione SSH
ssh -F "$PROJECT_PATH/config/ssh-config" -q "$DEV_HOST" exit 2>/dev/null || {
    echo "Errore: connessione SSH fallita"
    echo "Verifica: ssh -F $PROJECT_PATH/config/ssh-config $DEV_HOST"
    exit 1
}

# 2. Crea tunnel se necessario
echo "Creazione tunnel..."
ssh -F "$PROJECT_PATH/config/ssh-config" -fNL "$DEV_PORT":localhost:8081 "$DEV_HOST" sleep 300

# 3. Configurazione Orca
cat > "$HOME/.config/orca/remote-dev.conf" << CONFEOF
# Orca Remote Dev Config
host=$DEV_HOST
port=$DEV_PORT
workspace=$WORKSPACE_PATH
config=$WORKSPACE_PATH/arch.code-workspace
CONFEOF

echo "Tunnel attivo su localhost:$DEV_PORT"
echo "Configurazione Orca salvata"

# Per fermare il tunnel:
# ssh -F "$PROJECT_PATH/config/ssh-config" -O exit "$DEV_HOST"
ORCASETUP_EOF

    sed -i "s|@LAB_ROOT@|$LAB_ROOT|g" "$orca_script"
    chmod +x "$orca_script"
    
    log_info "Script Orca setup creato in $orca_script"
}

# Aggiungi nuovo tunnel
add_tunnel() {
    local name="${1:-new-tunnel}"
    local local_port="${2:-9000}"
    local remote_port="${3:-8081}"
    
    log_info "Aggiungo tunnel: $name (localhost:$local_port -> localhost:$remote_port)"
    
    local config_file="$PROJECT_PATH/config/ssh-config"
    
    cat >> "$config_file" << NEWTUNNEL_EOF

# Tunnel aggiunto: $name
Host $name
    HostName $SERVER_IP
    User agent
    Port 22
    LocalForward $local_port localhost:$remote_port
    ServerAliveInterval 60
NEWTUNNEL_EOF

    log_info "Tunnel $name aggiunto"
}

# Rimuovi tunnel
remove_tunnel() {
    local name="${1:-}"
    
    if [[ -z "$name" ]]; then
        log_error "Nome tunnel non specificato"
        echo "Usa: $0 remove <tunnel-name>"
        exit 1
    fi
    
    log_info "Rimuovo tunnel: $name"
    
    # Rimuovi sezione dal file
    local config_file="$PROJECT_PATH/config/ssh-config"
    local tmp_file=$(mktemp)
    
    awk -v host="$name" '
        /^Host / { in_block=1; current_host=$2 }
        in_block && /^$/ && current_host == host { in_block=0 }
        !in_block { print }
        /^Host / { current_host=$2 }
    ' "$config_file" > "$tmp_file"
    
    mv "$tmp_file" "$config_file"
    
    log_info "Tunnel $name rimosso"
}

# Mostra stato tunneling
show_tunnel_status() {
    log_info "Stato tunneling IDE/ADE..."
    
    echo ""
    echo "=== Configurazione SSH ==="
    
    local config_file="$PROJECT_PATH/config/ssh-config"
    if [[ -f "$config_file" ]]; then
        echo "File: $config_file"
        echo ""
        grep -E "^(Host|HostName|LocalForward)" "$config_file" || echo "Nessun tunnel configurato"
    else
        echo "File non trovato: $config_file"
    fi
    
    echo ""
    echo "=== Tunnel attivi ==="
    
    # Controlla processi SSH tunnel
    ps aux | grep -E "ssh.*-.*L" | grep -v grep || echo "Nessun tunnel attivo"
    
    echo ""
    echo "=== Port forwarding attivi ==="
    
    # Port forwarding
    ss -tlnp 2>/dev/null | grep LISTEN || netstat -tlnp 2>/dev/null | grep LISTEN || echo "Nessun port forwarding"
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - IDE/ADE Permessi"
    log_info "=========================================="
    
    check_env
    
    case "$ACTION" in
        setup)
            setup_tunneling
            setup_vscode
            setup_orca
            ;;
        tunnel)
            log_info "Avvio tunnel manuale..."
            ssh -F "$PROJECT_PATH/config/ssh-config" -fNL 8081:localhost:8081 dev-tunnel sleep 3600
            log_info "Tunnel attivo su localhost:8081"
            ;;
        status)
            show_tunnel_status
            ;;
        add)
            add_tunnel "${@:2}"
            ;;
        remove)
            remove_tunnel "${@:2}"
            ;;
        *)
            log_error "Azione sconosciuta: $ACTION"
            echo "Usa: setup|tunnel|status|add|remove"
            exit 1
            ;;
    esac
    
    log_info "=========================================="
    log_info " Operazione completata!"
    log_info "=========================================="
}

main "$@"