# Agent CLI tools — installed on the lab host

This file is written to the shared workspace (`AGENT-CLI-TOOLS.md`, next to `AGENTS.md`) by
Devera (`init-host/baseline` renders it; legacy step 01 copies it). It lists the command-line
tools installed on the server for AI agents and how to use them.

**Agents: prefer these tools over bare `grep`/`find`/`cat` — they are faster, ignore
`.gitignore` noise and keep the context small. When you set up a new agent, point its
instructions at this file.**

## Search and navigate

| Tool | Command | Use instead of | Notes |
|---|---|---|---|
| ripgrep | `rg` | `grep -r` | gitignore-aware, skips binaries: `rg "pattern" --type py` |
| fd | `fd` | `find` | Debian installs `fdfind`; a `fd` symlink is created in `/usr/local/bin` |
| fzf | `fzf` | — | fuzzy filter for pipelines: `rg -l foo \| fzf` |
| tree | `tree` | `ls -R` | directory layout |
| zoxide | `zoxide` | `cd` chains | smart directory jump (`z <dir>`); optional for scripts |

## Read, parse, transform

| Tool | Command | Use instead of | Notes |
|---|---|---|---|
| bat | `bat` | `cat` | syntax highlighting + line numbers; Debian installs `batcat`, `bat` symlink in `/usr/local/bin`; `bat -p` for plain output |
| jq | `jq` | manual JSON reading | extract slices of API responses instead of dumping them: `gh api ... \| jq '.[] | {name}'` |
| yq | `yq` | manual YAML reading | **flavour check:** `yq --version`. Ubuntu/Mint `yq` is the Python jq-wrapper (use `yq -y` for YAML output, `xq` for XML); Go yq (mikefarah) is a different syntax |
| sqlite3 | `sqlite3` | — | inspect local DB files: `sqlite3 file.db '.tables'` |
| shellcheck | `shellcheck` | — | lint shell scripts before delivering them |

## Git, GitHub, build, runtime

| Tool | Command | Use instead of | Notes |
|---|---|---|---|
| git | `git` | — | already configured for agents (identity, insteadOf, credentials) |
| git-delta | `delta` | plain diff viewer | optional pager (`git -c core.pager='delta' diff`); do not rely on it being configured globally |
| gh | `gh` | raw GitHub REST calls | PRs, issues, checks, releases: `gh pr status`, `gh run view`, `gh api ...` (login per user; see AGENTS.md) |
| just | `just` | ad-hoc make targets | run project recipes: `just --list` first |
| hyperfine | `hyperfine` | `time` guesses | benchmark commands before claiming speedups |
| direnv | `direnv` | manual env exports | per-directory env files; needs shell hook, do not assume it is active |
| tmux | `tmux` | background `&` | long-running sessions that survive disconnects (use `tmux new -s <name>` / `tmux attach`) |
| htop | `htop` | `ps` tables | interactive process view |
| rsync, zip, unzip, curl, wget | — | — | file transfer/archives |
| python3 + uv | `python3`, `uv` | `pip install` globally | `uv venv`, `uv pip install`, `uv run`; keeps environments reproducible and fast |
| node? | — | — | Node.js/npm are NOT installed on the host by step 01; use the `dev` box or agent containers for JS projects |
| pipx | `pipx` | global pip | isolated installation of Python CLIs |
| build-essential, pkg-config | `gcc`, `make` | — | compiling native dependencies |

## Install / refresh

The package list lives in `.env` as `AGENT_CLI_PACKAGES` (space-separated apt packages, default
in `config/config.example.env`). Re-run step 01 to install anything missing:

```bash
source .env && ./scripts/01-initial-config.sh   # or: devera module init-host apply
```

The script installs each package individually and only warns about packages missing from the
current distribution, so it stays safe on older/minimal images. The `fd`/`bat` symlinks are
created only when missing.

## Deliberately not installed on the host

Agent runtimes and AI coding CLIs (hermes, codex, opencode, pi, multica, claude, gemini…) are
deployed as containers by the `agents` module — not on the host. Long TUI helpers that need
extra repositories (lazygit, glow, ast-grep) can be added per project.
