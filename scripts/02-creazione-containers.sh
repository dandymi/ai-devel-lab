#!/bin/bash
# ============================================================================
# ai-devel-lab/script/02-creazione-containers.sh
# Deploy Docker stack for ai-devel-lab
# ============================================================================
# 
# Usage: source .env && ./scripts/02-creazione-containers.sh
# 
# Creates deploy:
# - Caddy reverse proxy with ACME TLS
# - Gitea Git registry
# - LiteLLM router for LLM providers
# - FreeLLMAPI API proxy
# - Dev Box with development tools
# - Vaultwarden for secrets
# - Portainer for monitoring
# ============================================================================

set -euo pipefail

# Output colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Parameters
LAB_ROOT="${LAB_ROOT:-/opt/arch}"
PROJECT_PATH="${PROJECT_PATH:-$LAB_ROOT/devel/workspace/myrepos/ai-devel-lab}"
SECRETS_PATH="${SECRETS_PATH:-$LAB_ROOT/secrets}"
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"
SUBDOMAINS="${SUBDOMAINS:-git,vault,mail,lab}"
DEV_BOX_NAME="${DEV_BOX_NAME:-dev}"
SERVER_IP="${SERVER_IP:-}"
NETWORK_MODE="${NETWORK_MODE:-tailscale}"
TAILNET_NAME="${TAILNET_NAME:-}"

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
        exit 1
    fi
}

