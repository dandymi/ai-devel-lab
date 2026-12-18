# Moduli concettuali dell'architettura

L'architettura del lab è organizzata in **moduli concettuali** indipendenti, dichiarati in
`config/modules.conf`. Ogni modulo raggruppa i passi (script `01..09`) e/o i servizi Docker
Compose che realizzano una parte dell'architettura, ha una **priorità** (ordine di esecuzione)
e delle **dipendenze** esplicite.

```
nome|priorita|dipendenze|passi|servizi|descrizione
```

## Elenco moduli

| Modulo | Priorità | Dipende da | Passi | Servizi | Descrizione |
|---|---:|---|---|---|---|
| `host` | 10 | — | 01 | — | Host: prerequisiti OS, utente docker, directory, UFW, Tailscale |
| `stack` | 20 | host | 02 | — | Stack: docker-compose, reti, Caddy/TLS, segreti, deploy |
| `configure` | 30 | stack | 03 | — | Configurazione post-deploy (git, reti, LLM, Vault, Gitea, Tailscale) |
| `network` | 40 | configure | — | `caddy` | Frontdoor web e certificati TLS |
| `data` | 45 | configure | — | `db-postgres`, `multica-db` | Database condivisi |
| `llm` | 50 | configure | — | `litellm`, `freellmapi` | Gateway LLM e router provider |
| `git` | 60 | configure | — | `gitea` | Registry Git |
| `agents` | 70 | configure | — | `dev`, `multica-backend` | Dev box e orchestrazione agenti |
| `security` | 80 | configure | — | `vaultwarden` | Segreti e caveau |
| `monitoring` | 90 | configure | — | `portainer` | Monitoraggio container (Portainer) |
| `observability` | 95 | configure | 10 | — | Prometheus, Grafana, Loki, Alloy, node-exporter, cAdvisor |
| `knowledge` | 100 | git, agents | 06 | — | Knowledge condivisa tra agenti |
| `ci` | 110 | git | 07 | — | Pipeline CI/CD (workflow) |
| `ci-runner` | 115 | ci | 11 | — | Runner Gitea Actions (act_runner) |
| `ide` | 120 | agents | 09 | — | Accesso IDE/ADE remoti |
| `backup` | 130 | configure | 05 | — | Backup e ripristino |
| `updates` | 140 | configure | 04 | — | Aggiornamenti stack e tool |

I servizi sono quelli del `docker-compose.yml` generato dal passo 02 (`COMPOSE_FILE`, default
`$PROJECT_PATH/docker-compose.yml`).

## Comandi

```bash
# elenco moduli con priorità, stato passi e stato servizi
ai-devel-lab modules

# dettaglio di un modulo
ai-devel-lab module git status

# esegue un modulo separatamente (verifica le dipendenze, esegue i passi mancanti, avvia i servizi)
ai-devel-lab module host apply
ai-devel-lab module llm apply --force     # riesegue anche i passi già marcati done

# gestione separata dei servizi del modulo (docker compose sul server)
ai-devel-lab module llm up
ai-devel-lab module llm stop
ai-devel-lab module llm restart
ai-devel-lab module llm ps
ai-devel-lab module llm logs          # ultime 100 righe
ai-devel-lab module llm logs litellm  # solo un servizio

# piano completo (dry-run) in ordine di priorità, con le azioni da fare
ai-devel-lab plan

# applica l'architettura: percorre i moduli in ordine di priorità e applica solo ciò che manca
ai-devel-lab apply
ai-devel-lab apply --yes                 # non interattivo (obbligatorio senza TTY)
ai-devel-lab apply --dry-run             # mostra il piano senza eseguire
ai-devel-lab apply --only network,llm    # solo alcuni moduli
ai-devel-lab apply --skip ci,ide         # esclude moduli
ai-devel-lab apply --from llm            # parte da un modulo (in ordine di priorità)
```

## Priorità

- Default nel file `config/modules.conf` (numero più basso = eseguito prima).
- **Override persistente** per il singolo modulo:
  `ai-devel-lab module <nome> priority <N>` → salvato in `config/modules.local.conf` (non versionato).
- **Override al volo** per una esecuzione: `ai-devel-lab apply --priority git=45,llm=55`.
- Il CLI rispetta sempre l'ordine risultante; le dipendenze di un modulo devono risultare
  pronte (passi completati e servizi avviati) prima di applicarlo, altrimenti il modulo
  viene saltato con un avviso.

## Stato

- I passi eseguiti sono registrati in `config/lab-state.json` (`step_01..step_09`), come per
  `ai-devel-lab run <id>`.
- Lo stato dei servizi è letto on demand con `docker compose ps` sul server (locale o via SSH).
- `ai-devel-lab module <nome> apply` aggiorna `last_action` e `updated_at` nello state.

## Aggiungere un modulo

Aggiungi una riga in `config/modules.conf` (es.
`extras|150|configure||redis|Cache Redis`) e, se il servizio esiste nel compose, è subito
gestibile con `ai-devel-lab module extras ...`. Non serve modificare il CLI.
