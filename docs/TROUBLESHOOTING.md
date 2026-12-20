# TROUBLESHOOTING - Risoluzione Problemi

Questo documento copre i problemi più comuni e le loro soluzioni.

## Problemi di Avvio Container

### Container non si avvia

**Sintomo:** `docker compose up` fallisce o container si riavviano continuamente

**Cause comuni:**
1. Porta già in uso
2. File segreti mancanti
3. Configurazione errata

**Soluzione:**
```bash
# 1. Verifica porte
netstat -tlnp | grep -E "3000|3050|8081"

# 2. Verifica segreti
ls -la /opt/arch/secrets/

# 3. Logs dettagliati
docker compose logs --tail=100 caddy
docker compose logs --tail=100 gitea

# 4. Rimuovi volumi problematici
docker volume prune
docker compose down -v
```

### Out of Memory

**Sintomo:** Container crasha con errore OOM

**Soluzione:**
```bash
# 1. Verifica RAM
docker stats --no-stream

# 2. Aumenta swap
sudo swapon --show
free -h

# 3. Limita risorse container
# Modifica docker-compose.yml:
# deploy:
#   resources:
#     limits:
#       memory: 2G
```

## Problemi Git

### Gitea non si connette

**Sintomo:** Error "Connection refused" quando si clona

**Soluzione:**
```bash
# 1. Verifica Gitea
curl -I http://localhost:3000

# 2. Verifica rete Docker
docker network ls
docker network inspect ai-devel-lab_devel

# 3. Riavvia Gitea
docker compose restart gitea

# 4. Controlla DB
docker exec db-postgres pg_isready -U gitea
docker logs gitea | grep -i "database"
```

### Error SSH connessione

**Sintomo:** `ssh: connect to host ... port 22: Connection refused`

**Soluzione:** distingui in base a `NETWORK_MODE` nel `.env` (`ai-devel-lab config get NETWORK_MODE`):
```bash
# Con NETWORK_MODE=tailscale (consigliato): il server è raggiungibile solo dal tailnet
tailscale status
sudo tailscale up --auth-token <TOKEN>

# Con NETWORK_MODE=direct (nessun Tailscale): verifica IP/hostname e porte del server
ssh -v agent@<SERVER_IP> -p <SSH_PORT>

# Comuni
sudo ufw status
sudo systemctl status sshd
nc -vz <SERVER_IP> <SSH_PORT>
```

## Problemi LLM

### Provider non risponde

**Sintomo:** Error "401 Unauthorized" o "timeout"

**Soluzione:**
```bash
# 1. Verifica chiavi API
source .env
echo $OPENAI_API_KEY | head -c 10

# 2. Test API diretto
curl -H "Authorization: Bearer $OPENAI_API_KEY" \
     https://api.openai.com/v1/models

# 3. Verifica LiteLLM
curl http://localhost:3050/health

# 4. Logs
docker compose logs litellm
```

### LiteLLM non inizializza provider

**Sintomo:** Provider non visibile in dashboard

**Soluzione:**
```bash
# 1. Controlla config
docker exec litellm cat /app/config.yaml

# 2. Verifica variabili d'ambiente
docker exec litellm env | grep -i key

# 3. Riavvia container
docker restart litellm

# 4. Aggiorna config
./scripts/08-llm-providers.sh update-config
```

### Modello non trovato o `/v1/models` vuoto (wildcard + Model Discovery)

**Sintomo:** `model=...` risponde 404/model not found, oppure `/v1/models` non elenca i modelli attesi.

**Causa e soluzione:**
- La config letta da LiteLLM è `/app/config.yaml` (bind mount di `/opt/arch/gateway/config.yaml`), non
  `/app/.litellm/config.yaml`. Dopo ogni modifica:
  `docker exec litellm python -c "import yaml; yaml.safe_load(open('/app/config.yaml'))"` e poi
  `cd /opt/arch/gateway && docker compose restart litellm` (la config si rilegge al boot).
- Rotte **wildcard**: una voce `model_name: "<prefisso>/*"` copre tutto il catalogo del provider
  (11 provider con chiave: `freellmapi`, `gemini`, `groq`, `openrouter`, `nvidia_nim`, `mistral`, `minimax`,
  `zai`, `huggingface`, `vercel_ai_gateway`, `opencode-zen`). La richiesta deve usare il nome completo
  `model: "<prefisso>/<id-upstream>"` (es. `freellmapi/deepseek-v4.1-flash-1017`), non il solo id.
- L'elenco in `/v1/models` per le rotte wildcard richiede `litellm_settings.check_provider_endpoint: true`
  (Model Discovery, ~1420 modelli in ~3 s). Senza il flag la wildcard instrada ma non elenca.
- Chiave virtuale con `models: ["*"]` → `/v1/models` vuoto (200, `data: []`): aggiornare a `models: []`
  (`POST /key/update`).
- 402/403/429 su `provider/id` con routing corretto = credito/quota dell'account upstream (minimax, zai,
  huggingface, vercel_ai_gateway, opencode-zen, mistral) o rate-limit free-tier di FreeLLMAPI: l'errore
  LiteLLM cita `model group '<prefisso>/<id>'`.
