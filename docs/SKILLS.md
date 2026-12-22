# Agent skills (`.agents/skills/`)

All skills built and updated for the lab are versioned in `.agents/skills/`,
in the same structure mounted live on the VPS at `/opt/arch/devel/workspace/.agents/skills`
(parameterized: `$WORKSPACE_PATH/.agents/skills`).

- **Lab router**: `.agents/skills/ai-lab-dm/SKILL.md` — start here for any lab task.
- **Lab sub-skills**: 14 `lab-*` folders (one per task/service type).
- **References**: `.agents/skills/ai-lab-dm/references/*.md` (topic deep-dives).
- **Other families**: 13 method/process skills reusable outside the lab.

Contents: 14 families, 88 files.

## ai-lab-dm (Daniele Maraschi's lab)

Path: startup/rebuild → routine management → services → support. The project scripts
and the `ai-devel-lab` CLI are listed in the "AI Dev Lab" section of the router.

| Sub-skill | Task |
|---|---|
| `lab-bootstrap` | Bring a new machine to full operational state (host, Tailscale, DNS, LAB_ROOT, secrets, stack, network) |
| `lab-service-management` | Operate on the stacks: SSH, compose, service/config changes, Caddy, tests, safe recreate, cleanup |
| `lab-tool-updates` | Update tools and images to the latest release |
| `lab-host-maintenance` | Host maintenance: swap/zswap, disk, systemd services |
| `lab-documentation` | After every change: update the lab page, ARCHITETTURA.md, INVENTARIO-VPS.md, skills |
| `lab-network-frontdoor` | Ingress and network: Tailscale/MagicDNS, deSEC DNS, Caddy :4430/TLS |
| `lab-agent-development` | Agent development environment: shared workspace, Gitea/GitHub |
| `lab-agent-workbench` | Human interfaces: Multica, ADE, VS Code/ACP, Orca |
| `lab-llm-access` | Model access: LiteLLM, FreeLLMAPI, virtual keys |
| `lab-data-protection` | Backup/restore: critical data, tiered strategy |
| `lab-security-and-access` | Security and access: secrets, tokens, permissions |
| `lab-troubleshooting` | Diagnosis by symptom: services down, 502/503, DNS/TLS |
| `lab-shared-memory` | Shared memory between agents |
| `lab-handoff` | Continuity between agents / session checkpoints |

References (`ai-lab-dm/references/`): `ade-landscape`, `caddy-front-proxy`,
`dev-and-agent-containers`, `disk-reclamation`, `host-to-container-migration`,
`llm-gateway-and-providers`, `secrets-and-vault`, `self-hosted-app-selection`,
`session-closeout-and-docs`.

## Other skills (method and process)

| Skill | Use |
|---|---|
| `brainstorming` | Before any creative work: explore idea/feature/design before planning |
| `writing-plans` | Write implementation plans from specs/requirements |
| `executing-plans` | Execute a plan in the current session |
| `subagent-driven-development` | Execute plans with subagents and two-stage review |
| `test-driven-development` | Implement feature/bugfix starting from the tests |
| `verification-before-completion` | Verify with real commands before declaring "done" |
| `using-git-worktrees` | Isolate work in a git worktree |
| `webapp-testing` | Test local web apps with Playwright |
| `browser-use` | Browser control via CDP: automation, scraping, screenshots |
| `handoff` | Compact the conversation into a document for another agent |
| `triage` | Move issues/PRs through the triage state machine |
| `skill-creator` | Create/modify/evaluate skills |
| `find-skills` | Discover and install skills |

## Syncing with the VPS workspace

The skills live in the repository and on the VPS. To align them from the shared workspace:

```bash
# from the project's local clone
rsync -az --delete /opt/arch/devel/workspace/.agents/skills/ .agents/skills/
```

(or via tar/SSH if rsync is not available). After modifying a skill, remember to also update
`ai-lab-dm/SKILL.md` (router) and commit/push to Gitea and GitHub.
