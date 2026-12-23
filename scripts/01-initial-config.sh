#!/bin/bash
# ============================================================================
# devera/script/01-initial-config.sh
# Initial VPS server configuration
# ============================================================================
# 
# Usage: source .env && ./scripts/01-initial-config.sh
# 
# This script performs:
# - Checks system prerequisites
# - Configures Docker user and groups
# - Installs system dependencies
# - Prepares directory structure
# - Configures UFW firewall
# - Checks Tailscale (only if NETWORK_MODE=tailscale; direct network supported)
# - Installs the agent CLI tool belt (rg, fd, bat, jq, yq, gh, fzf, zoxide, delta, ...)
# - Publishes AGENT-CLI-TOOLS.md to the shared workspace (agents read it)
# ============================================================================

set -euo pipefail

# Output colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Parameters
LAB_ROOT="${LAB_ROOT:-/opt/arch}"
PROJECT_PATH="${PROJECT_PATH:-$LAB_ROOT/devel/workspace/myrepos/devera}"
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"
SUBDOMAINS="${SUBDOMAINS:-git,vault,mail,lab}"
SERVER_NAME="${SERVER_NAME:-}"
SERVER_IP="${SERVER_IP:-}"
NETWORK_MODE="${NETWORK_MODE:-tailscale}"
TAILNET_NAME="${TAILNET_NAME:-}"
SSH_USER="${SSH_USER:-agent}"
SSH_PORT="${SSH_PORT:-22}"

