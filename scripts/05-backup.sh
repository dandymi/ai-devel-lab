#!/bin/bash
# ============================================================================
# ai-devel-lab/script/05-backup.sh
# Full environment backup system
# ============================================================================
# 
# Usage: source .env && ./scripts/05-backup.sh [--full|--configs|--data]
# 
# Options:
# --full    Full backup (default)
# --configs Configurations only
# --data    Container data only
# --knowledge Shared knowledge only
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
BACKUP_PATH="${BACKUP_PATH:-$LAB_ROOT/backups}"
SECRETS_PATH="${SECRETS_PATH:-$LAB_ROOT/secrets}"
KNOWLEDGE_PATH="${KNOWLEDGE_PATH:-$LAB_ROOT/devel/workspace/.agents/skills/ai-lab-dm}"
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"

# Default backup type
BACKUP_TYPE="${1:---full}"

check_env() {
    local required_vars=("PROJECT_PATH" "BACKUP_PATH")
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

# Create backup directory
setup_backup_dir() {
    log_info "Preparing backup directory..."
    
    mkdir -p "$BACKUP_PATH"
    mkdir -p "$BACKUP_PATH/full"
    mkdir -p "$BACKUP_PATH/configs"
    mkdir -p "$BACKUP_PATH/data"
    mkdir -p "$BACKUP_PATH/knowledge"
    
    log_info "Backup directories ready"
}

# Backup configurations
backup_configs() {
    log_info "Backing up configurations..."
    
    local timestamp=$(date +%Y%m%d_%H%M%S)
    local backup_dir="$BACKUP_PATH/configs/config_$timestamp"
    
    mkdir -p "$backup_dir"
    
    # Configuration files
    cp -r "$PROJECT_PATH"/*.sh "$backup_dir/" 2>/dev/null || true
    cp -r "$PROJECT_PATH"/*.env "$backup_dir/" 2>/dev/null || true
    cp -r "$PROJECT_PATH/config" "$backup_dir/" 2>/dev/null || true
    cp -r "$PROJECT_PATH/docs" "$backup_dir/" 2>/dev/null || true
    cp -r "$PROJECT_PATH/containers/caddy" "$backup_dir/caddy" 2>/dev/null || true
    cp -r "$PROJECT_PATH/containers/litellm" "$backup_dir/litellm" 2>/dev/null || true
    cp -r "$PROJECT_PATH/containers/freellmapi/config" "$backup_dir/freellmapi" 2>/dev/null || true
    
    # System config
    cp -r "$SECRETS_PATH" "$backup_dir/secrets_example" 2>/dev/null || true
    if ls "$SECRETS_PATH"/*.example >/dev/null 2>&1; then
        cp "$SECRETS_PATH"/*.example "$backup_dir/" 2>/dev/null || true
    fi
    
    # Extra stacks (observability, ci): configs and secrets, without data
    local extra
    for extra in monitoring ci; do
        if [ -d "$LAB_ROOT/$extra" ]; then
            mkdir -p "$backup_dir/$extra"
            cp -a "$LAB_ROOT/$extra/docker-compose.yml" "$backup_dir/$extra/" 2>/dev/null || true
            cp -a "$LAB_ROOT/$extra"/*.yml "$LAB_ROOT/$extra"/*.alloy "$LAB_ROOT/$extra"/config.yaml "$LAB_ROOT/$extra"/.env "$backup_dir/$extra/" 2>/dev/null || true
            if [ -d "$LAB_ROOT/$extra/grafana" ]; then
                cp -a "$LAB_ROOT/$extra/grafana" "$backup_dir/$extra/" 2>/dev/null || true
            fi
            log_info "Backed up config for stack $extra"
        fi
    done

    tar -czf "$BACKUP_PATH/configs/config_$timestamp.tar.gz" -C "$backup_dir" .
    rm -rf "$backup_dir"
    
    log_info "Configurations saved to configs/config_$timestamp.tar.gz"
}

# Backup container data
backup_data() {
    log_info "Backing up container data..."
    
    local timestamp=$(date +%Y%m%d_%H%M%S)
    
    # Database PostgreSQL
    log_info "Backing up PostgreSQL database..."
    
    if docker ps | grep -q postgres; then
        docker exec postgres pg_dump -U gitea gitea > "$BACKUP_PATH/data/gitea_$timestamp.sql"
        docker exec multica-db pg_dump -U multica multica > "$BACKUP_PATH/data/multica_$timestamp.sql"
    fi
    
    # Vaultwarden
    log_info "Backing up Vaultwarden..."
    
    if docker ps | grep -q vaultwarden; then
        docker exec vaultwarden /usr/bin/vaultwarden dump > "$BACKUP_PATH/data/vaultwarden_$timestamp.json" 2>/dev/null || true
    fi
    
    # Gitea data
    docker cp gitea:/data "$BACKUP_PATH/data/gitea_data_$timestamp" 2>/dev/null || true
    docker cp multica-db:/var/lib/postgresql/data "$BACKUP_PATH/data/multica_pgdata_$timestamp" 2>/dev/null || true
    
    # Create archive
    tar -czf "$BACKUP_PATH/data/data_$timestamp.tar.gz" -C "$BACKUP_PATH/data" \
        --exclude="*.sql" \
        --exclude="*.tar.gz" \
        "${timestamp//_*/}" 2>/dev/null || true
    
    log_info "Container data saved"
}

