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
# - Installs the agent CLI tool belt (rg, fd, bat, jq, yq, gh, uv/uvx, mise, cargo, ast-grep/sg,
#   difftastic, hurl, lnav, oha, bun, hyperfine, git-cliff, dive, direnv, chezmoi, ...)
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
    log_info "Configuring SSH user and Docker access (user: $SSH_USER)..."

    if id "$SSH_USER" &>/dev/null; then
        log_info "User '$SSH_USER' already exists"
    else
        log_info "Creating user '$SSH_USER'..."
        useradd -m -s /bin/bash "$SSH_USER"
    fi

    # Add to docker group
    if ! id -nG "$SSH_USER" | grep -qw docker; then
        log_info "Adding '$SSH_USER' to the docker group..."
        usermod -aG docker "$SSH_USER"
    else
        log_info "User '$SSH_USER' already in the docker group"
    fi
}

# Install Docker Engine (and the compose plugin) when missing. Idempotent.
install_docker() {
    log_info "Checking Docker Engine..."

    if command -v docker &>/dev/null; then
        log_info "Docker already installed: $(docker --version)"
    else
        log_info "Docker not found — installing Docker Engine (get.docker.com)..."
        if curl -fsSL https://get.docker.com | sh; then
            log_info "Docker Engine installed"
        else
            log_error "Docker Engine installation failed"
            exit 1
        fi
    fi

    if command -v systemctl &>/dev/null; then
        systemctl enable --now docker >/dev/null 2>&1 || log_warn "Could not enable/start the docker service"
    fi

    if ! docker compose version &>/dev/null 2>&1; then
        log_info "Docker Compose plugin missing — installing docker-compose-plugin..."
        apt-get install -y -qq docker-compose-plugin >/dev/null 2>&1 ||
            log_warn "docker-compose-plugin not installed: install it manually (docker compose is required by step 02)"
    fi

    if ! docker info &>/dev/null 2>&1; then
        log_warn "Docker daemon is not reachable for the current user (does it need a re-login after group changes?)"
    fi
}

# Ensure the SSH user can use sudo and report whether that works passwordless
# (non-interactive apply over SSH needs NOPASSWD; interactive runs only need membership).
check_sudo() {
    log_info "Checking sudo access for user '$SSH_USER'..."

    if ! command -v sudo &>/dev/null; then
        log_warn "sudo is not installed — installing it..."
        apt-get install -y -qq sudo || {
            log_error "sudo could not be installed"
            exit 1
        }
    fi

    if ! id "$SSH_USER" &>/dev/null; then
        log_error "User '$SSH_USER' does not exist"
        exit 1
    fi

    local sudo_group="sudo"
    if ! getent group sudo >/dev/null 2>&1; then
        sudo_group="wheel"
    fi

    if id -nG "$SSH_USER" | grep -qwE 'sudo|wheel|admin'; then
        log_info "User '$SSH_USER' is a member of the sudo-capable group"
    else
        log_warn "User '$SSH_USER' is not in the sudo group — adding it to '$sudo_group'..."
        usermod -aG "$sudo_group" "$SSH_USER" ||
            log_warn "Could not add '$SSH_USER' to the '$sudo_group' group"
    fi

    if su -s /bin/sh -c 'sudo -n true' "$SSH_USER" >/dev/null 2>&1; then
        log_info "User '$SSH_USER' has passwordless sudo"
    else
        log_warn "User '$SSH_USER' needs a password for sudo. For non-interactive apply (devera plan/apply over SSH) add a sudoers rule, e.g.:"
        log_warn "  echo '$SSH_USER ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/$SSH_USER && chmod 440 /etc/sudoers.d/$SSH_USER"
    fi
}

# Agent CLI tool belt installed on the host for the AI agents (apt packages).
# Override with AGENT_CLI_PACKAGES in .env (space-separated list).
DEFAULT_AGENT_CLI_PACKAGES="fd-find bat yq shellcheck fzf zoxide direnv git-delta sqlite3 just hyperfine gh pipx"

# Host architecture tag used by upstream release assets (x86_64 / aarch64 / debian names).
detect_arch() {
    case "$(uname -m)" in
        x86_64|amd64) echo "x86_64" ;;
        aarch64|arm64) echo "aarch64" ;;
        *) echo "" ;;
    esac
}
detect_deb_arch() {
    case "$(uname -m)" in
        x86_64|amd64) echo "amd64" ;;
        aarch64|arm64) echo "arm64" ;;
        *) echo "" ;;
    esac
}

# Latest GitHub release tag (kept verbatim: some projects tag with "v", some without).
github_latest_tag() {
    curl -fsSL "https://api.github.com/repos/$1/releases/latest" 2>/dev/null |
        sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1
}

