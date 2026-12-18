---
name: lab-shared-memory
description: "Memoria condivisa del lab (Hindsight via MCP): recall prima di agire, retain di decisioni/lezioni/fatti, banche e tag."
---

# Memoria condivisa tra agenti (lab-memory / Hindsight)

Lo stack `/opt/arch/memory` espone **Hindsight** come server MCP (streamable HTTP) su
`http://lab-memory-hindsight:8888/mcp/lab/` (rete Docker `agents`), autenticazione Bearer con
`$LAB_MEMORY_TOKEN` (già nell'env di ogni container agente). Ogni agente ha il server MCP
`lab-memory` configurato: `hermes`, `opencode`, `pi`, `codex` vedono gli stessi strumenti
(`recall`, `retain`, `sync_retain`, `reflect`, `list_memories`, `get_memory`, `list_documents`, `list_tags`…).

## Quando usarla

- **Prima di un task del lab**: `recall` con linguaggio naturale ("come si ricarica Caddy", "porta di
  Multica", "dove stanno i segreti"). Se il recall non basta, `reflect` sintetizza una risposta sulla banca.
- **Dopo una decisione/convenzione/lezione**: `retain` (asincrono, consigliato) o `sync_retain` se serve
  rileggerla subito. Una voce per fatto, autonoma e leggibile.
- **Mai**: segreti/token/valori di password, dump di code/log, ipotesi non confermate.
- **Knowledge documentale**: le fonti sono i file versionati (ARCHITETTURA.md, INVENTARIO-VPS.md, skill in
  `.agents/skills/ai-lab-dm/`). Lo script `/opt/arch/memory/memory-sync.py` li invia come documenti alla banca
  `lab` (`document_id` per file, controlo hash in `sync-state.json`); si rilancia quando i documenti cambiano (cron notturno automatico 03:30; rilancio manuale per aggiornamenti immediati: `python3 /opt/arch/memory/memory-sync.py`).

## Banche e tag (convenzione)

| Banca | Contenuto |
|---|---|
| `lab` | conoscenza globale del lab: documenti + fatti/decisioni/convenzioni/lezioni (default) |
| `handoffs` | checkpoint di sessione tra agenti, creati da `lab-handoff` |
| `lab-<ambito>` | opzionale, per progetto/work ambit |

Tag per `retain`: `agent:<hermes|opencode|pi|codex>` (chi scrive), `scope:<lab|nome-ambito>`,
`type:<decisione|convenzione|lezione|fatto>`, `source:<file|conversazione>`.

## Limiti e verifica

- Il tenant è tailnet-only: i container parlano al servizio sulla rete `agents`, il desktop via tailnet.
- Ogni `retain` costa una chiamata LLM (via LiteLLM, chiave virtuale `lab-memory-hindsight`): usarlo per
  informazioni durature, non per il flusso della conversazione.
- Verifica rapida: `python3 /opt/arch/memory/memory-health.py` (health, documenti, stats, ultime operazioni)
  oppure `curl -s -H "Authorization: Bearer $LAB_MEMORY_TOKEN" http://lab-memory-hindsight:8888/health`.
- La memoria Hermes privata (`memory`/fact_store) resta separata: qui va ciò che serve a *tutti* gli agenti.