# Backup shared knowledge
backup_knowledge() {
    log_info "Backing up shared knowledge..."
    
    local timestamp=$(date +%Y%m%d_%H%M%S)
    local knowledge_path="$KNOWLEDGE_PATH"
    
    if [[ -d "$knowledge_path" ]]; then
        cd "$knowledge_path"
        
        tar -czf "$BACKUP_PATH/knowledge/knowledge_$timestamp.tar.gz" . 2>/dev/null || true
        
        log_info "Knowledge saved to knowledge_knowledge_$timestamp.tar.gz"
    else
        log_warn "Knowledge directory not found: $knowledge_path"
    fi
}

# Full backup
backup_full() {
    log_info "Running full backup..."
    
    backup_configs
    backup_data
    backup_knowledge
    
    # Create full archive
    local timestamp=$(date +%Y%m%d_%H%M%S)
    tar -czf "$BACKUP_PATH/full/full_$timestamp.tar.gz" \
        -C "$BACKUP_PATH/configs" config_$timestamp.tar.gz \
        -C "$BACKUP_PATH/data" data_$timestamp.tar.gz \
        -C "$BACKUP_PATH/knowledge" knowledge_$timestamp.tar.gz \
        2>/dev/null || true
    
    log_info "Full backup created"
}

# Clean up old backups
cleanup_old_backups() {
    log_info "Cleaning up old backups (keep last 7 days)..."
    
    find "$BACKUP_PATH/configs" -name "*.tar.gz" -mtime +7 -delete 2>/dev/null || true
    find "$BACKUP_PATH/data" -name "*.tar.gz" -mtime +7 -delete 2>/dev/null || true
    find "$BACKUP_PATH/knowledge" -name "*.tar.gz" -mtime +7 -delete 2>/dev/null || true
    find "$BACKUP_PATH/full" -name "*.tar.gz" -mtime +7 -delete 2>/dev/null || true
    
    log_info "Backups cleaned"
}

# Verify backup
verify_backup() {
    log_info "Verifying backup..."
    
    local latest_backup=$(ls -t "$BACKUP_PATH/full"/*.tar.gz 2>/dev/null | head -1)
    
    if [[ -f "$latest_backup" ]]; then
        local size=$(du -h "$latest_backup" | cut -f1)
        log_info "Latest backup: $latest_backup ($size)"
        
        # Integrity check
        tar -tzf "$latest_backup" > /dev/null 2>&1 && {
            log_info "Backup verified successfully"
        } || {
            log_error "Backup invalid - integrity error"
        }
    else
        log_warn "No backup found"
    fi
}

#Restore (use with caution)
restore_backup() {
    log_info "Restore option not implemented in this script"
    log_warn "Use: tar -xzf <backup_file> -C $LAB_ROOT"
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - Backup"
    log_info "=========================================="
    
    check_env
    setup_backup_dir
    
    case "$BACKUP_TYPE" in
        --full)
            backup_full
            ;;
        --configs)
            backup_configs
            ;;
        --data)
            backup_data
            ;;
        --knowledge)
            backup_knowledge
            ;;
        *)
            log_error "Unknown option: $BACKUP_TYPE"
            echo "Use: --full|--configs|--data|--knowledge"
            exit 1
            ;;
    esac
    
    cleanup_old_backups
    verify_backup
    
    log_info "=========================================="
    log_info " Backup complete!"
    log_info "=========================================="
}

main "$@"