# Verify that .env is loaded
check_env() {
    local required_vars=("PROJECT_PATH" "DOMAIN" "SERVER_IP")
    local missing=()
    
    for var in "${required_vars[@]}"; do
        if [[ -z "${!var:-}" ]]; then
            missing+=("$var")
        fi
    done
    
    if [[ ${#missing[@]} -gt 0 ]]; then
        log_error "Missing variables in .env: ${missing[*]}"
        log_error "Run: cp config/config.example.env .env"
        log_error "Then: source .env"
        exit 1
    fi
}

# Check system prerequisites
check_prerequisites() {
    log_info "Checking system prerequisites..."
    
    # OS check
    if [[ ! -f /etc/os-release ]]; then
        log_error "Cannot determine the operating system"
        exit 1
    fi
    
    source /etc/os-release
    if [[ "$ID" != "ubuntu" ]]; then
        log_warn "Operating system: $NAME (recommended: Ubuntu 24.04+)"
    else
        log_info "Operating system: $NAME $VERSION_ID"
    fi
    
    # Kernel >= 6.x check
    kernel_version=$(uname -r | cut -d'.' -f1)
    if [[ $kernel_version -lt 6 ]]; then
        log_error "Kernel too old: $(uname -r). Required >= 6.x"
        exit 1
    fi
    
    # Tool check
    local tools=("docker" "systemctl" "ufw")
    for tool in "${tools[@]}"; do
        if ! command -v "$tool" &> /dev/null; then
            log_warn "$tool not found"
        fi
    done
}

# Configure Docker user
setup_docker_user() {
    log_info " Configuring Docker user..."
    
    if id "agent" &>/dev/null; then
        log_info "User 'agent' already exists"
    else
        log_info "Creating user 'agent'..."
        useradd -m -s /bin/bash agent
    fi
    
    # Add to docker group
    if ! id -nG agent | grep -qw docker; then
        log_info "Adding 'agent' to the docker group..."
        usermod -aG docker agent
    else
        log_info "User 'agent' already in the docker group"
    fi
}

# Agent CLI tool belt installed on the host for the AI agents (apt packages).
# Override with AGENT_CLI_PACKAGES in .env (space-separated list).
DEFAULT_AGENT_CLI_PACKAGES="fd-find bat yq shellcheck fzf zoxide direnv git-delta sqlite3 just hyperfine gh pipx"

# Install system dependencies (host base + agent CLI tool belt)
install_dependencies() {
    log_info "Updating packages and installing dependencies..."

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
        "build-essential"
        "pkg-config"
    )

    # Install uv for Python, system-wide so every user/agent finds it
    if ! command -v uv >/dev/null 2>&1; then
        log_info "Installing uv into /usr/local/bin..."
        curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin sh ||
            log_warn "uv installation failed; retry: curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin sh"
    fi

    # Install JDK for Java
    if ! command -v java >/dev/null 2>&1; then
        log_info "Installing OpenJDK 17..."
        apt-get install -y -qq openjdk-17-jdk
    fi

    # Install the base packages
    apt-get install -y -qq "${packages[@]}" 2>/dev/null || {
        log_warn "Some base packages may not have been installed"
    }

    # Agent CLI tool belt: install each package on its own so a package missing from
    # this distribution only produces a warning instead of failing the whole step.
    local agent_packages=()
    read -r -a agent_packages <<< "${AGENT_CLI_PACKAGES:-$DEFAULT_AGENT_CLI_PACKAGES}"
    local missing=()
    local pkg
    for pkg in "${agent_packages[@]}"; do
        if dpkg -s "$pkg" >/dev/null 2>&1; then
            continue
        fi
        if ! apt-get install -y -qq "$pkg" >/dev/null 2>&1; then
            missing+=("$pkg")
        fi
    done
    if [ "${#missing[@]}" -gt 0 ]; then
        log_warn "Not available on this distribution: ${missing[*]}"
    else
        log_info "Agent CLI tools installed (${agent_packages[*]})"
    fi

    # Debian renames two binaries: expose the names agents expect
    if command -v fdfind >/dev/null 2>&1 && ! command -v fd >/dev/null 2>&1; then
        ln -sf "$(command -v fdfind)" /usr/local/bin/fd
    fi
    if command -v batcat >/dev/null 2>&1 && ! command -v bat >/dev/null 2>&1; then
        ln -sf "$(command -v batcat)" /usr/local/bin/bat
    fi

    log_info "Dependencies installed"
}

# Publish the agent CLI tools reference into the shared workspace so every agent
# working there knows which tools are available (single source: the catalog asset).
publish_agent_tool_notes() {
    local source="$PROJECT_PATH/packages/catalog/assets/init-host/agent-cli-tools.md"
    local workspace="${WORKSPACE_PATH:-$LAB_ROOT/devel/workspace}"
    if [ -f "$source" ]; then
        mkdir -p "$workspace"
        install -m 644 "$source" "$workspace/AGENT-CLI-TOOLS.md"
        log_info "Agent CLI tools reference published: $workspace/AGENT-CLI-TOOLS.md"
    else
        log_warn "Agent CLI tools reference not found at $source (skipped)"
    fi
}

# Prepare directory structure
setup_directories() {
    log_info "Preparing directory structure..."
    
    mkdir -p "$PROJECT_PATH"
    mkdir -p "$PROJECT_PATH/config"
    mkdir -p "$PROJECT_PATH/scripts"
    mkdir -p "$PROJECT_PATH/containers"
    mkdir -p "$PROJECT_PATH/.agents/skills"
    mkdir -p "$PROJECT_PATH/docs"
    mkdir -p "$PROJECT_PATH/.github/workflows"
    
    # Temporary directories
    mkdir -p "$LAB_ROOT/backups"
    mkdir -p "$LAB_ROOT/secrets"
    
    # Set permissions
    chown -R agent:agent "$PROJECT_PATH"
    chmod 755 "$PROJECT_PATH"
    
    log_info "Directory structure created"
}

# Configure UFW firewall
setup_firewall() {
    log_info "Configuring UFW firewall..."
    
    # Reset rules
    ufw --force reset
    
    # Default: deny all
    ufw default deny incoming
    ufw default allow outgoing
    
    # Allow SSH (server access: always required)
    ufw allow ssh
    ufw allow 22/tcp  # SSH
    
    if [[ "$NETWORK_MODE" == "tailscale" ]]; then
        # Allow Tailscale (port 443 TCP/UDP)
        ufw allow 443/tcp
        ufw allow 443/udp
    else
        log_info "NETWORK_MODE=$NETWORK_MODE: no Tailscale rule; expose only the ports actually published"
    fi
    
    # Enable firewall
    ufw --force enable
    
    log_info "Firewall configured"
}

# Check Tailscale (only with NETWORK_MODE=tailscale)
check_tailscale() {
    if [[ "$NETWORK_MODE" != "tailscale" ]]; then
        log_info "NETWORK_MODE=$NETWORK_MODE: Tailscale not required (optional, recommended for private access)"
        return 0
    fi
    log_info "Checking Tailscale..."
    
    if ! command -v tailscale &> /dev/null; then
        log_warn "Tailscale not installed"
        log_warn "Installing..."
        
        curl -fsSL https://tailscale.com/install.sh | sh
        
        log_info "Run: sudo tailscale up --auth-token <TOKEN>"
        return
    fi
    
    # Check connection
    local tailscale_status
    tailscale_status=$(tailscale status 2>/dev/null || echo "not-connected")
    
    if [[ "$tailscale_status" == *"not-connected"* ]] || [[ "$tailscale_status" == *"No key"* ]]; then
        log_warn "Tailscale not connected"
        log_warn "Run: sudo tailscale up --auth-token <TOKEN>"
    else
        log_info "Tailscale connected: $(tailscale status | head -1)"
    fi
}

# Configure deSEC DNS
setup_desec() {
    log_info "Configuring deSEC DNS..."
    log_warn "Verify that domain $DOMAIN is delegated to deSEC"
    log_warn "NS records should point to: ns1.desec.io, ns2.desec.io"
    log_warn "deSEC API token required for ACME certificates"
}

# Create sample .env file
create_env_file() {
    log_info "Checking .env file..."
    
    if [[ ! -f ".env" ]]; then
        log_info "Creating .env from template..."
        cp config/config.example.env .env
        log_warn "Edit .env with your values before proceeding"
    else
        log_info ".env file already present"
    fi
}

# Main
main() {
    log_info "=========================================="
    log_info " devera - Initial configuration"
    log_info "=========================================="
    
    check_env
    check_prerequisites
    setup_docker_user
    install_dependencies
    setup_directories
    publish_agent_tool_notes
    setup_firewall
    check_tailscale
    setup_desec
    create_env_file
    
    log_info "=========================================="
    log_info " Initial configuration complete!"
    log_info "=========================================="
    log_info ""
    log_info "Next steps:"
    log_info "  1. Edit .env with your values (NETWORK_MODE=tailscale|direct, SERVER_IP, ...)"
    if [[ "$NETWORK_MODE" == "tailscale" ]]; then
        log_info "  2. Configure Tailscale: sudo tailscale up --auth-token <TOKEN>"
    else
        log_info "  2. Direct access (NETWORK_MODE=direct): verify SERVER_IP=$SERVER_IP and SSH port $SSH_PORT"
    fi
    log_info "  3. Run: source .env && ./scripts/02-containers-creation.sh"
    echo ""
}

main "$@"