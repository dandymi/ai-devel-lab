#!/bin/bash
# ============================================================================
# ai-devel-lab/script/utils.sh
# Funzioni di utilità condivise per tutti gli script
# ============================================================================

# Colori output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# Logging
log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }
log_debug() { echo -e "${BLUE}[DEBUG]${NC} $1"; }

# Check environment
check_env_var() {
    local var_name="$1"
    local var_value="${!var_name}"
    
    if [[ -z "$var_value" ]]; then
        log_error "Variabile non impostata: $var_name"
        return 1
    fi
    log_debug "$var_name = $var_value"
    return 0
}

# Wait for service
wait_for_service() {
    local host="${1:-localhost}"
    local port="${2:-80}"
    local timeout="${3:-30}"
    
    log_info "Attendo $host:$port (timeout: ${timeout}s)..."
    
    local elapsed=0
    while ! nc -z "$host" "$port" 2>/dev/null; do
        if [[ $elapsed -ge $timeout ]]; then
            log_error "Timeout attesa servizio $host:$port"
            return 1
        fi
        sleep 1
        ((elapsed++))
    done
    
    log_info "Servizio $host:$port pronto"
    return 0
}

# Wait for Docker container
wait_for_container() {
    local container_name="$1"
    local timeout="${2:-60}"
    
    log_info "Attendo container: $container_name..."
    
    local elapsed=0
    while ! docker ps --format '{{.Names}}' | grep -q "^${container_name}$"; do
        if [[ $elapsed -ge $timeout ]]; then
            log_error "Timeout attesa container $container_name"
            return 1
        fi
        sleep 1
        ((elapsed++))
    done
    
    log_info "Container $container_name pronto"
    return 0
}

# Execute in dev box
dev_exec() {
    local cmd="$1"
    
    if ! docker ps --format '{{.Names}}' | grep -q "^${DEV_BOX_NAME}$"; then
        log_warn "Container $DEV_BOX_NAME non attivo"
        docker start "$DEV_BOX_NAME" 2>/dev/null || return 1
    fi
    
    docker exec -it "$DEV_BOX_NAME" bash -c "$cmd"
}

# Backup before action
backup_before() {
    local backup_name="${1:-pre-action}"
    
    log_info "Eseguo backup pre-azione: $backup_name..."
    
    local backup_script="${PROJECT_PATH}/scripts/05-backup.sh"
    
    if [[ -x "$backup_script" ]]; then
        source "${PROJECT_PATH}/.env" 2>/dev/null
        "$backup_script" --configs
    fi
}

# Validate path
validate_path() {
    local path="$1"
    local description="${2:-Path}"
    
    if [[ ! -e "$path" ]]; then
        log_error "$description non esiste: $path"
        return 1
    fi
    
    if [[ ! -r "$path" ]]; then
        log_error "$description non leggibile: $path"
        return 1
    fi
    
    log_debug "$description valido: $path"
    return 0
}

# Create directory with error handling
safe_mkdir() {
    local dir="$1"
    local permissions="${2:-755}"
    
    if ! mkdir -p "$dir"; then
        log_error "Impossibile creare directory: $dir"
        return 1
    fi
    
    chmod "$permissions" "$dir" 2>/dev/null
    
    log_debug "Directory creata: $dir"
    return 0
}

# Check Docker
check_docker() {
    if ! command -v docker &> /dev/null; then
        log_error "Docker non installato"
        return 1
    fi
    
    if ! docker info &> /dev/null; then
        log_error "Docker non funzionante"
        return 1
    fi
    
    log_debug "Docker OK"
    return 0
}

# Check Docker Compose
check_compose() {
    if ! docker compose version &> /dev/null; then
        log_error "Docker Compose non installato"
        return 1
    fi
    
    log_debug "Docker Compose OK"
    return 0
}

# Get container logs
get_logs() {
    local container="$1"
    local lines="${2:-50}"
    
    docker logs --tail="$lines" "$container" 2>/dev/null || {
        log_error "Impossibile leggere log di $container"
        return 1
    }
}

# Restart service
restart_service() {
    local service="$1"
    
    log_info "Riavvio servizio: $service"
    
    cd "$PROJECT_PATH"
    docker compose restart "$service"
    
    log_info "Servizio $service riavviato"
}

# Health check
health_check() {
    local url="${1:-http://localhost:8081/health}"
    local timeout="${2:-10}"
    
    local response
    response=$(curl -s -o /dev/null -w "%{http_code}" --max-time "$timeout" "$url" 2>/dev/null)
    
    if [[ "$response" == "200" ]]; then
        log_info "Health check OK: $url"
        return 0
    else
        log_warn "Health check fallito: $url (HTTP $response)"
        return 1
    fi
}

# Get IP address
get_server_ip() {
    # Try multiple methods
    local ip=""
    
    # Method 1: Tailscale (solo se la rete del lab e' tailscale)
    if [[ "${NETWORK_MODE:-tailscale}" == "tailscale" ]] && command -v tailscale &> /dev/null; then
        ip=$(tailscale ip 2>/dev/null | head -1)
    fi
    
    # Method 2: Hostname
    if [[ -z "$ip" ]]; then
        ip=$(hostname -I | awk '{print $1}')
    fi
    
    # Method 3: External
    if [[ -z "$ip" ]]; then
        ip=$(curl -s https://api.ipify.org 2>/dev/null)
    fi
    
    echo "$ip"
}

# Calculate disk usage
disk_usage() {
    local path="${1:-${LAB_ROOT:-/opt/arch}}"
    
    local usage
    usage=$(du -sh "$path" 2>/dev/null | cut -f1)
    
    echo "$usage"
}

# Memory usage
memory_usage() {
    local total avail used_percent
    
    if command -v free &> /dev/null; then
        total=$(free -h | awk '/^Mem:/ {print $2}')
        avail=$(free -h | awk '/^Mem:/ {print $7}')
        used_percent=$(free | awk '/^Mem:/ {printf "%.1f", $3/$2*100}')
        
        echo "RAM: $used_percent% usata ($avail di $total disponibile)"
    else
        echo "free command not available"
    fi
}

# Container count
container_count() {
    local count running stopped
    
    count=$(docker ps -a --format '{{.Names}}' | wc -l)
    running=$(docker ps --format '{{.Names}}' | wc -l)
    
    echo "Totale: $count, Attivi: $((running-1))"
}

# Cleanup old containers
cleanup_containers() {
    log_info "Pulizia container non utilizzati..."
    
    docker container prune -f
    docker image prune -f
    docker volume prune -f
    
    log_info "Pulizia completata"
}

# Generate random string
random_string() {
    local length="${1:-32}"
    echo "$(openssl rand -base64 32 | head -c $length)"
}

# Check secret file
check_secret() {
    local secret_file="$1"
    
    if [[ ! -f "$secret_file" ]]; then
        log_error "File segreto mancante: $secret_file"
        return 1
    fi
    
    local perms
    perms=$(stat -c "%a" "$secret_file")
    
    if [[ "$perms" != "600" ]]; then
        log_warn "Permessi file segreto: $perms (dovrebbero essere 600)"
        chmod 600 "$secret_file"
    fi
    
    log_debug "File segreto valido: $secret_file"
    return 0
}

# Export key variables
export PROJECT_PATH DOMAIN SERVER_IP DEV_BOX_NAME NETWORK_MODE TAILNET_NAME SUBDOMAINS