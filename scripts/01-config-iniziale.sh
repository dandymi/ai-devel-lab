#!/bin/bash
# ============================================================================
# ai-devel-lab/script/01-config-iniziale.sh
# Configurazione iniziale del server VPS
# ============================================================================
# 
# Uso: source .env && ./scripts/01-config-iniziale.sh
# 
# Questo script esegue:
# - Verifica prerequisiti sistema
# - Configura utente e gruppi Docker
# - Installa dipendenze di sistema
# - Prepara struttura cartelle
# - Configura UFW firewall
# - Verifica Tailscale (solo se NETWORK_MODE=tailscale; rete diretta supportata)
# ============================================================================

set -euo pipefail

# Colori output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Parametri
LAB_ROOT="${LAB_ROOT:-/opt/arch}"
PROJECT_PATH="${PROJECT_PATH:-$LAB_ROOT/devel/workspace/myrepos/ai-devel-lab}"
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"
SUBDOMAINS="${SUBDOMAINS:-git,vault,mail,lab}"
SERVER_NAME="${SERVER_NAME:-}"
SERVER_IP="${SERVER_IP:-}"
NETWORK_MODE="${NETWORK_MODE:-tailscale}"
TAILNET_NAME="${TAILNET_NAME:-}"
SSH_USER="${SSH_USER:-agent}"
SSH_PORT="${SSH_PORT:-22}"

# Verifica che .env sia caricato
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
        log_error "Esegui: cp config/config.example.env .env"
        log_error "Poi: source .env"
        exit 1
    fi
}

# Verifica prerequisiti sistema
check_prerequisites() {
    log_info "Verifico prerequisiti sistema..."
    
    # Controllo OS
    if [[ ! -f /etc/os-release ]]; then
        log_error "Impossibile determinare sistema operativo"
        exit 1
    fi
    
    source /etc/os-release
    if [[ "$ID" != "ubuntu" ]]; then
        log_warn "Sistema operativo: $NAME (consigliato: Ubuntu 24.04+)"
    else
        log_info "Sistema operativo: $NAME $VERSION_ID"
    fi
    
    # Controllo kernel >= 6.x
    kernel_version=$(uname -r | cut -d'.' -f1)
    if [[ $kernel_version -lt 6 ]]; then
        log_error "Kernel troppo vecchio: $(uname -r). Richiesto >= 6.x"
        exit 1
    fi
    
    # Controllo strumenti
    local tools=("docker" "systemctl" "ufw")
    for tool in "${tools[@]}"; do
        if ! command -v "$tool" &> /dev/null; then
            log_warn "$tool non trovato"
        fi
    done
}

# Configura utente Docker
setup_docker_user() {
    log_info " configurazione utente Docker..."
    
    if id "agent" &>/dev/null; then
        log_info "Utente 'agent' esistente"
    else
        log_info "Creazione utente 'agent'..."
        useradd -m -s /bin/bash agent
    fi
    
    # Aggiungi a gruppo docker
    if ! id -nG agent | grep -qw docker; then
        log_info "Aggiungo 'agent' al gruppo docker..."
        usermod -aG docker agent
    else
        log_info "Utente 'agent' già nel gruppo docker"
    fi
}

# Installa dipendenze di sistema
install_dependencies() {
    log_info "Aggiorno pacchetti e installo dipendenze..."
    
    apt-get update -qq
    
    local packages=(
        "curl"
        "wget"
        "git"
        "unzip"
        "zip"
        "rsync"
        "tmux"
        "htop"
        "tree"
        "jq"
        "ripgrep"
        "python3"
        "python3-pip"
        "python3-venv"
        "python3-full"
        "gnupg"
        "ca-certificates"
        "apt-transport-https"
        "software-properties-common"
    )
    
    # Installa UV per Python
    if ! command -v uv &> /dev/null; then
        log_info "Installo UV..."
        curl -LsSf https://astral.sh/uv/install.sh | sh
        echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
    fi
    
    # Installa JDK per Java
    if ! command -v java &> /dev/null; then
        log_info "Installo OpenJDK 17..."
        apt-get install -y -qq openjdk-17-jdk
    fi
    
    # Installa i pacchetti
    apt-get install -y -qq "${packages[@]}" 2>/dev/null || {
        log_warn "Alcuni pacchetti potrebbero non essere stati installati"
    }
    
    log_info "Dipendenze installate"
}