# Create parameterized docker-compose.yml
create_docker_compose() {
    log_info "Generating docker-compose.yml..."
    
    # Convert SUBDOMAINS to array
    IFS=',' read -ra SUBDOMAIN_ARRAY <<< "$SUBDOMAINS"
    
    local caddy_labels=""
    local idx=0
    for subdomain in "${SUBDOMAIN_ARRAY[@]}"; do
        subdomain=$(echo "$subdomain" | tr -d ' ')
        caddy_labels+="    - \"{host}\"\n"
        
        if [[ $idx -lt $((${#SUBDOMAIN_ARRAY[@]} - 1)) ]]; then
            caddy_labels+="    - \"{path}*\""
        fi
        
        ((idx++))
    done
    
    cat > "$PROJECT_PATH/docker-compose.yml" << 'COMPOSE_EOF'
version: '3.8'

services:
  # ===========================================
  # CIADDA - Reverse Proxy
  # ===========================================
  caddy:
    image: caddy:2-alpine
    container_name: caddy
    restart: unless-stopped
    ports:
      - "4430:4430"
    volumes:
      - ./containers/caddy/Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    networks:
      - infra
    secrets:
      - le_desec_token

  # ===========================================
  # GITEA - Git Registry
  # ===========================================
  gitea:
    image: gitea/gitea:1
    container_name: gitea
    restart: unless-stopped
    ports:
      - "3000:3000"
      - "2222:22"
    volumes:
      - ./containers/gitea:/data
    environment:
      - USER_UID=1000
      - USER_GID=1000
    networks:
      - infra
      - devel
    depends_on:
      - db-postgres

  # ===========================================
  # DATABASE POSTGRESQL
  # ===========================================
  db-postgres:
    image: postgres:16-alpine
    container_name: postgres
    restart: unless-stopped
    ports: []
    volumes:
      - db_postgres_data:/var/lib/postgresql/data
    environment:
      - POSTGRES_DB=gitea
      - POSTGRES_USER=gitea
      - POSTGRES_PASSWORD_FILE=/run/secrets/db_postgres_password
    secrets:
      - db_postgres_password
    networks:
      - common
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U gitea"]
      interval: 10s
      timeout: 5s
      retries: 5

  # ===========================================
  # LITELLM - LLM Router
  # ===========================================
  litellm:
    image: litellm/text-proxy:1.0.0
    container_name: litellm
    restart: unless-stopped
    ports:
      - "3050:3050"
    volumes:
      - ./containers/litellm:/app/.litellm
    environment:
      - LITELLM_HOST=0.0.0.0
      - LITELLM_PORT=3050
    networks:
      - agents
    depends_on:
      - freellmapi

  # ===========================================
  # FREEMAPPI - LLM Provider API Proxy
  # ===========================================
  freellmapi:
    image: freellmapi/freellmapi:latest
    container_name: freellmapi
    restart: unless-stopped
    ports:
      - "3040:3040"
    volumes:
      - ./containers/freellmapi/config:/app/config
    environment:
      - NODE_ENV=production
      - API_KEYS__DEFAULT__ENABLED=true
    networks:
      - agents

  # ===========================================
  # DEV BOX - ADE + Development Tools
  # ===========================================
  dev:
    image: node:20-bullseye
    container_name: dev
    restart: unless-stopped
    ports:
      - "8081:8081"
    volumes:
      - ./containers/dev/home:/home/agent
      - ./:/workspace
      - /opt/arch/devel/workspace/.agents/skills:/root/.hermes/skills:ro
      - /opt/arch/devel/workspace/.agents/skills:/workspace/.agents/skills:ro
    environment:
      - NODE_ENV=development
      - PATH=/usr/local/bin:/usr/local/sbin:/usr/local/bin
    working_dir: /workspace
    networks:
      - agents
      - devel
    entrypoint: ["/bin/bash"]

  # ===========================================
  # VAULTWARDEN - Secret Management
  # ===========================================
  vaultwarden:
    image: vaultwarden/server:alpine
    container_name: vaultwarden
    restart: unless-stopped
    ports:
      - "8200:80"
    volumes:
      - ./containers/vaultwarden:/data
    environment:
      - ADMIN_TOKEN_FILE=/run/secrets/vault_admin_token
    secrets:
      - vault_admin_token
    networks:
      - infra

  # ===========================================
  # PORTAINER - Monitoring
  # ===========================================
  portainer:
    image: portainer/portainer-ce:2
    container_name: portainer
    restart: unless-stopped
    ports:
      - "9000:9000"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ./containers/portainer_data:/data
    networks:
      - infra

  # ===========================================
  # MULTICA BACKEND - Agent Orchestration
  # ===========================================
  multica-db:
    image: postgres:16-alpine
    container_name: multica-db
    restart: unless-stopped
    volumes:
      - ./containers/multica/pgdata:/var/lib/postgresql/data
    environment:
      - POSTGRES_DB=multica
      - POSTGRES_USER=multica
      - POSTGRES_PASSWORD_FILE=/run/secrets/multica_db_password
    secrets:
      - multica_db_password
    networks:
      - common

  multica-backend:
    image: ghcr.io/multica-app/backend:v0.7.1
    container_name: multica-backend
    restart: unless-stopped
    ports:
      - "8080:8080"
    volumes:
      - ./containers/multica/backend:/app/.data
    environment:
      - MULTICA_DB_URL=postgresql://multica:$(cat /run/secrets/multica_db_password)@multica-db:5432/multica
      - MULTICA_HOST=0.0.0.0
    networks:
      - agents
      - devel
    depends_on:
      - multica-db

networks:
  infra:
    name: "${PROJECT_NAME:-ai-devel-lab}_infra"
  common:
    name: "${PROJECT_NAME:-ai-devel-lab}_common"
  devel:
    name: "${PROJECT_NAME:-ai-devel-lab}_devel"
  agents:
    name: "${PROJECT_NAME:-ai-devel-lab}_agents"

volumes:
  caddy_data:
  caddy_config:
  db_postgres_data:
  portainer_data:

secrets:
  db_postgres_password:
    file: /opt/arch/secrets/db_postgres_password
  multica_db_password:
    file: /opt/arch/secrets/multica_db_password
  vault_admin_token:
    file: /opt/arch/secrets/vault_admin_token
  le_desec_token:
    file: /opt/arch/secrets/le_desec_token
COMPOSE_EOF

    # Parameterize the lab root in the generated compose file
    sed -i "s|/opt/arch|$LAB_ROOT|g" "$PROJECT_PATH/docker-compose.yml"

    log_info "docker-compose.yml generated"
}

# Create Caddyfile
create_caddyfile() {
    log_info "Generating Caddyfile..."
    
    mkdir -p "$PROJECT_PATH/containers/caddy"
    
    # Convert SUBDOMAINS to array
    IFS=',' read -ra SUBDOMAIN_ARRAY <<< "$SUBDOMAINS"
    
    cat > "$PROJECT_PATH/containers/caddy/Caddyfile" << CADDY_EOF
# ===========================================
# Caddyfile for ai-devel-lab
# ===========================================
# Main domain
$DOMAIN {
    reverse_proxy localhost:8081
    encode gzip
    
    # ACME with deSEC
    tls {
        ca dns desec {
            email daniele.maraschi@gmail.com
            dns_api_token $(cat /run/secrets/le_desec_token)
        }
    }
}

CADDY_EOF

    # Add subdomains
    for subdomain in "${SUBDOMAIN_ARRAY[@]}"; do
        subdomain=$(echo "$subdomain" | tr -d ' ')
        cat >> "$PROJECT_PATH/containers/caddy/Caddyfile" << SUBDOMAIN_EOF
# Subdomain: $subdomain
${subdomain}.${DOMAIN} {
    reverse_proxy localhost:3000
    encode gzip
    
    tls {
        ca dns desec {
            email daniele.maraschi@gmail.com
            dns_api_token $(cat /run/secrets/le_desec_token)
        }
    }
}

SUBDOMAIN_EOF
    done
    
    log_info "Caddyfile generated"
}

# Generate Docker secrets
generate_secrets() {
    log_info "Generating Docker secrets..."
    
    local secrets_dir="$SECRETS_PATH"
    
    # DB Password
    if [[ ! -f "$secrets_dir/db_postgres_password" ]]; then
        openssl rand -base64 32 > "$secrets_dir/db_postgres_password"
        chmod 600 "$secrets_dir/db_postgres_password"
        log_info "Generated db_postgres_password"
    fi
    
    # Multica DB Password
    if [[ ! -f "$secrets_dir/multica_db_password" ]]; then
        openssl rand -base64 32 > "$secrets_dir/multica_db_password"
        chmod 600 "$secrets_dir/multica_db_password"
        log_info "Generated multica_db_password"
    fi
    
    # Vault Admin Token
    if [[ ! -f "$secrets_dir/vault_admin_token" ]]; then
        openssl rand -base64 32 > "$secrets_dir/vault_admin_token"
        chmod 600 "$secrets_dir/vault_admin_token"
        log_info "Generated vault_admin_token"
    fi
    
    # deSEC API Token
    if [[ ! -f "$secrets_dir/le_desec_token" ]]; then
        log_warn "DESEC_TOKEN not found in .env"
        log_warn "Run: echo 'YOUR_DESEC_TOKEN' > $secrets_dir/le_desec_token"
        log_warn "Then: chmod 600 $secrets_dir/le_desec_token"
    else
        log_info "deSEC token already present"
    fi
}

# Initialize empty containers
init_containers() {
    log_info "Initializing container directories..."
    
    local containers=(
        "gitea"
        "litellm"
        "freellmapi"
        "dev"
        "vaultwarden"
        "portainer"
        "multica"
    )
    
    for container in "${containers[@]}"; do
        mkdir -p "$PROJECT_PATH/containers/$container"
        log_info "Directory $container created"
    done
}

# Deploy Docker
deploy_containers() {
    log_info "Starting Docker stack..."
    
    cd "$PROJECT_PATH"
    
    # Pull images
    docker compose pull
    
    # Create networks
    docker compose network create "${PROJECT_NAME:-ai-devel-lab}_infra" 2>/dev/null || true
    docker compose network create "${PROJECT_NAME:-ai-devel-lab}_common" 2>/dev/null || true
    docker compose network create "${PROJECT_NAME:-ai-devel-lab}_devel" 2>/dev/null || true
    docker compose network create "${PROJECT_NAME:-ai-devel-lab}_agents" 2>/dev/null || true
    
    # Deploy
    docker compose up -d
    
    log_info "Docker stack started"
    
    # Wait for essential containers
    log_info "Waiting for essential containers..."
    sleep 10
    
    docker compose ps
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - Container creation"
    log_info "=========================================="
    
    check_env
    generate_secrets
    init_containers
    create_docker_compose
    create_caddyfile
    deploy_containers
    
    log_info "=========================================="
    log_info " Container creation complete!"
    log_info "=========================================="
    log_info ""
    log_info "Verify:"
    log_info "  docker compose ps"
    log_info ""
    log_info "Access:"
    log_info "  Caddy (HTTPS): https://$DOMAIN"
    log_info "  Gitea: http://git.$DOMAIN (internal port 3000)"
    log_info "  Portainer: http://$SERVER_IP:9000"
    log_info "  Vaultwarden: http://vault.$DOMAIN"
}

main "$@"