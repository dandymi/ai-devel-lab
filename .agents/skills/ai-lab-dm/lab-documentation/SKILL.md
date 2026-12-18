---
name: lab-documentation
description: "Sincronizzare lab page, ARCHITETTURA.md, INVENTARIO-VPS.md e tradurre ogni apprendimento in skill ai-lab-dm."
---

# Documentazione, lab page e skill condivise

Regola permanente dell'utente: **dopo qualunque modifica all'architettura dei container** (servizi, porte, URL,
reti, immagini, entrypoint, volumi, daemon) aggiorna subito e senza che lui lo chieda questi artefatti.
I documenti sono una fotografia **dello stato attuale**, completi; **mai** cronologia («è stato aggiunto…»).

## 1. Lab page (browser)

File `/opt/arch/infra/lab-index/index.html` (servito live da Caddy su `lab.danielemaraschi.it`).
- Aggiorna/aggiungi la card del servizio toccato: nome, host, descrizione, tag/porte, `data-k`.
- Se cambia il numero di servizi in una sezione, aggiorna `<span class="count">N servizi</span>`.
- Aggiorna la data nel pill `aggiornato <b>…</b>`.
- Se il lavoro apre/chiude punti, aggiorna «In valutazione» e il suo count (deve combaciare col numero di card).
- Verifica: `curl -sk -o /dev/null -w '%{http_code}' https://lab.danielemaraschi.it/` (200) e
  `curl -sk https://lab.danielemaraschi.it/ | grep -c 'class="card"'`.

## 2. `ARCHITETTURA.md`

File `/opt/arch/ARCHITETTURA.md` — architettura completa per ricostruire da zero.
- Sezioni: 1 principi, 2 prerequisiti, 3 requisiti server (misure reali), 4 fasi di costruzione, 5 flusso,
  6 cosa NON è nei file, 7 ripristino/migrazione, 8 checklist, 9 trappole note.
- Aggiorna la data in testa; se cambia una regola, modifica il principio; se cambiano container/immagini/risorse
  aggiorna §3 (misure e RAM per servizio); per un servizio nuovo: fase dello stack, ordine di costruzione, diagramma
  del flusso, §6, §7, §8, §9 (aggiungi trappole scoperte). Rinumerare i riferimenti `§N` se inserisci sezioni.

## 3. `INVENTARIO-VPS.md`

File `/opt/arch/INVENTARIO-VPS.md` — stato operativo puntuale.
- Aggiorna data in testa, mappa degli accessi, reti Docker (container→reti), sezione del servizio (ruolo,
  container, porte, volumi, env/.env, immagini, operare), porte in ascolto, segreti, immagini/dimensioni,
  rotazione token, backup, cheat sheet. Non scrivere storie di migrazione; solo com'è adesso e come si opera.

## 4. Skill condivise `ai-lab-dm`

Cartella `/opt/arch/devel/workspace/.agents/skills/ai-lab-dm/` (visibile a tutti gli agenti come
`/workspace/.agents/skills/ai-lab-dm/`).
- Organizzazione **task-oriented / per tipo di servizio**: avvio (`lab-bootstrap`), gestione ordinaria
  (`lab-service-management`, `lab-host-maintenance`, `lab-documentation`), servizi (`lab-network-frontdoor`,
  `lab-agent-development`, `lab-agent-workbench`, `lab-llm-access`), supporto (`lab-data-protection`,
  `lab-security-and-access`, `lab-troubleshooting`). Non creare skill intitolate a un prodotto singolo: le
  implementazioni (Multica, LiteLLM, FreeLLMAPI, ecc.) vivono dentro la skill del tipo di servizio.
- Ogni apprendimento duraturo dalle conversazioni va tradotto qui: nuova skill `<nome>/SKILL.md` con frontmatter
  `name`/`description`, oppure aggiornamento di una esistente. Aggiorna l'indice in `ai-lab-dm/SKILL.md`.
- Le skill sono procedure/lezioni operative, niente date di sessione né racconti; niente segreti/token/password.
- I dossier in `ai-lab-dm/references/` sono approfondimenti storici: mantienili se utili, non duplicarli dentro le skill.

## Metodo sicuro per modificare i documenti

- Per patch articolate scrivi uno script Python locale con `assert` sul testo atteso, copialo con `scp` sul VPS
  ed eseguilo; backup temporanei in `/tmp` e rimuovili a fine lavoro. Evita `sed -i` sul Caddyfile bind-montato
  senza riavviare `caddy` (cambia inode).
- Verifica sempre dopo: grep di controllo sui file modificati, `docker compose config -q` per gli stack toccati,
  URL/pagina 200, health check del servizio.

## Chiusura sessione

Oltre a quanto sopra: header commentati nei file di configurazione toccati, pulizia `/tmp`/scratch/`.bak`
non appartenenti a repo, `docker buildx prune -af` / `docker image prune -f`, riepilogo finale con modifiche e
spazio liberato. La routine Hermes equivalente è `vps-lab-closing`; questa regola vale **durante** il lavoro,
non solo a fine sessione.
