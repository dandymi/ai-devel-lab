#!/bin/bash
# ============================================================================
# /opt/arch/maintenance/cleanup-monthly.sh
# Pulizia mensile mirata del VPS (cache rigenerabili + prune Docker).
# Eseguita da crontab di agent: 0 5 1 * * (primo del mese, 05:00).
# Cosa tocca: cache build/package (uv, pnpm, npm, mise, browser), versioni
# vecchie VS Code server (tieni le 2 recenti), /root/.cache via container
# helper, apt cache/lists, journal archiviati, immagini Docker dangling +
# build cache >7g. NON tocca: container/volumi, stack, progetti, backup,
# immagini Docker in uso (node:20-bookworm non viene rimossa: solo dangling).
# ============================================================================
set -u

MAINT_DIR="${MAINT_DIR:-/opt/arch/maintenance}"
LOG="$MAINT_DIR/cleanup.log"
HELPER_IMAGE="${HELPER_IMAGE:-postgres:18}"
VS_DIR="${VSCODE_SERVER_DIR:-/home/agent/.vscode-server/cli/servers}"

mkdir -p "$MAINT_DIR"
# rotazione semplice del log
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 1048576 ]; then
  tail -c 524288 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
exec >> "$LOG" 2>&1

log() { echo "[$(date -Is)] $*"; }

log "=== inizio pulizia mensile ==="
log "prima: $(df -h / | tail -1)"

# 1) Docker: immagini dangling + build cache più vecchia di 7 giorni
if command -v docker >/dev/null 2>&1; then
  log "docker image prune: $(docker image prune -f 2>&1 | tail -1)"
  if docker buildx version >/dev/null 2>&1; then
    log "docker builder prune (until 168h): $(docker builder prune -f --filter until=168h 2>&1 | tail -1)"
  fi
fi

# 2) Cache degli agenti (utente agent)
for d in \
  /opt/arch/agents/hermes/cache/pnpm \
  /opt/arch/agents/hermes/cache/uv \
  /opt/arch/agents/opencode/home/.cache/mise \
  /opt/arch/agents/pi/home/.npm ; do
  if [ -d "$d" ]; then
    sz="$(du -sh "$d" 2>/dev/null | cut -f1)"
    rm -rf "${d:?}"/* "${d:?}"/.[!.]* 2>/dev/null || true
    log "cache svuotata: $d ($sz)"
  fi
done
mkdir -p /opt/arch/agents/hermes/cache/pnpm /opt/arch/agents/hermes/cache/uv 2>/dev/null || true

# 3) VS Code remote server: tieni le 2 versioni più recenti
if [ -d "$VS_DIR" ]; then
  keep="$(ls -1dt "$VS_DIR"/Stable-* 2>/dev/null | head -2)"
  for d in "$VS_DIR"/Stable-*; do
    [ -d "$d" ] || continue
    case "$keep" in
      *"$d"*) ;;
      *) rm -rf "$d" && log "rimosso VS Code server vecchio: $(basename "$d")" ;;
    esac
  done
  ( cd "$VS_DIR" && ls -1dt Stable-* 2>/dev/null | head -2 | python3 -c 'import sys,json; json.dump([l.strip() for l in sys.stdin if l.strip()], open("lru.json","w"))' ) 2>/dev/null || true
fi

# 4) File root (cache /root, apt, journal archiviato): helper container, niente sudo
if docker image inspect "$HELPER_IMAGE" >/dev/null 2>&1; then
  out="$(docker run --rm -v /:/host "$HELPER_IMAGE" sh -c '
    rm -rf /host/root/.cache/uv /host/root/.cache/pip /host/root/.cache/node-gyp \
           /host/root/.cache/electron /host/root/.cache/ms-playwright \
           /host/root/.cache/camoufox /host/root/.npm
    rm -rf /host/var/cache/apt/archives/* /host/var/cache/apt/*.bin \
           /host/var/lib/apt/lists/* 2>/dev/null
    mkdir -p /host/var/lib/apt/lists/partial
    rm -f /host/var/log/journal/*/system@*.journal 2>/dev/null
    echo "puliti: /root cache, apt cache/lists, journal archiviato"
  ' 2>&1)"
  log "$out"
else
  log "helper image $HELPER_IMAGE assente: salto /root, apt e journal"
fi

sync
log "dopo: $(df -h / | tail -1)"
log "=== fine pulizia mensile ==="
