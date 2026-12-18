# Dev box + coding-agent containers in a compose stack

Pattern: ONE dev container per environment (not one per IDE) that the IDE tools attach to over SSH, plus agent containers in a separate stack that the dev box reaches across a shared network.

## The workspace is a container of repos, not a repo

- The shared workspace is a plain directory holding one subdirectory per WORK AMBIT (`myrepos/` for the
  operator's personal GitHub clones, `nexi/` for a client, `study/` for reference clones …), each with
  independent clones. Never `git init` the root: agents get that root as their cwd, so a tool walking
  up to the enclosing repo would treat every ambit as one project.
- Serialize the convention in a `README.md` at the workspace root: what a subspace is, "one repo per
  directory", and the absolute path an agent should be given for a project — it is the only place the
  rule survives a compaction.
- The same host dir is mounted at DIFFERENT container paths (dev box `/home/dev/workspace`, agent
  containers `/workspace`). Resolve the real mount before writing into it
  (`docker inspect <c> --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}'`):
  `mkdir /workspace` in the dev box fails `Permission denied` on a path that does not exist there, and
  the error reads like an ownership bug.

## Git credentials for clones made on the host

- Generate a dedicated key INSIDE the container that clones (as its uid-1000 user, with its home
  bind-mounted so the key survives): `ssh-keygen -t ed25519 -N "" -C "<host> dev box" -f ~/.ssh/id_ed25519_github`.
- Register it from the operator's own laptop where `gh` is already logged in — no token has to reach
  the server: `gh api user/keys -f title="<host> dev box (<purpose>)" -f key="$(cat ~/.ssh/id_ed25519_github.pub)"`
  (the token needs `admin:public_key`). Report the key id and fingerprint so it can be revoked from the
  account's SSH settings.
- Scope it in `~/.ssh/config` with `IdentityFile`, `IdentitiesOnly yes` and
  `StrictHostKeyChecking accept-new` for `github.com` only, so other remotes keep their own credentials.
  Prove with `ssh -T git@github.com` (`Hi <user>! You've successfully authenticated`).
- Set the git identity inside the container (`user.name`, `user.email`, `init.defaultBranch main`): the
  container's identity is what lands in the commit log, not the host's.
- Clone the account's repos in one pass (`gh api "user/repos?per_page=100&affiliation=owner&sort=updated&page=N"`
  looping pages — there is no `--slurp` here) into the ambit subdirectory, then verify count and size
  from a SECOND container that mounts the same path. Two things to report: an EMPTY repo clones but
  has no HEAD, and agent containers that receive only the workspace mount cannot push — settle the
  credential story before promising push.
- Empty repos do not get kept: the operator wants none, so remove one from EVERY registry and from
  the workspace in the same pass (`DELETE /api/v1/repos/<owner>/<name>` on Gitea, the GitHub API, the
  local clone) rather than skipping it in the push loop and leaving a stub behind.
- Repo deletion through the GitHub API is its own scope: `gh api -X DELETE repos/<owner>/<name>`
  answers 403 `Must have admin rights to Repository` (and gh names the missing `delete_repo` scope)
  until the operator authorizes it with `gh auth refresh -h github.com -s delete_repo`. Ask for it
  explicitly, then retry and verify with a `GET` that returns 404 — never report the delete as done
  on the strength of the request alone.

## Default registry: Gitea `origin`, GitHub secondary

- Topology rule: every repo under the workspace keeps `origin` on the self-hosted Gitea
  (`<ssh-alias>:<owner>/<repo>.git`) plus a second remote `github` (`git@github.com:<user>/<repo>.git`).
  Development lives on Gitea; GitHub only sources projects to study and showcases finished work
  (`git push github main --follow-tags`).
- Bootstrap the API once on a fresh Gitea: `docker exec -u git <gitea> gitea admin user
  generate-access-token --username <u> --token-name <n> --raw --scopes
  write:repository,write:user,read:user --config <app.ini>`; store it in the secrets dir (600) and
  prove it (`GET /api/v1/user` against the published loopback port) before using it.
