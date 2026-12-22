# Closing out a work session on the host (ritual + documentation split)

The operator expects this sweep at the end of any session that changed the host, without being asked item by item. It is part of the deliverable, not a cleanup afterthought.

## 1. Bring the browser map up to date

- The apex landing page is the human-readable map: remove what was finished, and keep an "open points / under evaluation" section listing what is still undecided (a screenshot of that section is the proof to show).
- The page is a static file served by the proxy (`lab-index`): edit it server-side and it is live on save, no reload. Card count and section count are the cheap assertions after an edit.
- Anything that has a URL gets a card: agents, ADEs, gateway, aggregator, infra. Cards carry host, port, and an honest status tag (`no auth`, `pairing`, `on trial`) — badges that hide a security gap are worse than none.

## 2. Comment the configs you touched

- Every compose / Dockerfile / proxy config starts with a header: purpose, stack, published ports, networks, where its secrets come from, and a pointer to the two .md files.
- The proxy config header also lists the ROUTE MAP (host → upstream) so a reader never greps for it.
- Insert headers idempotently from a script (skip files already carrying the marker) — hand-editing N files invites typos and duplicated blocks.
- After commenting: `docker compose config -q` per stack and `caddy validate` + `reload` for the proxy. Comments are load-bearing only if the files still parse.

## 3. Delete what the session created

- Procedure scripts (`*.py`, `*.sh` written to drive the work), scratch directories, probe files, test containers and their temp volumes.
- `.bak` copies made before edits — after the change is validated and documented, they only add noise.
- A one-off safety tarball of a superseded install once the replacement has run clean (jobs executed, gateway up, data verified). This is the item where the operator's wording matters: they ask for backups to go when no longer necessary.
- KEEP snapshots the service manages itself: `<app>/backups/config/config.yaml.good.*`, a queue's `CURRENT.bak`, anything the app writes on its own schedule. Deleting those fights the app.
- Reclaim build cache (`docker builder prune -f`) and report the number; `docker image prune -f` only removes dangling layers and commonly returns 0 B, so do not present it as the win.
- Report the resulting free space and the itemised list of what went.

## 4. Two documents, two purposes

| File | Answers | Shape |
|---|---|---|
| `INVENTARIO-VPS.md` | "what runs here right now?" | state snapshot: containers, image sizes, ports, URLs, networks, secrets locations, backups present, maintenance, cheat sheet |
| `ARCHITETTURA.md` | "how would I rebuild this from nothing?" | principles, prerequisites to procure, ordered phases with commands, request-flow diagram, what is NOT in the files, restore/migration procedure, verification checklist, traps learned |

- Keep both as state/design, never as changelogs: no dates-in-narrative, no "removed at the request of", no session history.
- The build-from-zero document MUST enumerate the manual prerequisites (DNS delegation + API token, tailnet auth key, app admin tokens, paid licences, provider API keys): those are exactly what a rebuild stalls on.
- Its verification section is runnable: a loop over every URL, `compose config -q` per stack, one non-interactive invocation per agent, gateway health probe.
- Its traps section is the durable value — each bullet is a mechanism plus symptom (port squatting, propagation delay, `-i` vs `-t` on stdio protocols, which API a client speaks, `$$` interpolation). A future rebuild that skips it repeats the same hours.

## 5. Order

Page → configs + validation → cleanup + prune → documents → final verification matrix (with the apex curled by its literal name) → short report: what changed, what is verified, what is left open, disk delta.
