---
name: lab-documentation
description: "Sync the lab page, ARCHITECTURE.md, VPS-INVENTORY.md, and turn every lesson into an ai-lab-dm skill."
---

# Documentation, lab page, and shared skills

Permanent user rule: **after any change to the container architecture** (services, ports, URLs,
networks, images, entrypoints, volumes, daemons) immediately update these artifacts without being asked.
Documents are a snapshot of **the current state**, complete; **never** a changelog ("was added…").

## 1. Lab page (browser)

File `/opt/arch/infra/lab-index/index.html` (served live by Caddy at `lab.danielemaraschi.it`).
- Update/add the card of the touched service: name, host, description, tags/ports, `data-k`.
- If the number of services in a section changes, update `<span class="count">N services</span>`.
- Update the date in the `updated <b>…</b>` pill.
- If the work opens/closes items, update "Under evaluation" and its count (must match the number of cards).
- Verify: `curl -sk -o /dev/null -w '%{http_code}' https://lab.danielemaraschi.it/` (200) and
  `curl -sk https://lab.danielemaraschi.it/ | grep -c 'class="card"'`.

## 2. `ARCHITECTURE.md`

File `/opt/arch/ARCHITECTURE.md` — complete architecture to rebuild from scratch.
- Sections: 1 principles, 2 prerequisites, 3 server requirements (actual measurements), 4 build phases, 5 flow,
  6 what is NOT in the files, 7 restore/migration, 8 checklist, 9 known traps.
- Update the date at the top; if a rule changes, change the principle; if containers/images/resources change
  update §3 (measurements and RAM per service); for a new service: stack phase, build order, flow diagram,
  §6, §7, §8, §9 (add discovered traps). Renumber `§N` references if you insert sections.

## 3. `VPS-INVENTORY.md`

File `/opt/arch/VPS-INVENTORY.md` — up-to-date operational state.
- Update date at the top, access map, Docker networks (container→networks), service section (role,
  containers, ports, volumes, env/.env, images, operation), listening ports, secrets, images/sizes,
  token rotation, backups, cheat sheet. Don't write migration stories; only how it is now and how to operate it.

## 4. Shared skills `ai-lab-dm`

Folder `/opt/arch/devel/workspace/.agents/skills/ai-lab-dm/` (visible to all agents as
`/workspace/.agents/skills/ai-lab-dm/`).
- **Task-oriented / per service type** organization: boot (`lab-bootstrap`), routine management
  (`lab-service-management`, `lab-host-maintenance`, `lab-documentation`), services (`lab-network-frontdoor`,
  `lab-agent-development`, `lab-agent-workbench`, `lab-llm-access`), support (`lab-data-protection`,
  `lab-security-and-access`, `lab-troubleshooting`). Don't create skills named after a single product: the
  implementations (Multica, LiteLLM, FreeLLMAPI, etc.) live inside the skill for the service type.
- Every lasting lesson from conversations must be captured here: new skill `<name>/SKILL.md` with frontmatter
  `name`/`description`, or an update to an existing one. Update the index in `ai-lab-dm/SKILL.md`.
- Skills are operational procedures/lessons, no session dates or narratives; no secrets/tokens/passwords.
- Dossiers in `ai-lab-dm/references/` are historical deep dives: keep them if useful, don't duplicate them inside skills.

## Safe method for editing documents

- For non-trivial patches write a local Python script with `assert` on the expected text, copy it with `scp` to the VPS
  and run it; temporary backups in `/tmp` and remove them when done. Avoid `sed -i` on the bind-mounted Caddyfile
  without restarting `caddy` (changes inode).
- Always verify afterwards: control grep on modified files, `docker compose config -q` for touched stacks,
  URL/page 200, service health check.

## Session closeout

In addition to the above: commented headers in touched configuration files, cleanup of `/tmp`/scratch/`.bak`
not belonging to repos, `docker buildx prune -af` / `docker image prune -f`, final summary with changes and
space freed. The equivalent Hermes routine is `vps-lab-closing`; this rule applies **during** the work,
not just at the end of the session.

## Language

All lab documentation, skill files, prose and code comments are written in **English** (converted on 22/12/2026).
New or edited docs/comments must be in English; only quoted UI literals and original product names keep their language.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] After a change, the lab page, ARCHITECTURE.md and VPS-INVENTORY.md are all updated and consistent with the current state (no stale entries).
- [AT2] All edited docs/comments are in English per the lab convention; a spot-check of touched files shows no Italian prose.
- [AT3] Docs describe state (not a changelog): headers/comments refreshed, no leftover 'previously/temporarily' narrative.