- Give git a Gitea key of its OWN (`~/.ssh/id_ed25519_gitea`), separate from the GitHub one, so the
  two can be revoked independently: `POST /api/v1/user/keys` with that token (needs `write:user`),
  and a `Host <alias>` block carrying `Port <gitea-ssh-port>` — Gitea serves git-SSH on its own port,
  not 22, so the alias must hold it. Prove: `ssh -T <alias>` → `Hi there, <user>! You've successfully
  authenticated…`. Re-runs are fine: list `/api/v1/user/keys` first and skip when the key is present.
- Create the repos BEFORE flipping remotes, idempotently: `GET /api/v1/repos/<owner>/<name>` → 200
  means present, otherwise `POST /api/v1/user/repos {"name":…,"private":true,"auto_init":false}`.
  Default to private on a private host; single repos can be opened later from the UI.
- Flip every existing clone in ONE scripted pass, guarded so a second run is a no-op: rename
  `origin`→`github` only when the current URL contains `github.com`, ensure a `github` remote exists,
  then `git remote remove origin` + `git remote add origin <alias>:<owner>/<repo>.git`, and push
  `--all` followed by `--tags`. Skip any repo whose HEAD does not resolve
  (`git rev-parse --verify HEAD`): an empty upstream clones fine but has nothing to push and the push
  fails noisily in the middle of the batch.
- Verify on the receiving side, not by the absence of errors: count the repos the Gitea API returns
  and compare sizes, `git ls-remote --heads origin` from one clone, then a loop asserting EVERY
  clone's `origin` starts with the Gitea alias and a `github` remote exists — one leftover repo is
  invisible in a spot check, and it silently keeps pushing to GitHub.

## Cross-container git access for agents (write, configured once)

Goal: a new repo under the workspace needs NO setup, in any agent container, ever.

- One shared directory on the host (`<stack>/git/`, 600, uid 1000) mounted read-only at `/run/git` in
  every agent service, plus two env vars per service: `GIT_CONFIG_GLOBAL=/run/git/gitconfig` and
  `GIT_TERMINAL_PROMPT=0`. Nothing is written into the agents' homes, so recreating an agent or
  adding the next one is two lines of compose.
- The gitconfig carries the whole story: the identity (`user.name`/`user.email` the commits must
  carry), `init.defaultBranch`, and ONE rewrite rule
  `[url "http://admin:<token>@gitea:3000/"] insteadOf = gitea-lab:` — the `gitea-lab:` alias used by
  every `origin` is thus translated to the INTERNAL endpoint by every agent, with no DNS, TLS or
  tailnet involvement.
- Token in the URL, not `credential.helper = store`: `store` creates a `.lock` next to the
  credentials file and dies on a read-only mount (`fatal: unable to get credential storage lock in
  1000 ms: Read-only file system`). Use a dedicated Gitea token with the minimum scope
  (`write:repository`), generated with the same `gitea admin user generate-access-token` call as the
  bootstrap one; the URL form is the only credential mechanism that survives read-only.
- Prefer HTTP+token over SSH for the fleet: no key fleet, no known_hosts, no per-image client —
  uniformity is the point. Audit what each image already has before designing around a binary
  (`for c in <agents>; do docker exec $c sh -c 'command -v ssh ssh-keygen scp'; done`); a gap (an
  agent image with no `ssh` at all) is closed in the image, with a one-line WHY comment, then
  rebuild + recreate — `apt-get install` in the live container disappears at the next recreate.
  Two shapes, chosen by who builds the image: an image this stack builds gets the package in its
  existing `apt-get install` line; an UPSTREAM-ONLY image (e.g. `sprisa/opencode`, no build here)
  gets a thin derived Dockerfile — `FROM <upstream>`, `USER root` → install → `USER <upstream user>`,
  with the user read first from `docker inspect --format '{{.Config.User}}'` (Ubuntu/Debian vendors
  usually run as `opencode`/`node`, uid 1000) — plus `build: {context: ., dockerfile: Dockerfile.<x>}`
  and a local `image:` tag in compose. Rebuild ALL images in one call and force-recreate the four
  containers together, then re-prove the addition per container (`docker exec <c> rsync --version`),
  because "image built" says nothing about which container is running it.