# Prepara struttura cartelle
setup_directories() {
    log_info "Preparazione struttura cartelle..."
    
    mkdir -p "$PROJECT_PATH"
    mkdir -p "$PROJECT_PATH/config"
    mkdir -p "$PROJECT_PATH/scripts"
    mkdir -p "$PROJECT_PATH/containers"
    mkdir -p "$PROJECT_PATH/.agents/skills"
    mkdir -p "$PROJECT_PATH/docs"
    mkdir -p "$PROJECT_PATH/.github/workflows"
    
    # Cartelle temporanee
    mkdir -p "$LAB_ROOT/backups"
    mkdir -p "$LAB_ROOT/secrets"
    
    # Imposta permessi
    chown -R agent:agent "$PROJECT_PATH"
    chmod 755 "$PROJECT_PATH"
    
    log_info "Struttura cartelle creata"
}

# Configura firewall UFW
setup_firewall() {
    log_info "Configurazione firewall UFW..."
    
    # Reset regole
    ufw --force reset
    
    # Default: deny tutto
    ufw default deny incoming
    ufw default allow outgoing
    
    # Permetti SSH (accesso al server: sempre necessario)
    ufw allow ssh
    ufw allow 22/tcp  # SSH
    
    if [[ "$NETWORK_MODE" == "tailscale" ]]; then
        # Permetti Tailscale (porta 443 TCP/UDP)
        ufw allow 443/tcp
        ufw allow 443/udp
    else
        log_info "NETWORK_MODE=$NETWORK_MODE: nessuna regola Tailscale; esponi solo le porte realmente pubblicate"
    fi
    
    # Attiva firewall
    ufw --force enable
    
    log_info "Firewall configurato"
}

# Verifica Tailscale (solo con NETWORK_MODE=tailscale)
check_tailscale() {
    if [[ "$NETWORK_MODE" != "tailscale" ]]; then
        log_info "NETWORK_MODE=$NETWORK_MODE: Tailscale non richiesto (opzionale, consigliato per accesso privato)"
        return 0
    fi
    log_info "Verifico Tailscale..."
    
    if ! command -v tailscale &> /dev/null; then
        log_warn "Tailscale non installato"
        log_warn "Installazione..."
        
        curl -fsSL https://tailscale.com/install.sh | sh
        
        log_info "Run: sudo tailscale up --auth-token <TOKEN>"
        return
    fi
    
    # Verifica connessione
    local tailscale_status
    tailscale_status=$(tailscale status 2>/dev/null || echo "not-connected")
    
    if [[ "$tailscale_status" == *"not-connected"* ]] || [[ "$tailscale_status" == *"No key"* ]]; then
        log_warn "Tailscale non connesso"
        log_warn "Esegui: sudo tailscale up --auth-token <TOKEN>"
    else
        log_info "Tailscale connesso: $(tailscale status | head -1)"
    fi
}

# Configura DNS deSEC
setup_desec() {
    log_info "Configurazione DNS deSEC..."
    log_warn "Verifica che il dominio $DOMAIN sia delegato a deSEC"
    log_warn "NS da dovrebbero puntare a: ns1.desec.io, ns2.desec.io"
    log_warn "Token API deSEC necessario per ACME certificates"
}

# Crea file .env di esempio
create_env_file() {
    log_info "Verifico file .env..."
    
    if [[ ! -f ".env" ]]; then
        log_info "Creo .env dal template..."
        cp config/config.example.env .env
        log_warn "Modifica .env con i tuoi valori prima di procedere"
    else
        log_info "File .env già presente"
    fi
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - Configurazione iniziale"
    log_info "=========================================="
    
    check_env
    check_prerequisites
    setup_docker_user
    install_dependencies
    setup_directories
    setup_firewall
    check_tailscale
    setup_desec
    create_env_file
    
    log_info "=========================================="
    log_info " Configurazione iniziale completata!"
    log_info "=========================================="
    log_info ""
    log_info "Passi successivi:"
    log_info "  1. Modifica .env con i tuoi valori (NETWORK_MODE=tailscale|direct, SERVER_IP, ...)"
    if [[ "$NETWORK_MODE" == "tailscale" ]]; then
        log_info "  2. Configura Tailscale: sudo tailscale up --auth-token <TOKEN>"
    else
        log_info "  2. Accesso diretto (NETWORK_MODE=direct): verifica SERVER_IP=$SERVER_IP e porta SSH $SSH_PORT"
    fi
    log_info "  3. Esegui: source .env && ./scripts/02-creazione-containers.sh"
    echo ""
}

main "$@"