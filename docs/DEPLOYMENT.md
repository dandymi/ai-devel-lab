# DEPLOYMENT - Guida al Deployment

## Prerequisiti

### 1. Server VPS

- Ubuntu 24.04 LTS
- Minimo 2 vCPU, 8 GB RAM, 100 GB SSD
- Accesso SSH con chiave (utente `agent` in gruppo `docker`)
- Dominio con sottozona delegata a deSEC
- Accesso al server: SSH diretto va bene (`NETWORK_MODE=direct`); Tailscale (`NETWORK_MODE=tailscale`, consigliato) è opzionale

### 2. Account Servizi

| Servizio | Descrizione | Dove ottenere |
|----------|-------------|---------------|
| deSEC API Token | Per ACME certificates | https://desec.io |
| Tailscale Auth Key | (Opzionale, consigliato) solo con `NETWORK_MODE=tailscale` | https://tailscale.com |
| FreeLLMAPI Key | (Opzionale) Provider LLM | https://freellmapi.co |
| API Keys LLM | OpenAI, Groq, Google, Anthropic | Rispettivi portal |

### 3. Struttura Directory

```bash
/opt/arch/
├── secrets/           # File segreti (600)
├── backups/           # Cartella backup
├── devel/
│   └── workspace/
│       └── myrepos/
│           └── ai-devel-lab/
└── infra/             # Caddy, vault, roundcube
```

## Processo di Deployment

### Fase 1: Configurazione Iniziale

```bash
# 1. Accedi al server
ssh -i ~/.ssh/ed25519.hostinger.agent vps-agent

# 2. Naviga verso il progetto
cd /opt/arch/devel/workspace/myrepos/ai-devel-lab

# 3. Configura variabili
cp config/config.example.env .env
nano .env  # Modifica con i tuoi valori

# 4. Esegui configurazione iniziale
source .env && ./scripts/01-config-iniziale.sh
```

### Fase 2: Creazione Container

```bash
# Genera segreti Docker
source .env && ./scripts/02-creazione-containers.sh generate-secrets

# Deploy containers
source .env && ./scripts/02-creazione-containers.sh deploy

# Verifica
docker compose ps
docker compose logs -f
```

### Fase 3: Configurazione Finale

```bash
# Configurazione post-deploy
source .env && ./scripts/03-config-finale.sh

# Verifica servizi
curl -I http://localhost:3000  # Gitea
curl -I http://localhost:3050  # LiteLLM
curl -I http://localhost:8081  # Dev Box

# Configura Gitea iniziale
# Visita: http://<IP>:3000/setup
```

## Configurazione DNS

### Sottodomini richiesti

| Sottodominio | Servizio | Porta |
|--------------|----------|-------|
| lab.        | Dev Box | 8081 |
| git.        | Gitea | 3000 |
| vault.      | Vaultwarden | 80 |
| mail.       | Roundcube | variabile |

### Configurazione deSEC

```bash
# 1. Accedi a deSEC dashboard
# 2. Vai su Zones → lab.danielemaraschi.it
# 3. Aggiungi record TXT per ACME:
#    _acme-challenge.lab.danielemaraschi.it
# 4. (solo se NETWORK_MODE=tailscale) Configura Tailscale
```

## Aggiornamento

### Aggiornamento automatico

```bash
# Aggiorna tutti i componenti
source .env && ./scripts/04-aggiornamenti.sh
```

### Aggiornamento parziale

```bash
# Solo immagini Docker
docker compose pull
docker compose up -d --remove-orphans

# Solo tool dev
docker exec dev bash -c "pip install --upgrade <tool>"
```

## Backup

### Esecuzione backup

```bash
# Backup completo
source .env && ./scripts/05-backup.sh --full

# Solo configurazioni
source .env && ./scripts/05-backup.sh --configs

# Solo dati
source .env && ./scripts/05-backup.sh --data
```

### Ripristino backup

```bash
# Estrai backup
tar -xzf /opt/arch/backups/full/latest.tar.gz -C /

# Ripristina database
docker exec -i postgres pg_restore -U gitea gitea < /path/to/gitea.sql
```

## Accesso IDE/ADE

### VS Code Remote SSH

```bash
# Configurazione SSH
Host dev-lab
    HostName 100.89.99.65
    User agent
    Port 22
    ForwardAgent yes
```

### Orca AppImage

1. Apri Orca (AppImage)
2. Configura Remote Dev:
   - Host: dev-lab
   - Workspace: /opt/arch/devel/workspace

### Tunnel manuale

```bash
# Crea tunnel
ssh -L 8081:localhost:8081 -i ~/.ssh/ed25519.hostinger.agent agent@100.89.99.65

# Accessi
# Dev Box: http://localhost:8081
# Gitea: http://localhost:3000
# Vaultwarden: http://localhost:8200
```

## Risoluzione Problemi

### Container non si avvia

```bash
# Verifica logs
docker compose logs <service>

# Verifica porte
netstat -tlnp | grep <porta>

# Riavvia servizio
docker compose restart <service>
```

### Gitea non accessibile

```bash
# Verifica DB
docker exec db-postgres pg_isready -U gitea

# Logs
docker compose logs gitea

# Riavvia
docker compose restart gitea
```

### LiteLLM errore

```bash
# Verifica config
docker exec litellm cat /app/config.yaml

# Logs
docker compose logs litellm

# Test endpoint
curl http://localhost:3050/health/liveliness
# Catalogo (wildcard + Model Discovery): deve elencare ~1420 modelli
curl -s http://127.0.0.1:3050/v1/models -H "Authorization: Bearer $LITELLM_MASTER_KEY" | head -c 200
```
La config montata è `/opt/arch/gateway/config.yaml` → `/app/config.yaml`: si rilegge solo al riavvio
(`docker compose restart litellm`). Rotte wildcard `provider/*` e discovery sono descritte in
`docs/TROUBLESHOOTING.md` §«Modello non trovato o /v1/models vuoto».

### Backup fallito

```bash
# Verifica spazio disco
df -h /opt/arch

# Verifica permessi
ls -la /opt/arch/backups/
ls -la /opt/arch/secrets/

# Crea manualmente
mkdir -p /opt/arch/backups/{configs,data,knowledge}
```

## Monitoraggio

### Portainer

Dashboard: http://localhost:9000

```bash
# Stato container
docker compose ps

# Uso risorse
docker stats

# Log recenti
docker compose logs --tail=100
```

### Health checks

```bash
# Verifica tutti i servizi
for svc in caddy gitea db-postgres litellm dev vaultwarden; do
    echo "=== $svc ==="
    docker inspect $svc --format='{{.State.Status}}'
done
```

## Sicurezza

### Permessi file critici

```bash
# Segreti
chmod 600 /opt/arch/secrets/*

# Config .env
chmod 600 .env

# SSH keys
chmod 600 ~/.ssh/id_*
chmod 644 ~/.ssh/*.pub
```

### Aggiorna regolarmente

```bash
# Aggiorna immagini
docker image prune -a

# Pulisci vecchi backup
find /opt/arch/backups -name "*.tar.gz" -mtime +30 -delete
```