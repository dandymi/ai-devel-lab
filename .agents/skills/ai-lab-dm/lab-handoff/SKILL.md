---
name: lab-handoff
description: "Continuità di conversazione tra agenti: checkpoint handoff (CLI /run/git/lab-handoff + MCP lab-handoff) e ripresa in un altro runtime."
---

# Passare una sessione da un agente all'altro (lab-handoff)

Servizio `lab-handoff` (stack `/opt/arch/memory`): checkpoint di sessione **agnostici dal formato**
nativo, condivisi tra `hermes`, `opencode`, `pi`, `codex` (+ ADE se chiama l'API).

## Interfaccia

- **MCP**: server `lab-handoff` già configurato in ogni agente (`http://lab-handoff:8890/mcp`, Bearer `$LAB_MEMORY_TOKEN`).
  Tool: `handoff_create`, `handoff_show`, `handoff_list`, `handoff_search`, `handoff_resume`.
- **CLI** (nel mount condiviso): `/run/git/lab-handoff` (su dev box `/run/git/dev /run/git/lab-handoff …`)
  - `new --goal "…" [--decision …] [--next …] [--question …] [--file …] [--tests …] [--digest …] [--notes …] [--from <agente>] [--session <id>]`
    (cwd/branch/file toccati da git in automatico se non passati)
  - `list` · `search "parole"` · `show <id>` · `resume <id> --to <hermes|opencode|codex|pi> [--exec]`
- **REST** (per script/ADE): `POST /api/handoff`, `GET /api/handoff?query=…`, `GET /api/handoff/<id>`, `POST /api/handoff/<id>/resume {"to_agent": "…"}` su `http://lab-handoff:8890` (o `100.89.99.65:8890`).
- **Dove finisce**: JSON in `/opt/arch/memory/handoff/data/<id>.json`, copia md in `/workspace/.handoffs/<id>.md` (visibile all'uomo e agli agenti), copia nella banca Hindsight `handoffs` (documento `handoff`, ricerca con `recall`/`handoff_search`).

## Flusso consigliato

1. **Trigger**: l'utente dice di continuare in un altro agente, oppure il contesto è quasi pieno, oppure si chiude una sessione con lavoro in sospeso.
2. L'agente sorgente chiama `handoff_create` (o la CLI) con: obiettivo, decisioni prese, prossimi passi,
   domande aperte, file toccati, test/esiti, digest degli ultimi scambi, note.
3. Nell'agente target (o da terminale) `handoff_resume <id> --to <agente>`: restituisce il **prompt di
   ripresa** (markdown) e il comando suggerito (`opencode run`, `codex exec`, `pi --print`, `hermes -z`).
   Registra `continued_to` (catena visibile in `show`).
4. Il target lavora nella stessa cwd (`/workspace/...`): riceve il checkpoint come primo messaggio; se gli
   serve dettaglio fa `recall` su `lab-memory` (banca `lab`); a fine lavoro crea un nuovo handoff se serve.

## Regole

- Nessuna conversione dei formati nativi (hermes SQLite, opencode SQLite, codex JSONL, pi JSONL): cambiano
  ad ogni release. Il checkpoint è testo: funziona con qualunque harness e anche con ADE/Orca.
- Non mettere segreti nel checkpoint (va in chiaro in memoria e su file).
- Per un import completo del transcript esistente c'è (opzionale, solo pi↔codex) `resume-from`; non installato di default.
- Verifica: `curl -s http://lab-handoff:8890/api/health`; `docker logs lab-handoff`.
