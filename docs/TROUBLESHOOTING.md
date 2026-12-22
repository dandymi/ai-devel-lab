# TROUBLESHOOTING - Problem Solving

This document covers the most common problems and their solutions.

## Container Startup Problems

### Container does not start

**Symptom:** `docker compose up` fails or containers keep restarting

**Common causes:**
1. Port already in use
2. Missing secret files
3. Wrong configuration

**Solution:**
```bash
# 1. Check ports
netstat -tlnp | grep -E "3000|3050|8081"

# 2. Check secrets
ls -la /opt/arch/secrets/

# 3. Detailed logs
docker compose logs --tail=100 caddy
docker compose logs --tail=100 gitea

# 4. Remove problematic volumes
docker volume prune
docker compose down -v
```

### Out of Memory

**Symptom:** Container crashes with an OOM error

**Solution:**
```bash
# 1. Check RAM
docker stats --no-stream

# 2. Increase swap
sudo swapon --show
free -h

# 3. Limit container resources
# Edit docker-compose.yml:
# deploy:
#   resources:
#     limits:
#       memory: 2G
```

## Git Problems

### Gitea does not connect

**Symptom:** "Connection refused" error when cloning

**Solution:**
```bash
# 1. Check Gitea
curl -I http://localhost:3000

# 2. Check Docker network
docker network ls
docker network inspect ai-devel-lab_devel

# 3. Restart Gitea
docker compose restart gitea

# 4. Check DB
docker exec db-postgres pg_isready -U gitea
docker logs gitea | grep -i "database"
```

### SSH connection error

**Symptom:** `ssh: connect to host ... port 22: Connection refused`

**Solution:** distinguish based on `NETWORK_MODE` in `.env` (`ai-devel-lab config get NETWORK_MODE`):
```bash
# With NETWORK_MODE=tailscale (recommended): the server is reachable only from the tailnet
tailscale status
sudo tailscale up --auth-token <TOKEN>

# With NETWORK_MODE=direct (no Tailscale): check the server's IP/hostname and ports
ssh -v agent@<SERVER_IP> -p <SSH_PORT>

# Common
sudo ufw status
sudo systemctl status sshd
nc -vz <SERVER_IP> <SSH_PORT>
```

## LLM Problems

### Provider not responding

**Symptom:** "401 Unauthorized" or "timeout" error

**Solution:**
```bash
# 1. Check API keys
source .env
echo $OPENAI_API_KEY | head -c 10

# 2. Direct API test
curl -H "Authorization: Bearer $OPENAI_API_KEY" \
     https://api.openai.com/v1/models

# 3. Check LiteLLM
curl http://localhost:3050/health

# 4. Logs
docker compose logs litellm
```

### LiteLLM does not initialize the provider

**Symptom:** Provider not visible in the dashboard

**Solution:**
```bash
# 1. Check config
docker exec litellm cat /app/config.yaml

# 2. Check environment variables
docker exec litellm env | grep -i key

# 3. Restart container
docker restart litellm

# 4. Update config
./scripts/08-llm-providers.sh update-config
```

### Model not found or empty `/v1/models` (wildcard + Model Discovery)

**Symptom:** `model=...` responds 404/model not found, or `/v1/models` does not list the expected models.

**Cause and solution:**
- The config read by LiteLLM is `/app/config.yaml` (bind mount of `/opt/arch/gateway/config.yaml`), not
  `/app/.litellm/config.yaml`. After every change:
  `docker exec litellm python -c "import yaml; yaml.safe_load(open('/app/config.yaml'))"` and then
  `cd /opt/arch/gateway && docker compose restart litellm` (the config is re-read at boot).
- **Wildcard** routes: an entry `model_name: "<prefix>/*"` covers the provider's entire catalog
  (11 providers with a key: `freellmapi`, `gemini`, `groq`, `openrouter`, `nvidia_nim`, `mistral`, `minimax`,
  `zai`, `huggingface`, `vercel_ai_gateway`, `opencode-zen`). The request must use the full name
  `model: "<prefix>/<upstream-id>"` (e.g. `freellmapi/deepseek-v4.1-flash-1017`), not just the id.
- The list in `/v1/models` for wildcard routes requires `litellm_settings.check_provider_endpoint: true`
  (Model Discovery, ~1420 models in ~3 s). Without the flag the wildcard routes but does not list.
- Virtual key with `models: ["*"]` → empty `/v1/models` (200, `data: []`): update to `models: []`
  (`POST /key/update`).
- 402/403/429 on `provider/id` with correct routing = upstream account credit/quota (minimax, zai,
  huggingface, vercel_ai_gateway, opencode-zen, mistral) or FreeLLMAPI free-tier rate limit: the LiteLLM
  error mentions `model group '<prefix>/<id>'`.
