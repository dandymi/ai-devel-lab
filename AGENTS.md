# ai-devel-lab — istruzioni per assistenti AI

Questo file guida gli assistenti AI (Hermes, OpenCode, Pi, Codex, Claude Code, Copilot, …) che lavorano su questo repository.

## Cos'è il progetto

Repository di automazione per un ambiente di sviluppo AI su VPS (Docker Compose + Caddy; accesso al server via SSH, con Tailscale consigliato ma opzionale: `NETWORK_MODE=tailscale|direct`).
Tutte le operazioni passano dal CLI `bin/ai-devel-lab` (comando `ai-devel-lab` dopo `make install`), che mantiene lo stato aggiornato in `config/lab-state.json`. La configurazione (.env) si gestisce da `ai-devel-lab config` (menu interattivo a moduli) oppure con `config list|show|get|set|reset|validate|edit`; lo schema è in `config/config.schema.conf`.

## Regole di lavoro

1. **Prima leggi `config/lab-state.json`** (o esegui `ai-devel-lab status`): contiene stato, ultimo passo eseguito, raggiungibilità del server.
2. **Una modifica per volta**: gli script in `scripts/01..09` sono numerati per fase; non saltare l'ordine se il lab non è ancora configurato.
3. **Mai eseguire un passo distruttivo** (02, 04, 05, cancellazioni, `docker compose down -v`) senza autorizzazione esplicita dell'utente.
4. **Non stampare segreti**: il `.env`, `config/ssh-config` e le API key non vanno mostrati in chat, log o commit.
5. **Skill**: prima di rispondere, controlla `.agents/skills/ai-lab-dm/SKILL.md` (router) e carica la sotto-skill pertinente; le skill sono anche montate live in `/opt/arch/devel/workspace/.agents/skills`.
6. **Modo non interattivo**: il menu è per l'umano; gli agenti usano `ai-devel-lab run <id> [args]` oppure chiamano direttamente `./scripts/<id>-*.sh` con `source .env`.
7. **Dopo ogni modifica significativa**: aggiorna `CHANGELOG.md` (sezione Unreleased), il README se cambia l'uso, e la skill condivisa del lab se presente.
8. **Parametrizza sempre**: nessun valore hard-coded (path, porte, IP, nomi container) fuori da `.env` / `config/config.example.env`.
9. **Portabilità**: `bin/ai-devel-lab` e gli script devono funzionare con bash 3.2 (macOS), Linux e Git Bash/WSL su Windows. Niente `declare -A`, `mapfile`, `${var,,}`.
10. **Verifica prima di dichiarare fatto**: `bash -n scripts/*.sh` e, se disponibile, `shellcheck`; testa `ai-devel-lab status`.
11. **Segreti e chiavi**: stanno solo sul VPS (`SECRETS_PATH`, default `$LAB_ROOT/secrets`, file 600) o nel `.env` locale non versionato.
12. **Nessun path fisso**: `LAB_ROOT`, `WORKSPACE_PATH`, `PROJECT_PATH` e i parametri di connessione (`SERVER_NAME`, `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_KEY`) arrivano da `.env`; non scrivere `/opt/arch` o IP fissi negli script.

## Comandi utili

```bash
ai-devel-lab --help               # utilizzo
ai-devel-lab status               # stato corrente + aggiorna state
ai-devel-lab json                 # state in JSON (per parsing)
ai-devel-lab modules              # elenco moduli (priorità, dipendenze, stato)
ai-devel-lab module <nome> status # dettaglio modulo
ai-devel-lab plan                 # piano in ordine di priorità (dry-run)
ai-devel-lab apply --dry-run      # cosa farebbe apply (senza modifiche)
ai-devel-lab apply --yes          # applica i moduli in ordine di priorità
ai-devel-lab module <nome> apply  # applica solo un modulo
ai-devel-lab run 05 --full        # esegue un passo grezzo specifico
ai-devel-lab run 08 status        # esempio con argomento
ai-devel-lab run 10 deploy        # stack osservabilità (Prometheus/Grafana/Loki)
ai-devel-lab run 11 deploy        # runner Gitea Actions (stack ci)
ai-devel-lab doctor               # diagnostica client/server
```

Architettura a moduli: catalogo in `config/modules.conf`
(`nome|priorità|dipendenze|passi|servizi|descrizione`), override priorità in
`config/modules.local.conf`. Per un lavoro su una parte dell'architettura preferisci
`module <nome> ...` / `apply --only ...` invece dei passi grezzi; verifica sempre con
`plan`/`--dry-run` prima di eseguire e rispetta le dipendenze dei moduli.

## Mappa dei file

| Percorso | Contenuto |
|----------|-----------|
| `bin/ai-devel-lab` | CLI unica (comando `ai-devel-lab`), gestione state, selezione modalità local/remote |
| `scripts/01..11-*.sh` | Fasi del lab (config, container, backup, knowledge, CI/CD, LLM, IDE, osservabilità, runner CI) |
| `templates/stacks/` | Stack pronti: `observability/` e `gitea-runner/` |
| `templates/deploy/` | 13 template CI/CD per stack (10 linguaggi + electron + cli-cross + ai-harness) |
| `scripts/utils.sh` | Funzioni condivise degli script |
| `config/config.example.env` | Template di parametrizzazione |
| `config/config.schema.conf` | Schema del .env per `ai-devel-lab config` (moduli, chiavi, tipi, default, descrizioni) |
| `config/modules.conf` | Catalogo moduli concettuali (priorità, dipendenze, passi, servizi) |
| `config/lab-state.json` | Stato corrente (generato/aggiornato dal CLI) |
| `docs/MODULI.md` | Guida ai moduli e ai comandi di gestione |
| `docs/OBSERVABILITY.md`, `docs/CI-CD.md`, `docs/TEMPLATES.md` | Osservabilità, pipeline/runner, template |
| `docs/` | Documentazione completa |
| `.agents/skills/` | Skill per agenti AI (router `ai-lab-dm/SKILL.md`, sotto-skill `lab-*`, `references/`, altre skill di metodo) — indice in `docs/SKILLS.md` |

## Contesto del lab (riferimento)

- VPS: Ubuntu 24.04, stack sotto `/opt/arch`, gruppi `infra` `common` `devel` `agents` `ade` `gateway_gateway`.
- Ingresso: con `NETWORK_MODE=tailscale` (consigliato) Tailscale 443 → Caddy :4430 e porte solo su `127.0.0.1` o IP tailnet; con `NETWORK_MODE=direct` (nessun Tailscale) accesso SSH diretto su `SERVER_IP` e solo le porte effettivamente pubblicate esposte. Non assumere Tailscale come obbligatorio.
- Accesso tipico dall'esterno: `ssh -i ~/.ssh/ed25519.hostinger.agent vps-agent`.
- Registry git: Gitea (`git.lab…`, origin) + GitHub (vetrina).
