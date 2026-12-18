#!/bin/bash
# ============================================================================
# ai-devel-lab/script/07-cd-ci-pipeline.sh
# Configurazione pipeline CI/CD
# ============================================================================
# 
# Uso: source .env && ./scripts/07-cd-ci-pipeline.sh [install|update|status]
# 
# Opzioni:
# install   Installa workflow CI/CD
# update    Aggiorna workflow esistenti
# status    Mostra stato pipeline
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

# Default action
ACTION="${1:-install}"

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

# Installa workflow CI/CD
install_workflow() {
    log_info "Installazione workflow CI/CD..."
    
    mkdir -p "$PROJECT_PATH/.github/workflows"
    
    # CI workflow
    cat > "$PROJECT_PATH/.github/workflows/ci.yml" << 'CIWORKFLOW_EOF'
name: CI

on:
  push:
    branches: [ main ]
  pull_request:
    branches: [ main ]

jobs:
  lint:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Set up Python
      uses: actions/setup-python@v5
      with:
        python-version: '3.11'
    
    - name: Lint shell scripts
      run: |
        find . -name "*.sh" -exec shellcheck {} \;
    
    - name: Lint Python
      run: |
        pip install ruff
        ruff check .
    
  test:
    runs-on: ubuntu-latest
    needs: lint
    
    strategy:
      matrix:
        shell: [bash, sh]
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Test shell scripts
      run: |
        bash -n scripts/*.sh
        shellcheck scripts/*.sh
    
  build:
    runs-on: ubuntu-latest
    needs: test
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Docker Build Test
      run: |
        docker build -t ai-devel-lab:test .
    
    - name: Clean up
      if: always()
      run: |
        docker rmi ai-devel-lab:test
CIWORKFLOW_EOF

    # Deploy workflow
    cat > "$PROJECT_PATH/.github/workflows/deploy.yml" << 'DEPLOYWORKFLOW_EOF'
name: Deploy

on:
  release:
    types: [published]
  workflow_dispatch:

jobs:
  deploy:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Deploy to VPS
      uses: appleboy/ssh-action@v1.0.0
      with:
        host: ${{ secrets.VPS_HOST }}
        username: ${{ secrets.VPS_USER }}
        key: ${{ secrets.SSH_KEY }}
        script: |
          cd /opt/arch/devel/workspace/myrepos/ai-devel-lab
          git pull origin main
          source .env
          ./scripts/04-aggiornamenti.sh
DEPLOYWORKFLOW_EOF
    sed -i "s|/opt/arch|$LAB_ROOT|g" "$PROJECT_PATH/.github/workflows/deploy.yml"

    # CD workflow
    cat > "$PROJECT_PATH/.github/workflows/cd.yml" << 'CDWORKFLOW_EOF'
name: CD

on:
  push:
    branches: [ main ]

jobs:
  deploy:
    runs-on: ubuntu-latest
    if: github.ref == 'refs/heads/main'
    
    environment:
      name: production
      url: https://lab.danielemaraschi.it
    
    steps:
    - uses: actions/checkout@v4
    
    - name: Deploy SSH
      uses: appleboy/ssh-action@v1.0.0
      with:
        host: ${{ secrets.VPS_HOST }}
        username: ${{ secrets.VPS_USER }}
        key: ${{ secrets.SSH_KEY }}
        script: |
          cd /opt/arch/devel/workspace/myrepos/ai-devel-lab
          
          # Backup before deploy
          ./scripts/05-backup.sh --configs
          
          # Update
          git pull origin main
          docker compose pull
          docker compose up -d --remove-orphans
          
          # Post deploy
          ./scripts/06-knowledge-shared.sh
CDWORKFLOW_EOF
    sed -i "s|/opt/arch|$LAB_ROOT|g" "$PROJECT_PATH/.github/workflows/cd.yml"

    # Dependabot configuration
    cat > "$PROJECT_PATH/.github/dependabot.yml" << 'DEPENDABOT_EOF'
version: 2
updates:
  - package-ecosystem: "github-actions"
    directory: "/"
    schedule:
      interval: "weekly"
    open-pull-requests-limit: 10
  
  - package-ecosystem: "docker"
    directory: "/"
    schedule:
      interval: "weekly"
    open-pull-requests-limit: 5
DEPENDABOT_EOF

    log_info "Workflow CI/CD installati"
}

# Aggiorna workflow
update_workflow() {
    log_info "Aggiornamento workflow CI/CD..."
    
    install_workflow
    
    cd "$PROJECT_PATH"
    
    if git rev-parse --git-dir > /dev/null 2>&1; then
        git add .github/workflows/
        git commit -m "Update CI/CD workflows" 2>/dev/null || true
        log_info "Workflow aggiornati"
    fi
}

# Mostra stato pipeline
show_status() {
    log_info "Stato pipeline..."
    
    echo ""
    echo "Workflow configurati:"
    echo "  - .github/workflows/ci.yml"
    echo "  - .github/workflows/deploy.yml"
    echo "  - .github/workflows/cd.yml"
    echo ""
    echo "Secrets richiesti:"
    echo "  - VPS_HOST"
    echo "  - VPS_USER"
    echo "  - SSH_KEY"
    echo ""
    echo "Per verificare lo stato:"
    echo "  - GitHub Actions Dashboard"
    echo "  - docker compose logs"
}

# Main
main() {
    log_info "=========================================="
    log_info " ai-devel-lab - CI/CD Pipeline"
    log_info "=========================================="
    
    check_env
    
    case "$ACTION" in
        install)
            install_workflow
            ;;
        update)
            update_workflow
            ;;
        status)
            show_status
            ;;
        *)
            log_error "Azione sconosciuta: $ACTION"
            echo "Usa: install|update|status"
            exit 1
            ;;
    esac
    
    log_info "=========================================="
    log_info " Pipeline configurata!"
    log_info "=========================================="
}

main "$@"