- Verifica rapida:
  `curl -s http://127.0.0.1:3050/v1/models -H "Authorization: Bearer $MASTER_KEY" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['data']))"`
  e una chat su `model=auto` oppure `model=freellmapi/auto`.

## Problemi Backup

### Backup fallisce

**Sintomo:** Error "Permission denied" o "No space left"

**Soluzione:**
```bash
# 1. Verifica spazio disco
df -h /opt/arch

# 2. Verifica permessi
ls -la /opt/arch/backups/
ls -la /opt/arch/secrets/

# 3. Crea directory
sudo mkdir -p /opt/arch/backups/{configs,data,knowledge}
sudo chown agent:agent /opt/arch/backups -R
sudo chmod 755 /opt/arch/backups

# 4. Esegui backup manuale
source .env
./scripts/05-backup.sh --full --verbose
```

### Ripristino fallito

**Sintomo:** Database non si ripristina

**Soluzione:**
```bash
# 1. Verifica file backup
ls -la /opt/arch/backups/data/

# 2. Controlla integrità
tar -tzf /opt/arch/backups/full/latest.tar.gz | head

# 3. Ripristino graduale
# Prima config, poi dati

# 4. Log ripasso
docker compose logs db-postgres | tail -50
```

## Problemi Tunneling IDE

### VS Code non si connette

**Sintomo:** "Server execution failed" o timeout

**Soluzione:**
```bash
# 1. Test connessione SSH
ssh -v -F config/ssh-config dev-vscode

# 2. Verifica porta nel container
docker exec dev ss -tlnp | grep 8081

# 3. Controlla forward
cat /proc/sys/net/ipv4/ip_forward

# 4. Riavvia tunnel
ssh -O exit dev-tunnel 2>/dev/null || true
ssh -F config/ssh-config dev-tunnel
```

### Orca AppImage disconnect

**Sintomo:** Connessione persa dopo poco tempo

**Soluzione:**
```bash
# 1. Aumenta timeout SSH
# In config/ssh-config aggiungi:
# ServerAliveInterval 30
# ServerAliveCountMax 3

# 2. Verifica keepalive
sudo sysctl net.core.somaxconn=65535

# 3. Riavvia tunnel Orca
./config/orca-setup.sh
```

## Problemi Caddy/TLS

### Certificato non si genera

**Sintomo:** "tls: failed to obtain certificate"

**Soluzione:**
```bash
# 1. Verifica DNS
dig CNAME git.lab.danielemaraschi.it

# 2. Verifica deSEC token
cat /opt/arch/secrets/le_desec_token | head -c 20

# 3. Logs Caddy
docker compose logs caddy

# 4. Forza rinnovo
docker exec caddy reload --config /etc/caddy/Caddyfile

# 5. Controlla file Caddyfile
cat /opt/arch/devel/workspace/myrepos/ai-devel-lab/containers/caddy/Caddyfile
```

### Mixed Content Error

**Sintomo:** "Your connection is not private"

**Soluzione:**
```bash
# 1. Verifica porte
docker compose port caddy 4430

# 2. Controlla HTTP->HTTPS redirect
# Assicurati Caddyfile ha TLS configurato

# 3. Pulisci cache browser
# esegui: docker system prune -a
```

## Problemi Multica

### Agenti non si registrano

**Sintomo:** Agent appare offline in pannello

**Soluzione:**
```bash
# 1. Verifica backend
curl http://localhost:8080/health

# 2. Verifica DB
docker exec multica-db pg_isready

# 3. Logs agenti
docker logs opencode
docker logs codex
docker logs hermes

# 4. Riavvia
docker compose restart multica-backend
```

## Debug System-wide

### Script di debug unificato

```bash
#!/bin/bash
# debug-all.sh

echo "=== Sistema ==="
uname -a
docker --version
docker compose version

echo "=== Rete ==="
tailscale status
docker network ls | grep ai-devel-lab

echo "=== Contineri ==="
docker compose ps

echo "=== Spazio ==="
df -h /opt/arch
docker system df

echo "=== Memoria ==="
free -h

echo "=== Logs recenti ==="
for svc in caddy gitea litellm dev; do
    echo "--- $svc ---"
    docker compose logs --tail=5 $svc
done
```

### Comandi utili

```bash
# Debug Docker
docker system df                    # Spazio
docker inspect <container>         # Dettagli container
docker exec -it <container> bash   # Shell container

# Debug rete
docker network inspect <network>
ip addr show
tailscale status

# Debug file
ls -la /opt/arch/secrets/
df -h /opt/arch
```

## Contatti e Supporto

Se i problemi persistono:

1. **Verifica stato servizi:** `docker compose ps`
2. **Controlla log:** `docker compose logs <service>`
3. **Verifica documentazione:** `docs/TROUBLESHOOTING.md`
4. **Aggiorna:** `./scripts/04-aggiornamenti.sh`
5. **Backup:** `./scripts/05-backup.sh --full`