# Install one binary from a GitHub release into /usr/local/bin (idempotent).
# Usage: install_github_release <binary> <repo> <asset-template> <raw|tar.gz> <member-template>
# Placeholders: @TAG@, @VERSION@ (tag without leading v), @ARCH@ (x86_64), @ARCH2@ (amd64).
install_github_release() {
    local binary="$1" repo="$2" template="$3" kind="$4" member="$5"
    if command -v "$binary" >/dev/null 2>&1; then
        return 0
    fi
    local arch arch2 tag version asset url tmpdir member_path
    arch="$(detect_arch)"
    arch2="$(detect_deb_arch)"
    if [ -z "$arch" ] || [ -z "$arch2" ]; then
        log_warn "Unsupported architecture ($(uname -m)) - skipping ${binary}"
        return 0
    fi
    tag="$(github_latest_tag "$repo")"
    if [ -z "$tag" ]; then
        log_warn "Could not resolve the latest ${repo} release - skipping ${binary}"
        return 0
    fi
    version="${tag#v}"
    asset="$template"
    asset="${asset//@TAG@/$tag}"
    asset="${asset//@VERSION@/$version}"
    asset="${asset//@ARCH2@/$arch2}"
    asset="${asset//@ARCH@/$arch}"
    member_path="$member"
    member_path="${member_path//@VERSION@/$version}"
    url="https://github.com/${repo}/releases/download/${tag}/${asset}"
    tmpdir="$(mktemp -d)"
    log_info "Installing ${binary} ${version}..."
    if ! curl -fsSL -o "${tmpdir}/${asset}" "$url"; then
        log_warn "Download failed for ${binary}: ${url}"
        rm -rf "$tmpdir"
        return 0
    fi
    if [ "$kind" = "tar.gz" ]; then
        tar -xzf "${tmpdir}/${asset}" -C "$tmpdir"
        if [ -f "${tmpdir}/${member_path}" ]; then
            install -m 0755 "${tmpdir}/${member_path}" "/usr/local/bin/${binary}"
        else
            log_warn "${asset}: ${member_path} not found in archive"
        fi
    elif [ -f "${tmpdir}/${asset}" ]; then
        install -m 0755 "${tmpdir}/${asset}" "/usr/local/bin/${binary}"
    fi
    rm -rf "$tmpdir"
}

install_mise() {
    if command -v mise >/dev/null 2>&1; then return 0; fi
    log_info "Installing mise (apt repository)..."
    install -dm 755 /etc/apt/keyrings
    if curl -fsSL https://mise.jdx.dev/gpg.key | gpg --dearmor -o /etc/apt/keyrings/mise-archive-keyring.gpg 2>/dev/null; then
        echo "deb [signed-by=/etc/apt/keyrings/mise-archive-keyring.gpg] https://mise.jdx.dev/deb stable main" > /etc/apt/sources.list.d/mise.list
        if apt-get update -qq && apt-get install -y -qq mise; then
            log_info "mise installed"
        else
            log_warn "mise apt installation failed"
        fi
    else
        log_warn "Could not fetch the mise repository key - skipping mise"
    fi
}

install_rust_toolchain() {
    if command -v cargo >/dev/null 2>&1 && command -v rustc >/dev/null 2>&1; then return 0; fi
    log_info "Installing Rust toolchain (cargo, rustc) system-wide..."
    if curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs |
        CARGO_HOME=/usr/local/cargo RUSTUP_HOME=/usr/local/rustup sh -s -- -y --profile minimal --no-modify-path >/dev/null; then
        local bin
        for bin in cargo rustc rustup; do
            if [ -x "/usr/local/cargo/bin/${bin}" ]; then
                ln -sf "/usr/local/cargo/bin/${bin}" "/usr/local/bin/${bin}"
            fi
        done
        if id "$SSH_USER" &>/dev/null; then
            chown -R "$SSH_USER:$SSH_USER" /usr/local/cargo /usr/local/rustup 2>/dev/null || true
        fi
    else
        log_warn "Rust toolchain installation failed"
    fi
}

install_bun() {
    if command -v bun >/dev/null 2>&1; then return 0; fi
    log_info "Installing Bun..."
    if curl -fsSL https://bun.sh/install | BUN_INSTALL=/usr/local bash >/dev/null 2>&1; then
        if [ ! -x /usr/local/bin/bun ]; then
            log_warn "bun installer finished but /usr/local/bin/bun is missing"
        fi
    else
        log_warn "Bun installation failed"
    fi
}

install_chezmoi() {
    if command -v chezmoi >/dev/null 2>&1; then return 0; fi
    log_info "Installing chezmoi..."
    if ! sh -c "$(curl -fsLS https://get.chezmoi.io)" -- -b /usr/local/bin >/dev/null 2>&1; then
        log_warn "chezmoi installation failed"
    fi
}

