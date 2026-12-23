---
name: lab-handoff
description: "Conversation continuity between agents: handoff checkpoints (CLI /run/git/lab-handoff + MCP lab-handoff) and resume in another runtime."
---

# Handing a session from one agent to another (lab-handoff)

Service `lab-handoff` (stack `/opt/arch/memory`): session checkpoints **agnostic to the native
format**, shared across `hermes`, `opencode`, `pi`, `codex` (+ ADE if it calls the API).

## Interface

- **MCP**: `lab-handoff` server already configured in every agent (`http://lab-handoff:8890/mcp`, Bearer `$LAB_MEMORY_TOKEN`).
  Tools: `handoff_create`, `handoff_show`, `handoff_list`, `handoff_search`, `handoff_resume`.
- **CLI** (in the shared mount): `/run/git/lab-handoff` (on the dev box `/run/git/dev /run/git/lab-handoff …`)
  - `new --goal "…" [--decision …] [--next …] [--question …] [--file …] [--tests …] [--digest …] [--notes …] [--from <agent>] [--session <id>]`
    (cwd/branch/touched files taken from git automatically if not passed)
  - `list` · `search "words"` · `show <id>` · `resume <id> --to <hermes|opencode|codex|pi> [--exec]`
- **REST** (for scripts/ADE): `POST /api/handoff`, `GET /api/handoff?query=…`, `GET /api/handoff/<id>`, `POST /api/handoff/<id>/resume {"to_agent": "…"}` on `http://lab-handoff:8890` (or `100.89.99.65:8890`).
- **Where it ends up**: JSON in `/opt/arch/memory/handoff/data/<id>.json`, md copy in `/workspace/.handoffs/<id>.md` (visible to the human and agents), copy in the Hindsight `handoffs` bank (document `handoff`, search with `recall`/`handoff_search`).

## Recommended flow

1. **Trigger**: the user says to continue in another agent, or the context is nearly full, or a session is closing with work pending.
2. The source agent calls `handoff_create` (or the CLI) with: goal, decisions made, next steps,
   open questions, touched files, tests/outcomes, digest of the last exchanges, notes.
3. In the target agent (or from a terminal) `handoff_resume <id> --to <agent>`: returns the **resume
   prompt** (markdown) and the suggested command (`opencode run`, `codex exec`, `pi --print`, `hermes -z`).
   Records `continued_to` (chain visible in `show`).
4. The target works in the same cwd (`/workspace/...`): it receives the checkpoint as its first message; if it
   needs detail it does `recall` on `lab-memory` (bank `lab`); at the end it creates a new handoff if needed.

## Rules

- No conversion of native formats (hermes SQLite, opencode SQLite, codex JSONL, pi JSONL): they change
  with every release. The checkpoint is text: it works with any harness and even with ADE/Orca.
- Don't put secrets in the checkpoint (it goes in plaintext in memory and on files).
- For a full import of an existing transcript there is (optional, pi↔codex only) `resume-from`; not installed by default.
- Verify: `curl -s http://lab-handoff:8890/api/health`; `docker logs lab-handoff`.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] The handoff note (state, next steps, open questions, relevant paths) is written to the agreed location before the session ends.
- [AT2] A fresh agent/session can continue from the note alone (it is self-contained; nothing blocking is missing).