- The Gitea container must JOIN the agents' network (`networks: [devel, common, agents]`, with
  `agents: {external: true}` in the footer): publishing it behind caddy/tailscaled does not help,
  because `:443` is unreachable from bridge networks. Recreating gitea for the network change costs
  seconds of downtime — do it before promising agents a URL.
- Prove it per container, not once: `for c in <agents>; do docker exec $c sh -c 'cd
  <workspace>/<subspace>/<repo> && git ls-remote --heads origin'; done` must return the same HEAD from
  every one; then do ONE real push against a throwaway repo (`POST /api/v1/user/repos` →
  clone/commit/push → `DELETE /api/v1/repos/<owner>/<name>`) so the write path is proven without
  touching a project repo. Read-side success alone does not prove push works.

## Tool distribution: hybrid toolbox (fat dev box, thin agents)

Frequency decides location: a tool called dozens of times per task pays back its layer, one called
once a week does not, and duplicating it four times means four rebuilds whenever it changes. The
operator asked for this split explicitly, so default to it.

- IN EVERY AGENT IMAGE: `jq`, `rg`, `fd`, `unzip`/`zip`, `make`/`g++`, `python3`+`venv`, `uv`, `tmux`,
  `sqlite3`, `rsync`, `ssh`.
- ONLY IN THE DEV BOX: `pandoc`, `poppler-utils`, `tesseract-ocr`, `ffmpeg`, `imagemagick`,
  `postgresql-client`, `httpie`, `dnsutils`, `ncdu`, `shellcheck`, `yq`, `gh`, `docker` CLI (its socket
  stays on the host, which is also why the agents never mount it).
- Path parity: mount the workspace in the dev service at the same target the agents use
  (`./workspace:/workspace` next to `/home/dev/workspace`), otherwise a remote command receives a path
  that exists only in the caller.
- Bridge: one small wrapper on the read-only mount (`/run/git/dev <cmd>`) that runs the command in the
  dev box over the shared bridge, re-quoting its arguments and entering the caller's working directory
  first — without that step relative paths resolve to the remote home instead of the repo.
- Prove the working-directory contract, not just the binary: from an agent,
  `cd /workspace/<subspace>/<repo> && /run/git/dev pwd` must echo the same path; then repeat the probe
  in every agent container after a recreate.
- Rebuild order: `dev` first (it is the toolbox), then the agent images; force-recreate and re-probe.
- The dev box is used as uid 1000 (SSH sessions) AND as root (`docker exec` for maintenance), so
  git refuses the workspace clones with `detected dubious ownership in repository` and every
  root-side probe (`gh repo view` in a repo, `git status`) looks broken. Put
  `git config --system --add safe.directory '*'` in the dev image.
- Probing traps: `ffmpeg` and `dig` answer `-version` / `-v`, so an empty value in a matrix is a probing
  bug, not a missing tool; and an installed `gh` is inert without its own token — report that instead
  of "available".
- Credentialed CLIs in the toolbox get a wrapper, not an env var: a 600 token file beside the
  gitconfig (read-only `/run/git` mount reaches the dev box through `/opt/arch`), and a
  `COPY`-ed script at `/usr/local/bin/<cli>` that resolves the token per invocation, so rotation
  rewrites the file with no rebuild, recreate or compose edit.
- Scale multi-account CLIs as DATA, not code: one token file per account, ONE registry file
  (`<alias> <host> <token-file>`, no secrets inside) and ONE multi-call dispatcher symlinked per
  alias (`gh-<client>` → `gh-host`, which derives the alias from its own `$0`). Adding an account is
  then token + registry line + symlink. Name aliases after the SCOPE (`gh-nexi`), never after the
  current relationship (`gh-work`): the operator plans more clients and an alias named for today's
  engagement has to be renamed. Pass the credential as `<CLI>_TOKEN` plus the host variable for that
  single invocation — an enterprise-specific twin env var is not equivalent and can be silently
  ignored (gh drops `GH_ENTERPRISE_TOKEN` unless the host sits in `hosts.yml`; recipe in the
  `github-auth` skill). Prove each alias separately from an agent container (`/run/git/dev gh api
  user` vs `/run/git/dev gh-nexi api user`, different logins): one working alias says nothing about
  the other.
