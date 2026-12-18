#!/bin/bash
# ============================================================================
# ai-devel-lab/script/06-knowledge-shared.sh
# Sincronizza knowledge condivisa con Git
# ============================================================================
# 
# Uso: source .env && ./scripts/06-knowledge-shared.sh
# 
# Sincronizza:
# - Skill degli agenti
# - Script di gestione
# - Knowledge condivisa
# - Documentazione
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
KNOWLEDGE_PATH="${KNOWLEDGE_PATH:-$LAB_ROOT/devel/workspace/.agents/skills/ai-lab-dm}"
DOMAIN="${DOMAIN:-lab.danielemaraschi.it}"

check_env() {
    local required_vars=("PROJECT_PATH")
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

# Aggiorna skill del lab
update_lab_skills() {
    log_info "Aggiornamento skill del lab..."
    
    cd "$KNOWLEDGE_PATH"
    
    # Git status
    if git rev-parse --git-dir > /dev/null 2>&1; then
        log_info "Repo git trovata"
    else
        log_warn "Inizializzo repo git..."
        git init
        git remote add origin "http://gitea:3000/admin/knowledge.git"
    fi
    
    # Aggiungi file
    git add -A
    
    # Commit
    local msg="Knowledge sync $(date +%Y-%m-%d\ %H:%M:%S)"
    if ! git diff-index --quiet HEAD --; then
        git commit -m "$msg"
        log_info "Commit: $msg"
    else
        log_info "Nessun cambiamento"
    fi
}

# Push su Gitea/Git
push_knowledge() {
    log_info "Push knowledge su Git..."
    
    cd "$KNOWLEDGE_PATH"
    
    git push origin main 2>/dev/null || {
        log_warn "Push fallito - verifica credenziali Git"
        git remote -v
    }
}

# Sync script ai-lab-dm
sync_lab_project() {
    log_info "Sync progetto ai-devel-lab..."
    
    cd "$PROJECT_PATH"
    
    # Git status
    if git rev-parse --git-dir > /dev/null 2>&1; then
        log_info "Repo git progetto trovata"
    else
        log_warn "Inizializzo repo git per progetto..."
        git init
        git remote add origin "http://gitea:3000/admin/ai-devel-lab.git"
    fi
    
    # Aggiungi file (escludi .env)
    git add .
    git rm --cached .env 2>/dev/null || true
    
    # Commit
    local msg="AI Dev Lab update $(date +%Y-%m-%d\ %H:%M:%S)"
    if ! git diff-index --quiet HEAD --; then
        git commit -m "$msg"
        log_info "Commit: $msg"
    fi
    
    # Push
    git push origin main 2>/dev/null || {
        log_warn "Push fallito - verifica credenziali Git"
    }
}

# Aggiorna repository condivisi
update_shared_repos() {
    log_info "Aggiornamento repository condivisi..."
    
    # Lista repo agenti
    local agent_repos=(
        "lab-bootstrap"
        "lab-service-management"
        "lab-llm-access"
        "lab-ide-permits"
        "lab-cd-ci-pipeline"
        "lab-data-protection"
        "lab-network-frontdoor"
        "lab-security-and-access"
        "lab-tool-updates"
        "lab-hosted-memory"
        "lab-troubleshooting"
    )
    
    for repo in "${agent_repos[@]}"; do
        log_info "Aggiorno $repo..."
        
        if [[ -d "$KNOWLEDGE_PATH/$repo" ]]; then
            cd "$KNOWLEDGE_PATH/$repo"
            
            if git rev-parse --git-dir > /dev/null 2>&1; then
                git pull origin main 2>/dev/null || true
            fi
        fi
    done
}

# Crea pull request
create_pull_request() {
    log_info "Creazione pull request..."
    
    cd "$KNOWLEDGE_PATH"
    
    local branch="sync-$(date +%Y%m%d-%H%M%S)"
    git checkout -b "$branch" 2>/dev/null || true
    
    update_lab_skills
    push_knowledge
    
    # Crea PR (richiede credenziali)
    log_info "Branch creato: $branch"
    log_info "Crea PR manualmente su Gitea/GitHub"
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - Knowledge sync"
    log_info "=========================================="
    
    check_env
    update_lab_skills
    push_knowledge
    sync_lab_project
    update_shared_repos
    
    log_info "=========================================="
    log_info " Knowledge sincronizzata!"
    log_info "=========================================="
}

main "$@"