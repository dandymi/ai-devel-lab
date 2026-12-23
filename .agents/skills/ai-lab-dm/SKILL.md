---
name: ai-lab-dm
description: "Daniele Maraschi's AI Lab (VPS /opt/arch): boot path, routine management, services, and support."
---

# AI Lab DM — task-oriented index

Personal development/AI lab on a Hostinger VPS `srv1619230` ("vps-ubuntu", tailnet `jackalope-inanga`).
This category gathers the shared skills of all agents (hermes, opencode, pi, codex) under
\`.agents/skills/ai-lab-dm/`. Skills are organized by **type of task/service**, not by product:
they follow the lab lifecycle, from boot on a new machine to current management and support services.

## Recommended path

### 1. Boot / rebuild

| Skill | Task |
|-------|------|
| `lab-bootstrap/SKILL.md` | Bring a new machine to full operational state: host, Tailscale, DNS, `/opt/arch`, secrets, stacks, network, verification. |

### 2. Routine management

| Skill | Task |
|-------|------|
| `lab-service-management/SKILL.md` | Operate on stacks: SSH, compose, service/config changes, Caddy, tests, safe recreate, cleanup, final verification. |
| `lab-tool-updates/SKILL.md` | Update tools and images to the latest releases. |
| `lab-host-maintenance/SKILL.md` | Host maintenance: swap/zswap, disk, systemd services. |
| `lab-documentation/SKILL.md` | After every change: update lab page, ARCHITECTURE.md, VPS-INVENTORY.md. |

### 3. Lab services

| Skill | Service type |
|-------|--------------|
| `lab-network-frontdoor/SKILL.md` | Ingress and network: Tailscale/MagicDNS, deSEC DNS, Caddy :4430/TLS. |
| `lab-agent-development/SKILL.md` | Agent development environment: shared workspace, Gitea/GitHub. |
| `lab-agent-workbench/SKILL.md` | Human interfaces: Multica, ADE, VS Code/ACP, Orca. |
| `lab-llm-access/SKILL.md` | Model access: LiteLLM, FreeLLMAPI, virtual keys. |
| `software-factory/SKILL.md` | Software factory: REQUEST → RELEASE pipeline with AI agents, specs, tests, isolation, review and release. |

### 4. Support services

| Skill | Task |
|-------|------|
| `lab-data-protection/SKILL.md` | Backup/restore: critical data, tiered strategy. |
| `lab-security-and-access/SKILL.md` | Security and access: secrets, tokens, permissions. |
| `lab-troubleshooting/SKILL.md` | Diagnosis by symptom: services down, 502/503, DNS/TLS. |
| `lab-shared-memory/SKILL.md` | Shared memory across agents. |
| `lab-handoff/SKILL.md` | Continuity between agents. |

### 5. AI Dev Lab (new)

| Script | Description |
|--------|-------------|
| `bin/devera` | Single CLI `devera`: menu, status (config/lab-state.json), run 01-09, modules (`modules`, `module <name> status|apply|up|stop|logs|priority`, `plan`, `apply` in priority order), doctor, shell, json, config; local or remote via SSH |
| `scripts/01-initial-config.sh` | Initial server configuration |
| `scripts/02-containers-creation.sh` | Docker stack deploy |
| `scripts/03-final-config.sh` | Post-deploy configuration |
| `scripts/04-updates.sh` | Updates components |
| `scripts/05-backup.sh` | Full backup |
| `scripts/06-knowledge-shared.sh` | Knowledge sync with Gitea |
| `scripts/07-cd-ci-pipeline.sh` | CI/CD pipeline |
| `scripts/08-llm-providers.sh` | LLM provider management |
| `scripts/09-ide-permissions.sh` | Remote IDE/ADE configuration |
| `scripts/10-observability.sh` | Observability stack: Prometheus, Grafana, Loki, Alloy, node-exporter, cAdvisor |
| `scripts/11-ci-runner.sh` | Gitea Actions runner (act_runner): ci stack |

## Cross-cutting rules

- Everything under `/opt/arch`, one stack per group; data only in bind mounts.
- One Docker network per group (`infra`, `common`, `devel`, `agents`, `ade`, `gateway`).
- Ports only on `127.0.0.1` or tailnet IP `100.89.99.65`; never `0.0.0.0`.
- Secrets in `/opt/arch/secrets` (600) and `.env` (600); never in chat or logs.
- After every documentation change: update lab page, ARCHITECTURE.md, VPS-INVENTORY.md.

## Verification

```bash
for d in infra common devel agents gateway ade; do (cd /opt/arch/$d && docker compose config -q && echo "$d ok"); done
docker ps --format '{{.Names}} {{.Status}}' | sort
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
```

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] Every sub-skill referenced in the index exists on disk and its index row matches the skill's current description.
- [AT2] The 'Verification' block passes: `docker compose config -q` for all stacks plus the health/curl checks succeed.