- A CLI whose binary lives in a bind-mounted tool dir is on PATH neither for `docker exec` nor
  necessarily for the service's compose `PATH`: prepend the directory in the service environment
  (persistent) or call the absolute path, and re-check with `docker exec <c> sh -c 'command -v <cli>'`
  instead of concluding the install failed. Never accept a credential pasted in chat — treat it as
  compromised, have it revoked, and let the operator install the new one with a silent prompt
  (`read -rs`) or `gh auth token -h <host> | ssh <target> 'umask 077; cat > <file>'`.
- Maintenance payoff: a new tool = edit the dev Dockerfile, build `dev`, recreate `dev` only. Write the
  convention where the agents read it (workspace-root `AGENTS.md`): the tool list, the wrapper
  examples, `uv sync` / `uv run`, long jobs under `tmux`.

## Dev box (VS Code Remote-SSH + JetBrains Gateway)

- Both IDEs speak SSH to the same box: VS Code installs its server into the user's home, JetBrains Gateway downloads the IDE backend there too. No IDE-specific software needs to ship in the image — only a working sshd, a shell, and the toolchain.
- Publish SSH on the tailnet interface (`<ts-ip>:2222:22`), never a bare port mapping.
- sshd allows password and key login for the dev user (`AllowUsers` limits it to that account); no secret is stored in the image — it is supplied at start-up from the stack's `.env` (600), per the secrets rules in SKILL.md.
- Host keys are NOT stable by default: they are generated at image build, so every rebuild changes the fingerprint and every client's `known_hosts` entry turns into a MITM warning. Persist them in a bind mount (`./sshd-keys:/etc/ssh/host-keys`), set `HostKey /etc/ssh/host-keys/ssh_host_{ed25519,rsa}_key` in the `sshd_config.d` file (Debian includes that dir FIRST, so these beat the distro's own `HostKey` lines), and generate each key at start-up only when missing (`[ -f "$k" ] || ssh-keygen -q -t ... -f "$k"`). Prove stability: `ssh-keyscan -p <port> -t ed25519 <host> | ssh-keygen -lf -`, recreate the container, scan again — same fingerprint.
- Set `MaxAuthTries 10` in the sshd config next to `AllowUsers`: clients offer EVERY key loaded in the ssh-agent before falling back to the password, so the default 6 drowns in key attempts and login dies with `Too many authentication failures` before password auth is ever reached — it looks like a wrong password, but nothing was typed. One-off key install without the agent noise: `ssh-copy-id -o PubkeyAuthentication=no -o PreferredAuthentications=password -p <port> <user>@<host>`; for the IDEs add `IdentitiesOnly yes` to the user's `~/.ssh/config` block for that host.
- Base image `node:24-bookworm-slim` traps:
  - uid/gid 1000 is already taken by the `node` user, so creating a new user with `useradd -u 1000` / `groupadd -g 1000` fails (exit 4). Rename instead: `groupmod -n dev node && usermod -l dev -d /home/dev -m node` — ids stay 1000, so bind mounts remain writable for the host's uid-1000 user.
  - bookworm carries **openjdk-17**, not 21 — asking for 21 fails the apt step with exit 100.
