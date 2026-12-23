---
name: lab-shared-memory
description: "Lab shared memory (Hindsight via MCP): recall before acting, retain decisions/lessons/facts, banks and tags."
---

# Shared memory across agents (lab-memory / Hindsight)

The `/opt/arch/memory` stack exposes **Hindsight** as an MCP server (streamable HTTP) on
`http://lab-memory-hindsight:8888/mcp/lab/` (Docker network `agents`), Bearer auth with
`$LAB_MEMORY_TOKEN` (already in every agent container's env). Each agent has the `lab-memory`
MCP server configured: `hermes`, `opencode`, `pi`, `codex` see the same tools
(`recall`, `retain`, `sync_retain`, `reflect`, `list_memories`, `get_memory`, `list_documents`, `list_tags`…).

## When to use it

- **Before a lab task**: `recall` in natural language ("how do you reload Caddy", "Multica's
  port", "where the secrets live"). If recall isn't enough, `reflect` synthesizes an answer from the bank.
- **After a decision/convention/lesson**: `retain` (async, recommended) or `sync_retain` if it needs to be
  read back right away. One entry per fact, standalone and readable.
- **Never**: secrets/tokens/password values, code/log dumps, unconfirmed hypotheses.
- **Documentation knowledge**: sources are the versioned files (ARCHITECTURE.md, VPS-INVENTORY.md, skills in
  `.agents/skills/ai-lab-dm/`). The script `/opt/arch/memory/memory-sync.py` sends them as documents to the
  `lab` bank (`document_id` per file, hash check in `sync-state.json`); re-run it when documents change (automatic nightly cron 03:30; manual re-run for immediate updates: `python3 /opt/arch/memory/memory-sync.py`).

## Banks and tags (convention)

| Bank | Content |
|---|---|
| `lab` | global lab knowledge: documents + facts/decisions/conventions/lessons (default) |
| `handoffs` | session checkpoints between agents, created by `lab-handoff` |
| `lab-<scope>` | optional, per project/work scope |

Tags for `retain`: `agent:<hermes|opencode|pi|codex>` (who writes), `scope:<lab|scope-name>`,
`type:<decision|convention|lesson|fact>`, `source:<file|conversation>`.

## Limits and verification

- The tenant is tailnet-only: containers talk to the service on the `agents` network, the desktop via tailnet.
- Every `retain` costs an LLM call (via LiteLLM, virtual key `lab-memory-hindsight`): use it for
  durable information, not for conversation chatter.
- Quick check: `python3 /opt/arch/memory/memory-health.py` (health, documents, stats, latest operations)
  or `curl -s -H "Authorization: Bearer $LAB_MEMORY_TOKEN" http://lab-memory-hindsight:8888/health`.
- Hermes private memory (`memory`/fact_store) stays separate: here goes what *all* agents need.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] A write to the memory bank is acknowledged (endpoint returns 200/ok) and the fact is retrievable by a subsequent query.
- [AT2] The write used the correct bank+tag per the convention and the later recall returns it.