install_ast_grep() {
    if command -v ast-grep >/dev/null 2>&1 && command -v sg >/dev/null 2>&1; then return 0; fi
    local arch tag version asset tmpdir
    arch="$(detect_arch)"
    if [ -z "$arch" ]; then
        log_warn "Unsupported architecture ($(uname -m)) - skipping ast-grep"
        return 0
    fi
    tag="$(github_latest_tag ast-grep/ast-grep)"
    version="${tag#v}"
    if [ -z "$tag" ]; then
        log_warn "Could not resolve the latest ast-grep release - skipping"
        return 0
    fi
    asset="app-${arch}-unknown-linux-gnu.zip"
    tmpdir="$(mktemp -d)"
    log_info "Installing ast-grep ${version}..."
    if curl -fsSL -o "${tmpdir}/ast-grep.zip" "https://github.com/ast-grep/ast-grep/releases/download/${tag}/${asset}" &&
        unzip -q -o "${tmpdir}/ast-grep.zip" -d "$tmpdir"; then
        if [ -f "${tmpdir}/ast-grep" ]; then
            install -m 0755 "${tmpdir}/ast-grep" /usr/local/bin/ast-grep
        fi
        if [ -f "${tmpdir}/sg" ]; then
            install -m 0755 "${tmpdir}/sg" /usr/local/bin/sg
        fi
    else
        log_warn "ast-grep installation failed"
    fi
    rm -rf "$tmpdir"
}

install_hurl() {
    if command -v hurl >/dev/null 2>&1 && command -v hurlfmt >/dev/null 2>&1; then return 0; fi
    local arch tag version asset tmpdir bindir bin
    arch="$(detect_arch)"
    if [ -z "$arch" ]; then
        log_warn "Unsupported architecture ($(uname -m)) - skipping hurl"
        return 0
    fi
    tag="$(github_latest_tag Orange-OpenSource/hurl)"
    version="${tag#v}"
    if [ -z "$tag" ]; then
        log_warn "Could not resolve the latest hurl release - skipping"
        return 0
    fi
    asset="hurl-${version}-${arch}-unknown-linux-gnu.tar.gz"
    bindir="hurl-${version}-${arch}-unknown-linux-gnu/bin"
    tmpdir="$(mktemp -d)"
    log_info "Installing hurl ${version}..."
    if curl -fsSL -o "${tmpdir}/${asset}" "https://github.com/Orange-OpenSource/hurl/releases/download/${tag}/${asset}" &&
        tar -xzf "${tmpdir}/${asset}" -C "$tmpdir"; then
        for bin in hurl hurlfmt; do
            if [ -f "${tmpdir}/${bindir}/${bin}" ]; then
                install -m 0755 "${tmpdir}/${bindir}/${bin}" "/usr/local/bin/${bin}"
            fi
        done
    else
        log_warn "hurl installation failed"
    fi
    rm -rf "$tmpdir"
}

install_lnav() {
    if command -v lnav >/dev/null 2>&1; then return 0; fi
    local arch tag version asset tmpdir
    arch="$(detect_arch)"
    if [ -z "$arch" ]; then
        log_warn "Unsupported architecture ($(uname -m)) - skipping lnav"
        return 0
    fi
    tag="$(github_latest_tag tstack/lnav)"
    version="${tag#v}"
    if [ -z "$tag" ]; then
        log_warn "Could not resolve the latest lnav release - skipping"
        return 0
    fi
    asset="lnav-${version}-linux-musl-${arch}.zip"
    tmpdir="$(mktemp -d)"
    log_info "Installing lnav ${version}..."
    if curl -fsSL -o "${tmpdir}/lnav.zip" "https://github.com/tstack/lnav/releases/download/${tag}/${asset}" &&
        unzip -q -o "${tmpdir}/lnav.zip" -d "$tmpdir"; then
        if [ -f "${tmpdir}/lnav-${version}/lnav" ]; then
            install -m 0755 "${tmpdir}/lnav-${version}/lnav" /usr/local/bin/lnav
        else
            log_warn "lnav binary not found in archive"
        fi
    else
        log_warn "lnav installation failed (asset ${asset} may not exist for this architecture)"
    fi
    rm -rf "$tmpdir"
}

# Extra agent CLIs installed outside apt (static release binaries and official installers).
install_agent_cli_extras() {
    log_info "Installing extended agent CLI tools..."

    # uvx ships with uv; provide a wrapper if the installer did not create the command.
    if command -v uv >/dev/null 2>&1 && ! command -v uvx >/dev/null 2>&1; then
        printf '#!/bin/sh\nexec uv tool run "$@"\n' > /usr/local/bin/uvx
        chmod 0755 /usr/local/bin/uvx
    fi

    install_mise
    install_rust_toolchain
    install_bun
    install_chezmoi
    install_ast_grep
    install_hurl
    install_lnav
    install_github_release difft Wilfred/difftastic 'difft-@VERSION@-@ARCH@-unknown-linux-gnu.tar.gz' tar.gz 'difft'
    install_github_release git-cliff orhun/git-cliff 'git-cliff-@VERSION@-@ARCH@-unknown-linux-gnu.tar.gz' tar.gz 'git-cliff-@VERSION@/git-cliff'
    install_github_release oha hatoo/oha 'oha-linux-@ARCH2@' raw ''
    install_github_release dive wagoodman/dive 'dive_@VERSION@_linux_@ARCH2@.tar.gz' tar.gz 'dive'
}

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

    install_agent_cli_extras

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
    chown -R "$SSH_USER:$SSH_USER" "$PROJECT_PATH"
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
    install_dependencies
    install_docker
    setup_docker_user
    check_sudo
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