- Docker: put only the CLIENT in the box (a static client binary), never a daemon — the host's engine is reached through the mounted socket. Then align the group at start-up: read `stat -c '%g' /var/run/docker.sock`, create a group with that gid, add the dev user to it.
- Mount the compose root (`/opt/arch:/opt/arch`) so the IDE terminal can edit the other stacks, plus the shared workspace read-write. The start-up group alignment covers this mount too: its gid is the host's group (e.g. `aiusers`), absent in the image, so without a second `add_to_group /opt/arch` call the dev user can read but not write the compose files (the dir looks group-writable). Two mounts, two gids — verify with `docker exec -u dev dev bash -lc 'id; touch /opt/arch/.w && rm /opt/arch/.w'`.
- Attach the box to BOTH networks — its own stack and the agents stack (`networks: [devel, agents]`, with `agents: {external: true}`) — then `agent-opencode:4096` resolves inside the IDE terminal. A network boundary between dev and agents means the IDE cannot configure the agents, which is usually the whole point of the exercise.
- Entrypoint: start sshd with `-e` (log to stderr) and `exec sleep infinity` to keep the container alive.
- Persist the dev user's HOME as a bind mount (`./home:/home/dev`, source created 1000:1000): it carries `~/.ssh/authorized_keys` (otherwise every recreate silently wipes key login) and the payloads the IDEs download on first attach (`~/.vscode-server`, the JetBrains Gateway backend, 1.5-2 GB), so a recreate does not force a re-download on a disk-tight host.
- `mkdir -p /home/dev/.ssh` in the Dockerfile runs as ROOT and leaves the dir root:root 700, so `ssh-copy-id` dies at its last step with `sh: cannot create .ssh/authorized_keys: Permission denied` — password auth already succeeded, the failure is only the write. Add `chown -R dev:dev /home/dev/.ssh` in that RUN plus an idempotent `chown dev:dev /home/dev /home/dev/.ssh` at start-up when the home is bind-mounted.

## Coding-agent containers

| agent | source | port | notes |
|---|---|---|---|
| opencode | `sprisa/opencode:latest` | 4096 (UI + API) | runs as uid 1000; auth is a pairing link or the password screen |
| pi | Node package `@earendil-works/pi-coding-agent` (bin `pi`) + web UI `@agegr/pi-web` | 30141 | web UI needs `--hostname 0.0.0.0 --no-open`, `PI_WEB_PASSWORD`, `PI_WEB_ALLOWED_HOSTS` |
| codex | Node package `@openai/codex` (bin `codex`) | n/a (CLI) | keep alive with `sleep infinity`; enter with `docker exec -it <c> codex` |

- Prefer the project's published Node package on a slim base over the vendor's multi-GB universal image: the big image is several GB and its layer extraction fails on a nearly-full disk with `no space left on device`, while the package gives the same CLI in a fraction of the size.
- opencode: the container runs `opencode serve` on 4096; `opencode pair` emits a ONE-SHOT link valid 5 minutes bound to `127.0.0.1` on an ephemeral port — from outside use `opencode pair --remote` or an SSH port-forward, and do not try to move the service onto the port the main serve already owns. The password path ("Usa password") is the stable fallback for browser access.
- pi-web answers **403** when the request `Host` is not allow-listed: put every name it will be reached by into `PI_WEB_ALLOWED_HOSTS` (container name, loopback, public hostname). On loopback a 307/302 is the password gate, not an error.
- All three run as uid 1000, so their home/workspace bind dirs must exist and be 1000-owned before the first `up` (create-first rule in SKILL.md). Mounting the same workspace as the dev box gives the agents the code the IDE edits.

## Editor integration (VS Code via ACP)

