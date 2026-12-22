# devera — instructions for AI assistants

This file guides AI assistants (Hermes, OpenCode, Pi, Codex, Claude Code, Copilot, …) working on this repository.

## What the project is

Automation repository for an AI development environment on a VPS (Docker Compose + Caddy; server access via SSH, with Tailscale recommended but optional: `NETWORK_MODE=tailscale|direct`).
All operations go through the `bin/devera` CLI (command `devera` after `make install`), which keeps the state up to date in `config/lab-state.json`. Configuration (.env) is managed from `devera config` (interactive module menu) or with `config list|show|get|set|reset|validate|edit`; the schema is in `config/config.schema.conf`.

## Working rules

1. **First read `config/lab-state.json`** (or run `devera status`): it contains state, last executed step, server reachability.
2. **One change at a time**: scripts in `scripts/01..09` are numbered by phase; do not skip the order if the lab is not configured yet.
3. **Never run a destructive step** (02, 04, 05, deletions, `docker compose down -v`) without explicit user authorization.
4. **Never print secrets**: `.env`, `config/ssh-config` and API keys must not appear in chat, logs or commits.
5. **Skills**: before answering, check `.agents/skills/ai-lab-dm/SKILL.md` (router) and load the relevant sub-skill; skills are also mounted live in `/opt/arch/devel/workspace/.agents/skills`.
6. **Non-interactive mode**: the menu is for humans; agents use `devera run <id> [args]` or call `./scripts/<id>-*.sh` directly with `source .env`.
7. **After every significant change**: update `CHANGELOG.md` (Unreleased section), the README if usage changes, and the shared lab skill if present.
8. **Always parameterize**: no hard-coded values (paths, ports, IPs, container names) outside `.env` / `config/config.example.env`.
9. **Portability**: `bin/devera` and the scripts must work with bash 3.2 (macOS), Linux and Git Bash/WSL on Windows. No `declare -A`, `mapfile`, `${var,,}`.
10. **Verify before declaring done**: `bash -n scripts/*.sh` and, when available, `shellcheck`; test `devera status`.
11. **Secrets and keys**: they live only on the VPS (`SECRETS_PATH`, default `$LAB_ROOT/secrets`, files 600) or in the local unversioned `.env`.
12. **No fixed paths**: `LAB_ROOT`, `WORKSPACE_PATH`, `PROJECT_PATH` and connection parameters (`SERVER_NAME`, `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_KEY`) come from `.env`; do not hard-code `/opt/arch` or IPs in scripts.

## Useful commands

```bash
devera --help               # usage
devera status               # current state + refresh state
devera json                 # state as JSON (for parsing)
devera modules              # module list (priority, dependencies, status)
devera module <name> status # module detail
devera plan                 # priority-ordered plan (dry-run)
devera apply --dry-run      # what apply would do (no changes)
devera apply --yes          # apply modules in priority order
devera module <name> apply  # apply a single module
devera run 05 --full        # run one specific raw step
devera run 08 status        # example with argument
devera run 10 deploy        # observability stack (Prometheus/Grafana/Loki)
devera run 11 deploy        # Gitea Actions runner (ci stack)
devera doctor               # client/server diagnostics
```

Module architecture: catalog in `config/modules.conf`
(`name|priority|dependencies|steps|services|description`), priority overrides in
`config/modules.local.conf`. For work on part of the architecture prefer
`module <name> ...` / `apply --only ...` over raw steps; always verify with
`plan`/`--dry-run` before running and respect module dependencies.

## File map

| Path | Content |
|----------|-----------|
| `bin/devera` | Single CLI (command `devera`), state handling, local/remote mode selection |
| `scripts/01..11-*.sh` | Lab phases (config, containers, backup, knowledge, CI/CD, LLM, IDE, observability, CI runner) |
| `templates/stacks/` | Ready-made stacks: `observability/` and `gitea-runner/` |
| `templates/deploy/` | 13 CI/CD templates for stacks (10 languages + electron + cli-cross + ai-harness) |
| `scripts/utils.sh` | Shared script functions |
| `config/config.example.env` | Parameterization template |
| `config/config.schema.conf` | .env schema for `devera config` (modules, keys, types, defaults, descriptions) |
| `config/modules.conf` | Conceptual module catalog (priority, dependencies, steps, services) |
| `config/lab-state.json` | Current state (generated/updated by the CLI) |
| `docs/MODULES.md` | Guide to modules and management commands |
| `docs/OBSERVABILITY.md`, `docs/CI-CD.md`, `docs/TEMPLATES.md` | Observability, pipeline/runner, templates |
| `docs/` | Full documentation |
| `.agents/skills/` | Skills for AI agents (router `ai-lab-dm/SKILL.md`, sub-skills `lab-*`, `references/`, other method skills) — index in `docs/SKILLS.md` |

## Lab context (reference)

- VPS: Ubuntu 24.04, stacks under `/opt/arch`, groups `infra` `common` `devel` `agents` `ade` `gateway_gateway`.
- Ingress: with `NETWORK_MODE=tailscale` (recommended) Tailscale 443 → Caddy :4430 and ports only on `127.0.0.1` or tailnet IP; with `NETWORK_MODE=direct` (no Tailscale) direct SSH access on `SERVER_IP` and only actually published ports exposed. Do not assume Tailscale is mandatory.
- Typical external access: `ssh -i ~/.ssh/ed25519.hostinger.agent vps-agent`.
- Git registries: Gitea (`git.lab…`, origin) + GitHub (showcase).
