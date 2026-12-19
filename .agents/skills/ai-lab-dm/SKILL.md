---
name: ai-lab-dm
description: "AI Lab di Daniele Maraschi (VPS /opt/arch): percorso di avvio, gestione ordinaria, servizi e supporto."
---

# AI Lab DM — indice task-oriented

Laboratorio personale di sviluppo/AI su VPS Hostinger `srv1619230` («vps-ubuntu», tailnet `jackalope-inanga`).
Questa categoria riunisce le competenze condivise di tutti gli agenti (hermes, opencode, pi, codex) sotto
\`.agents/skills/ai-lab-dm/`. Le skill sono organizzate per **tipo di task/servizio**, non per prodotto:
seguono il ciclo di vita del lab, dall'avvio su una macchina nuova alla gestione corrente fino ai servizi di supporto.

## Percorso consigliato

### 1. Avvio / ricostruzione

| Skill | Task |
|-------|------|
| `lab-bootstrap/SKILL.md` | Portare una macchina nuova allo stato operativo completo: host, Tailscale, DNS, `/opt/arch`, segreti, stack, rete, verifica. |

### 2. Gestione ordinaria

| Skill | Task |
|-------|------|
| `lab-service-management/SKILL.md` | Operare sugli stack: SSH, compose, modifiche di servizi/config, Caddy, test, recreate sicuri, pulizia, verifica finale. |
| `lab-tool-updates/SKILL.md` | Aggiornare tool e immagini alle ultime release. |
| `lab-host-maintenance/SKILL.md` | Manutenzione dell'host: swap/zswap, disco, servizi systemd. |
| `lab-documentation/SKILL.md` | Dopo ogni modifica: aggiornare lab page, ARCHITETTURA.md, INVENTARIO-VPS.md. |

### 3. Servizi del lab

| Skill | Tipo di servizio |
|-------|------------------|
| `lab-network-frontdoor/SKILL.md` | Ingresso e rete: Tailscale/MagicDNS, DNS deSEC, Caddy :4430/TLS. |
| `lab-agent-development/SKILL.md` | Ambiente di sviluppo per agenti: workspace condiviso, Gitea/GitHub. |
| `lab-agent-workbench/SKILL.md` | Interfacce umane: Multica, ADE, VS Code/ACP, Orca. |
| `lab-llm-access/SKILL.md` | Accesso ai modelli: LiteLLM, FreeLLMAPI, chiavi virtuali. |

### 4. Servizi di supporto

| Skill | Task |
|-------|------|
| `lab-data-protection/SKILL.md` | Backup/restore: dati critici, strategia a livelli. |
| `lab-security-and-access/SKILL.md` | Sicurezza e accessi: segreti, token, permessi. |
| `lab-troubleshooting/SKILL.md` | Diagnosi per sintomi: servizi giù, 502/503, DNS/TLS. |
| `lab-shared-memory/SKILL.md` | Memoria condivisa tra agenti. |
| `lab-handoff/SKILL.md` | Continuità tra agenti. |

### 5. AI Dev Lab (nuovo)

| Script | Descrizione |
|--------|-------------|
| `bin/ai-devel-lab` | CLI unica `ai-devel-lab`: menu, status (config/lab-state.json), run 01-09, moduli (`modules`, `module <nome> status|apply|up|stop|logs|priority`, `plan`, `apply` in ordine di priorità), doctor, shell, json, config interattivo a moduli (`config` / list/show/get/set/reset/validate/edit); local o remote via SSH |
| `scripts/01-config-iniziale.sh` | Configurazione iniziale server |
| `scripts/02-creazione-containers.sh` | Deploy stack Docker |
| `scripts/03-config-finale.sh` | Configurazione post-deploy |
| `scripts/04-aggiornamenti.sh` | Aggiorna componenti |
| `scripts/05-backup.sh` | Backup completo |
| `scripts/06-knowledge-shared.sh` | Sync knowledge con Gitea |
| `scripts/07-cd-ci-pipeline.sh` | Pipeline CI/CD |
| `scripts/08-llm-providers.sh` | Gestione provider LLM |
| `scripts/09-ide-permesi.sh` | Configurazione IDE/ADE remoti |
| `scripts/10-observability.sh` | Stack osservabilità: Prometheus, Grafana, Loki, Alloy, node-exporter, cAdvisor |
| `scripts/11-ci-runner.sh` | Runner Gitea Actions (act_runner): stack ci |

## Regole trasversali

- Tutto sotto `/opt/arch`, uno stack per gruppo; dati solo in bind mount.
- Un network Docker per gruppo (`infra`, `common`, `devel`, `agents`, `ade`, `gateway`).
- Porte solo su `127.0.0.1` o IP tailnet `100.89.99.65`; mai `0.0.0.0`.
- Segreti in `/opt/arch/secrets` (600) e `.env` (600); mai in chat o log.
- Dopo ogni modifica alla documentazione: aggiornare lab page, ARCHITETTURA.md, INVENTARIO-VPS.md.

## Verifica

```bash
for d in infra common devel agents gateway ade; do (cd /opt/arch/$d && docker compose config -q && echo "$d ok"); done
docker ps --format '{{.Names}} {{.Status}}' | sort
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
```