- Each agent ships an ACP server (JSON-RPC 2.0 over stdio): `opencode acp`, `hermes acp` (the `hermes-acp` binary is the same entry point), `pi-acp` for pi, `codex-acp` from `@agentclientprotocol/codex-acp` (the `@zed-industries/codex-acp` line is deprecated). Install the bridges in the image as root (`npm install -g …` before `USER node`) so the runtime needs no network fetch.
- Client side is `formulahendry.acp-client` with a workspace `acp.agents` map of `{command, args}`. The extension host runs INSIDE the dev box, so each agent launches as `docker exec -i <container> <cli> acp` — `-i` only, never `-t`, which would corrupt the stdio stream. The dev user must be in the docker socket group.
- The session `cwd` the client sends must exist in EVERY agent container: an agent whose container lacks that path answers `session/new` with `-32603 Internal error / details: invalid_params` — it reads like a protocol bug, it is a missing mount. Mount the host workspace at the same path everywhere (or set `acp.defaultWorkingDirectory` to a shared path such as `/workspace`). Only the containers that speak ACP need it, but mounting it in all keeps one rule.
- Read first contact precisely: `initialize` returning capabilities proves nothing. `session/new` → `result.sessionId` means wired; `-32000 Authentication required` means adapter fine but CLI unauthenticated → log in inside the container (`codex login`, `pi auth`, `opencode auth login`, `hermes --setup`), which needs a TTY, hence the tasks below.
- Verify the way the extension will run it, from the dev box as the dev user: `docker exec -u dev -e INIT='…' -e NEW='…' dev bash -lc '{ printf "%s\n" "$INIT"; sleep 6; printf "%s\n" "$NEW"; sleep 14; } | docker exec -i <c> <cli> acp'`, then check the id-1 and id-2 responses. A cold adapter plus a non-empty workspace can take longer than 30 s for the first `session/new` — do not call it broken before trying 90 s.
- A one-line ACP probe the OTHER way round fails misleadingly: `printf '%s\n' '{…initialize…}' | docker exec -i <c> <cli> acp` exits 1 with nothing on stdout and only the adapter's startup lines on stderr — the pipe closes stdin, and a closed stdin ENDS an ACP session before it can answer. Hold it open (`{ printf '%s\n' '…'; sleep 10; } | docker exec -i …`); an empty reply is a closed stdin, not a broken adapter.
- Put the interactive paths in `<workspace>/.vscode/tasks.json` (`docker exec -it <c> codex|pi|opencode`, plus one login task per agent) and keep the web UIs (`opencode.lab`, `pi.lab`, the Hermes dashboard behind the front proxy) as the no-extension path.
- A `.vscode/settings.json` written by tooling must be STRICT JSON: VS Code tolerates comments, strict validators reject them and the write fails. Put the explanation in a README next to it, not inside the JSON.

## Verify
- Container DNS from the dev box: `docker exec dev curl -o /dev/null -w '%{http_code}' http://agent-opencode:4096/` → 200.
- CLI really installed: `docker exec <c> codex --version` / `pi --version`.
- Disk headroom before pulling images: `docker system df`; `docker builder prune -af` reclaims multi-GB build cache when pulls fail on space.

## Local model provider for the agents (OpenAI-compatible gateway)

- The agents consume any OpenAI-compatible base URL, so a gateway/aggregator container (FreeLLMAPI and its forks: one `/v1` in front of many providers, `auto` routing, failover, per-key caps) is wired by pointing every agent at it — not by adding one SDK per provider. Facts that decide feasibility, taken from a throwaway run rather than the README: image `ghcr.io/tashfeenahmed/freellmapi:latest` (~350 MB), port 3001, `ENCRYPTION_KEY` required, SQLite under `/app/server/data` (bind it), dashboard and API in one process. Surfaces: `/v1/chat/completions`, `/v1/responses` (what Codex CLI needs), `/v1/models`, embeddings, images, audio.
- Prove it before promising it: `docker run -d -p 127.0.0.1:<free>:3001 -e ENCRYPTION_KEY=$(openssl rand -hex 32) -v <tmp>:/app/server/data <image>`, then `/` → 200 (dashboard), `/health` → 200, `/v1/models` without a key → 401 (auth enforced), and read the log lines that matter: "Server running", the generated unified key + first-run setup code, `catalog-sync applied …` (the catalog refreshes itself on a schedule), and the keyless providers it enabled (even with no keys of your own a few answer). The unified key is read from the dashboard's Keys page and is a secret: never print it.
- Wire each agent with base_url `http://<gateway-container>:3001/v1` (compose DNS, same network), but the key must exist as an ENV VAR inside every container (`environment: KEY: ${KEY}` in that service, then recreate): a key that lives only in the stack `.env` is invisible to the agent process, and the symptom is a 401 from the gateway on a key you just proved works with curl.
  - opencode — its config JSON at `<home>/.config/opencode/opencode.json`: a `provider.<id>` entry using the OpenAI-compatible package (`@ai-sdk/openai-compatible`), the gateway base URL, the key read from the env var, and a `models` map naming `auto`. Prove with `opencode models | grep <id>` (must list `<id>/auto`) then `opencode run --model <id>/auto "<prompt>"`.
  - codex — its TOML config in the agent home; the top-level provider setting names the new provider id, and that provider's table carries the display name, the base URL, the name of the env var holding the key, and the responses wire protocol (Codex speaks `/v1/responses`). Non-interactive proof is `codex exec --skip-git-repo-check "<prompt>" </dev/null`: without the flag it aborts outside a trusted git dir, and without redirected stdin it tries to read the prompt from stdin. `-p/--profile` in this CLI is the SANDBOX policy, not a config profile — never try to switch providers through it.
  - pi — `models.json` under its agent dir (`~/.pi/agent`, override with `PI_CODING_AGENT_DIR`): a `providers.<id>` entry with the gateway base URL, the `openai-completions` API, the key from the env var, and a models list naming `auto`. Prove with `pi -p --model <id>/auto "<prompt>"`.
  - hermes — declare the endpoint FIRST as a top-level `providers:` keyed map in its config YAML (display name, base URL, the name of the env var holding the key, `transport: openai_chat`), then add the `fallback_providers` entry (provider id, model, base URL, `api_mode: chat_completions`, the env-var name). A fallback entry alone fails validation with `Unknown provider '<id>'` — Hermes resolves ids against its registry plus the user's `providers:`/`custom_providers:` entries. Prove with `hermes fallback check --live`: the static check reports `ready (static)` without sending anything, only `--live` sends a request and reports latency.
