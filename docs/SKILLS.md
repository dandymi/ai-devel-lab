# Skill degli agenti (`.agents/skills/`)

Tutte le skill costruite e aggiornate per il laboratorio sono versionate in `.agents/skills/`,
nella stessa struttura montata live sul VPS in `/opt/arch/devel/workspace/.agents/skills`
(parametrizzato: `$WORKSPACE_PATH/.agents/skills`).

- **Router del lab**: `.agents/skills/ai-lab-dm/SKILL.md` — parte da qui per qualunque task sul lab.
- **Sotto-skill del lab**: 14 cartelle `lab-*` (una per tipo di task/servizio).
- **Riferimenti**: `.agents/skills/ai-lab-dm/references/*.md` (approfondimenti tematici).
- **Altre famiglie**: 13 skill di metodo/processo riusabili fuori dal lab.

Contenuto: 14 famiglie, 88 file.

## ai-lab-dm (lab di Daniele Maraschi)

Percorso: avvio/ricostruzione → gestione ordinaria → servizi → supporto. Gli script del
progetto e il CLI `ai-devel-lab` sono elencati nella sezione «AI Dev Lab» del router.

| Sotto-skill | Task |
|---|---|
| `lab-bootstrap` | Portare una macchina nuova allo stato operativo completo (host, Tailscale, DNS, LAB_ROOT, segreti, stack, rete) |
| `lab-service-management` | Operare sugli stack: SSH, compose, modifiche servizi/config, Caddy, test, recreate sicuri, pulizia |
| `lab-tool-updates` | Aggiornare tool e immagini alla ultime release |
| `lab-host-maintenance` | Manutenzione host: swap/zswap, disco, servizi systemd |
| `lab-documentation` | Dopo ogni modifica: aggiornare lab page, ARCHITETTURA.md, INVENTARIO-VPS.md, skill |
| `lab-network-frontdoor` | Ingresso e rete: Tailscale/MagicDNS, DNS deSEC, Caddy :4430/TLS |
| `lab-agent-development` | Ambiente di sviluppo agenti: workspace condiviso, Gitea/GitHub |
| `lab-agent-workbench` | Interfacce umane: Multica, ADE, VS Code/ACP, Orca |
| `lab-llm-access` | Accesso modelli: LiteLLM, FreeLLMAPI, chiavi virtuali |
| `lab-data-protection` | Backup/restore: dati critici, strategia a livelli |
| `lab-security-and-access` | Sicurezza e accessi: segreti, token, permessi |
| `lab-troubleshooting` | Diagnosi per sintomi: servizi giù, 502/503, DNS/TLS |
| `lab-shared-memory` | Memoria condivisa tra agenti |
| `lab-handoff` | Continuità tra agenti / checkpoint di sessione |

Riferimenti (`ai-lab-dm/references/`): `ade-landscape`, `caddy-front-proxy`,
`dev-and-agent-containers`, `disk-reclamation`, `host-to-container-migration`,
`llm-gateway-and-providers`, `secrets-and-vault`, `self-hosted-app-selection`,
`session-closeout-and-docs`.

## Altre skill (metodo e processo)

| Skill | Uso |
|---|---|
| `brainstorming` | Prima di qualsiasi lavoro creativo: esplorare idea/feature/design prima di pianificare |
| `writing-plans` | Scrivere piani implementativi a partire da spec/requisiti |
| `executing-plans` | Eseguire un piano nella sessione corrente |
| `subagent-driven-development` | Eseguire piani con subagenti e revisione in due fasi |
| `test-driven-development` | Implementare feature/bugfix partendo dai test |
| `verification-before-completion` | Verificare con comandi reali prima di dichiarare «fatto» |
| `using-git-worktrees` | Isolare il lavoro in un worktree git |
| `webapp-testing` | Testare web app locali con Playwright |
| `browser-use` | Controllo browser via CDP: automazione, scraping, screenshot |
| `handoff` | Compattare la conversazione in un documento per un altro agente |
| `triage` | Far avanzare issue/PR attraverso lo state machine di triage |
| `skill-creator` | Creare/modificare/valutare skill |
| `find-skills` | Scoprire e installare skill |

## Sincronizzazione con il workspace del VPS

Le skill vivono nel repository e sul VPS. Per allinearle dal workspace condiviso:

```bash
# dal clone locale del progetto
rsync -az --delete /opt/arch/devel/workspace/.agents/skills/ .agents/skills/
```

(oppure via tar/SSH se non c'è rsync). Dopo la modifica di una skill, ricorda di aggiornare
anche `ai-lab-dm/SKILL.md` (router) e di committare/pushare su Gitea e GitHub.