- Quick check:
  `curl -s http://127.0.0.1:3050/v1/models -H "Authorization: Bearer $MASTER_KEY" | python3 -c "import sys,json;print(len(json.load(sys.stdin)['data']))"`
  and a chat on `model=auto` or `model=freellmapi/auto`.

## Backup Problems

### Backup fails

**Symptom:** "Permission denied" or "No space left" error

**Solution:**
```bash
# 1. Check disk space
df -h /opt/arch

# 2. Check permissions
ls -la /opt/arch/backups/
ls -la /opt/arch/secrets/

# 3. Create directories
sudo mkdir -p /opt/arch/backups/{configs,data,knowledge}
sudo chown agent:agent /opt/arch/backups -R
sudo chmod 755 /opt/arch/backups

# 4. Run a manual backup
source .env
./scripts/05-backup.sh --full --verbose
```

### Restore failed

**Symptom:** Database does not restore

**Solution:**
```bash
# 1. Check the backup file
ls -la /opt/arch/backups/data/

# 2. Check integrity
tar -tzf /opt/arch/backups/full/latest.tar.gz | head

# 3. Gradual restore
# Config first, then data

# 4. Review logs
docker compose logs db-postgres | tail -50
```

## IDE Tunneling Problems

### VS Code does not connect

**Symptom:** "Server execution failed" or timeout

**Solution:**
```bash
# 1. Test the SSH connection
ssh -v -F config/ssh-config dev-vscode

# 2. Check the port in the container
docker exec dev ss -tlnp | grep 8081

# 3. Check forward
cat /proc/sys/net/ipv4/ip_forward

# 4. Restart the tunnel
ssh -O exit dev-tunnel 2>/dev/null || true
ssh -F config/ssh-config dev-tunnel
```

### Orca AppImage disconnect

**Symptom:** Connection lost after a short time

**Solution:**
```bash
# 1. Increase the SSH timeout
# In config/ssh-config add:
# ServerAliveInterval 30
# ServerAliveCountMax 3

# 2. Check keepalive
sudo sysctl net.core.somaxconn=65535

# 3. Restart the Orca tunnel
./config/orca-setup.sh
```

## Caddy/TLS Problems

### Certificate not generated

**Symptom:** "tls: failed to obtain certificate"

**Solution:**
```bash
# 1. Check DNS
dig CNAME git.lab.danielemaraschi.it

# 2. Check the deSEC token
cat /opt/arch/secrets/le_desec_token | head -c 20

# 3. Caddy logs
docker compose logs caddy

# 4. Force renewal
docker exec caddy reload --config /etc/caddy/Caddyfile

# 5. Check the Caddyfile
cat /opt/arch/devel/workspace/myrepos/ai-devel-lab/containers/caddy/Caddyfile
```

### Mixed Content Error

**Symptom:** "Your connection is not private"

**Solution:**
```bash
# 1. Check ports
docker compose port caddy 4430

# 2. Check the HTTP->HTTPS redirect
# Make sure the Caddyfile has TLS configured

# 3. Clear the browser cache
# run: docker system prune -a
```

## Multica Problems

### Agents do not register

**Symptom:** Agent appears offline in the panel

**Solution:**
```bash
# 1. Check the backend
curl http://localhost:8080/health

# 2. Check the DB
docker exec multica-db pg_isready

# 3. Agent logs
docker logs opencode
docker logs codex
docker logs hermes

# 4. Restart
docker compose restart multica-backend
```

## System-wide Debug

### Unified debug script

```bash
#!/bin/bash
# debug-all.sh

echo "=== System ==="
uname -a
docker --version
docker compose version

echo "=== Network ==="
tailscale status
docker network ls | grep ai-devel-lab

echo "=== Containers ==="
docker compose ps

echo "=== Space ==="
df -h /opt/arch
docker system df

echo "=== Memory ==="
free -h

echo "=== Recent logs ==="
for svc in caddy gitea litellm dev; do
    echo "--- $svc ---"
    docker compose logs --tail=5 $svc
done
```

### Useful commands

```bash
# Docker debug
docker system df                    # Space
docker inspect <container>         # Container details
docker exec -it <container> bash   # Container shell

# Network debug
docker network inspect <network>
ip addr show
tailscale status

# File debug
ls -la /opt/arch/secrets/
df -h /opt/arch
```

## Contacts and Support

If the problems persist:

1. **Check service state:** `docker compose ps`
2. **Check logs:** `docker compose logs <service>`
3. **Check the documentation:** `docs/TROUBLESHOOTING.md`
4. **Update:** `./scripts/04-aggiornamenti.sh`
5. **Backup:** `./scripts/05-backup.sh --full`