- Prefer adding the gateway as a fallback/extra provider over repointing a working default: an agent with no auth at all (codex/pi before login) gains a working provider that way, while an agent already serving the user keeps its primary. Report which agents changed default so the revert is a one-line edit.
- ADE containers take the same base URL in their own model settings or LLM env vars; wire them one at a time with a probe, since each has a different settings surface.
- Say what it is before installing: a ROUTER in front of third-party free tiers, not a local model. Request content goes to those providers, their free-tier terms and quotas can change without notice, and the project bills itself as personal experimentation — genuinely local inference (llama.cpp/vLLM) is a different answer.

## Hermes agent container: web UI and ACP together

- They coexist by design, no mode switch needed: `hermes gateway run` is PID 1 and spawns the
  `hermes-web-ui` node processes (the long-running web UI), while ACP is a per-session stdio process
  the editor starts with `docker exec -i hermes <path>/hermes acp` and kills with the session. Both
  read the same `~/.hermes`, so a session opened from VS Code appears in the web UI. Prove it with
  the UI live: run the `initialize` + `session/new` handshake, then re-check the UI still answers.
- Give the web UI its own route alias when the user expects the service's name (`hermes.lab` → the
  webapp port) rather than a generic dashboard name: a plain `reverse_proxy 127.0.0.1:<port>` block
  plus reload.
- NEVER update the UI with `npm install -g hermes-web-ui@latest` INSIDE the running container: the
  package is baked into the runtime image by a multistage build (`npm install -g
  hermes-web-ui@<pinned>` with node-gyp for node-pty, then symlinked into the host's
  `/opt/nvm/versions/node/<v>/lib/node_modules` path the gateway spawns from). An in-container
  upgrade lives in the container layer and disappears at the next recreate — bump the pin in the
  stack's Dockerfile, rebuild the image, recreate the container (data is in the bind mount).
- `hermes update` (the app checkout in the bind mount) is a DIFFERENT upgrade from that pin. Read
  `--check` and `--plan` first; the plan names the services it restarts. It waits for in-flight
  gateway turns (tens of minutes) before pulling, so a foreground one-shot over ssh gets killed when
  the call returns and leaves the "interrupted update" state it must then repair: run it
  detached/backgrounded with `--no-gateway-restart`, restart the gateway yourself, then confirm with
  the git rev in the install dir plus `--check` (still offering the release means it did not finish).
