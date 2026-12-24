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
| ast-grep | `sg`, `ast-grep` | regex over code | structural AST search/rewrite across languages: `sg -p '$A && $A()' -l ts -r '$A?.()'`; YAML rules supported |
| difftastic | `difft` | line `diff` | syntax-aware structural diff for 30+ languages: `difft a.ts b.ts`; git pager optional (`git -c core.pager=difft diff`) |
| lnav | `lnav` | `tail`/`less` on logs | multi-file log navigator: merges by time, decompresses, error index, SQLite queries (`;`) |

## Read, parse, transform

| Tool | Command | Use instead of | Notes |
|---|---|---|---|
| bat | `bat` | `cat` | syntax highlighting + line numbers; Debian installs `batcat`, `bat` symlink in `/usr/local/bin`; `bat -p` for plain output |
| jq | `jq` | manual JSON reading | extract slices of API responses instead of dumping them: `gh api ... \| jq '.[] | {name}'` |
| yq | `yq` | manual YAML reading | **flavour check:** `yq --version`. Ubuntu/Mint `yq` is the Python jq-wrapper (use `yq -y` for YAML output, `xq` for XML); Go yq (mikefarah) is a different syntax |
| sqlite3 | `sqlite3` | — | inspect local DB files: `sqlite3 file.db '.tables'` |
| shellcheck | `shellcheck` | — | lint shell scripts before delivering them |
| hurl | `hurl`, `hurlfmt` | ad-hoc curl chains | plain-text HTTP requests with asserts, captures and reports: `hurl --test tests/*.hurl` |
| oha | `oha` | `ab`/`hey` | HTTP load generator with live TUI or JSON summary: `oha -n 500 -c 50 http://127.0.0.1:8080/` |
| git-cliff | `git-cliff` | hand-written changelogs | generates CHANGELOG.md from conventional commits: `git-cliff -o CHANGELOG.md` |
| dive | `dive` | manual Dockerfile inspection | layer-by-layer image explorer and wasted-space score: `dive <image>`; `CI=true dive <image>` for checks |

## Git, GitHub, build, runtime

| Tool | Command | Use instead of | Notes |
|---|---|---|---|
| git | `git` | — | already configured for agents (identity, insteadOf, credentials) |
| git-delta | `delta` | plain diff viewer | optional pager (`git -c core.pager='delta' diff`); do not rely on it being configured globally |
| gh | `gh` | raw GitHub REST calls | PRs, issues, checks, releases: `gh pr status`, `gh run view`, `gh api ...` (login per user; see AGENTS.md) |
| just | `just` | ad-hoc make targets | run project recipes: `just --list` first |
| hyperfine | `hyperfine` | `time` guesses | benchmark commands before claiming speedups |
| tmux | `tmux` | background `&` | long-running sessions that survive disconnects (use `tmux new -s <name>` / `tmux attach`) |
| htop | `htop` | `ps` tables | interactive process view |
| rsync, zip, unzip, curl, wget | — | — | file transfer/archives |
| python3 + uv | `python3`, `uv`, `uvx` | `pip install` globally | `uv venv`, `uv pip install`, `uv run`; `uvx <tool>` runs a Python CLI without installing it globally |
| mise | `mise` | manual version installs | asdf-compatible toolchain manager for per-project runtimes: `mise use -g node@22`, `mise install` |
| cargo / rustc | `cargo`, `rustc` | manual rustup setup | Rust toolchain installed system-wide (`/usr/local/cargo`, profile minimal); `cargo install <crate>` |
| bun | `bun` | Node.js/npm setup | fast JS/TS runtime, bundler and package manager (installed at `/usr/local/bin/bun`) |
| chezmoi | `chezmoi` | hand-copied dotfiles | cross-machine dotfiles manager with templates/encryption: `chezmoi init --apply <user>` |
| direnv | `direnv` | manual env exports | per-directory env files; needs shell hook, do not assume it is active (see earlier row) |
| node? | — | — | Node.js/npm are NOT installed on the host by step 01: use `bun`, `mise use node`, the `dev` box or agent containers for JS projects |
| pipx | `pipx` | global pip | isolated installation of Python CLIs |
| build-essential, pkg-config | `gcc`, `make` | — | compiling native dependencies |

## Install / refresh

The package list lives in `.env` as `AGENT_CLI_PACKAGES` (space-separated apt packages, default
in `config/config.example.env`). Re-run step 01 to install anything missing:

```bash
source .env && ./scripts/01-initial-config.sh   # or: devera module init-host apply
```

The script installs each apt package individually and only warns about packages missing from the
current distribution, so it stays safe on older/minimal images. The `fd`/`bat` symlinks are
created only when missing.

Tools outside apt are installed into `/usr/local/bin` by the same step (idempotent — skipped when
the command already exists): `uvx` (wrapper around `uv tool run` if uv did not ship it), `mise`
(official apt repository), `cargo`/`rustc` (rustup, system-wide `/usr/local/cargo`), `bun`
(`bun.sh` installer, `BUN_INSTALL=/usr/local`), `chezmoi` (`get.chezmoi.io`), `ast-grep`/`sg`,
`difft` (difftastic), `hurl`/`hurlfmt`, `lnav`, `oha`, `git-cliff`, `dive` (latest GitHub release
assets for `x86_64`/`aarch64` via the GitHub API). `hyperfine` and `direnv` come from the apt list.

## Deliberately not installed on the host

Agent runtimes and AI coding CLIs (hermes, codex, opencode, pi, multica, claude, gemini…) are
deployed as containers by the `agents` module — not on the host. Long TUI helpers that need
extra repositories (lazygit, glow) can be added per project; structural search/diff (ast-grep,
difftastic) and log navigation (lnav) are part of the installed belt.
