---
name: software-factory
description: "Gestire una software factory: pipeline REQUEST→RELEASE con agenti AI, specifiche strutturate, ambienti isolati, test, review, rilascio e metriche di delivery."
---

# Software Factory - Guida operativa

## Premessa: perché serve una factory

Un coding agent può finire una feature prima che tu abbia finito di rivedere la PR precedente.
Alla fine ti ritrovi con:

- dodici PR in attesa di attenzione
- tre con test che falliscono
- due che toccano gli stessi file
- una che introduce una dipendenza non approvata
- una che sembra completa ma non implementa il comportamento richiesto dall'utente

Ogni agent dichiara di aver finito. Quasi nulla è pronto per il rilascio.

CircleCI (settembre 2026) riportava un +15% di attività sui feature branch e un -7% di throughput su mainline: **il team è più attivo ma non meglio a consegnare software.**

La software factory è il sistema che collega i lavoratori AI al resto della delivery, così da definire il lavoro, preparare l'ambiente, supervisionare l'implementazione, verificare i risultati e spostare le modifiche accettate verso il rilascio — registrando cosa è successo e sapendo quando qualcosa è fallito.

## La linea di produzione

```
REQUEST → SPECIFICATION → HUMAN APPROVAL → IMPLEMENTATION → TEST & VALIDATE → CODE REVIEW → MERGE → RELEASE → MONITOR & LEARN
```

Ogni stadio può contenere uno o più agenti o strumenti ordinari. Non tutti gli stadi necessitano un LLM: un test runner non ha bisogno di un modello per stabilire se un'asserzione è passata, una branch-protection rule non ha bisogno di un modello per controllare se lo stato CI è verde, un checkpoint di approvazione umana non va sostituito da una frase in un prompt quando la decisione richiede autorizzazione reale.

## Principi chiave

- Definire il lavoro prima di implementare (specifiche, non "un problema e speriamo")
- Preparare ambienti di sviluppo isolati per ogni implementazione
- Usare test automatizzati per validare i risultati
- Non confondere un agente che termina la conversazione con il completamento del lavoro ingegneristico
- Registrare cosa è successo e sapere quando qualcosa è fallito
- Costruire gradualmente: iniziare con un repository e un singolo agente, poi aggiungere specifiche, test, isolamento, review, release, misurazioni

## Stadio per stadio

### REQUEST — la richiesta viene accettata
- L'utente o il product manager richiede una modifica all'applicazione.
- Un piano stabilisce cosa la modifica significa concretamente.
- Output: requisito accettato e tracciabile (issue su Gitea).

### SPECIFICATION — specifica strutturata
- Scrivi specifiche strutturate per i requisiti.
- L'agente legge le specifiche e le usa come contratto di implementazione.
- Output: documento di specifica che descrive comportamento, input, output, casi limite.

### HUMAN APPROVAL — controllo umano prima del lavoro
- Un umano approva la specifica (o la rifiuta chiedendo modifiche).
- Questo non va sostituito da una frase in un prompt quando serve autorizzazione reale.
- Output: via libera documentato per implementare.

### IMPLEMENTATION — l'agente scrive il codice
- L'agente di coding esamina il repository, prepara il codice e implementa secondo la specifica.
- Lavora in un ambiente isolato (container o workspace dedicato).
- Output: codice implementato in un branch separato.

### TEST & VALIDATE — test automatizzati
- Test automatizzati validano il comportamento dell'implementazione.
- I test girano in ambienti controllati e riproducibili.
- Output: esito test (pass/fail), report di copertura.

### CODE REVIEW — revisione umana o strumentale
- Un revisore umano o strumenti verificano la qualità, l'aderenza alla specifica, le dipendenze.
- Output: approvazione, richiesta modifiche o rifiuto.

### MERGE — approdo su mainline
- Branch-protection: il merge avviene solo se CI è verde e i test passano.
- Il factory verifica che i criteri di rilascio siano soddisfatti.
- Output: modifica mergeata su main.

### RELEASE — rilascio sotto controlli stabiliti
- Il codice approvato viene rilasciato secondo i controlli del team.
- Output: versione rilasciata in produzione o staging.

### MONITOR & LEARN — feedback dalla produzione
- Monitoraggio in produzione; il factory registra il comportamento e fornisce feedback.
- Le informazioni alimentano il ciclo di miglioramento continuo.
- Output: metriche di produzione, feedback per iterazioni successive.

## Come misurare se la factory funziona

- Registra il tempo tra REQUEST e RELEASE (lead time).
- Misura il tasso di successi vs fallimenti nei test.
- Monitora il numero di PR in attesa di revisione (backlog).
- Traccia il tempo medio per completare ogni stadio.
- Verifica che i test passino prima del merge.
- Confronta attività sui feature branch vs throughput su mainline (il segnale di CircleCI).

## Mapping con il tuo lab (VPS srv1619230, /opt/arch)

| Componente factory | Strumento/luogo nel lab |
|---|---|
| Requisito / issue tracker | Gitea (`/opt/arch/devel/gitea`, rete devel+common+agents) |
| Agenti di coding | hermes, opencode, pi, codex (stack `agents`, workspace condiviso `/workspace`) |
| Ambiente isolato | dev-box container (`/opt/arch/devel/dev`), SSH su `100.89.99.65:2222` |
| CI / test | act_runner stack `ci` (`/opt/arch/scripts/11-ci-runner.sh`) |
| Git host | Gitea (registry di origine), GitHub `dandymi` come sorgente/vetrina |
| Accesso LLM | LiteLLM (`/opt/arch/gateway`), FreeLLMAPI (`/opt/arch/agents/freellmapi`) |
| Segreti | `/opt/arch/secrets` (600) e `.env` (600); mai in chat o log |
| Osservabilità | Prometheus/Grafana/Loki/Alloy/cAdvisor (`/opt/arch/scripts/10-observability.sh`) |
| Workspace condiviso | `/workspace` montato in tutti i container agent |

## Note operative

- Tutto sotto `/opt/arch`, uno stack per gruppo; dati solo in bind mount (volumi nominati solo `portainer_data`).
- Porte solo su `127.0.0.1` o IP tailnet `100.89.99.65`; mai `0.0.0.0`.
- Segreti in `/opt/arch/secrets` (600) e `.env` (600); Vaultwarden come cassaforte (signup chiuso).
- Un network Docker per gruppo (`infra`, `common`, `devel`, `agents`, `gateway`, `ade`).
- Dopo ogni modifica alla struttura: aggiornare lab page, ARCHITETTURA.md, INVENTARIO-VPS.md e questa skill.
- La factory non è pronta finché non è misurabile.