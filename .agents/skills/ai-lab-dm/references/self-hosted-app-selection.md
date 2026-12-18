# Picking the next self-hostable app to add to the stacks

Turning "find me an X for the host" into a short, verifiable proposal the user approves BEFORE anything is pulled. Applies to agent UIs, ADE (agent development environment) front-ends, dashboards — anything that should end up in a compose stack behind the front proxy.

## 1. Cast a wide net with class words, not brands

    gh api "search/repositories?q=<terms>&sort=stars&order=desc&per_page=15" \
      | jq -r '.items[] | "\(.stargazers_count)\t\(.full_name)\t\(.language // \"-\") | \(.description // \"\")"'

Class phrases that surface real projects: `agent development environment`, `agentic development environment`, `coding agent orchestrator ui`, `agent worktree ui`, `self-hosted web ui agent`. A brand search (`podium`, `wayland`, `multica`) returns several unrelated repos per name, so treat the name as a hint and let descriptions decide.

## 2. Match the remembered name to the right project

- A name the user recalls may be a different KIND of tool: a 600-star autonomous *agent* (not an ADE), a live console with 80 stars, an Electron desktop app. Decide from description + language + README, never from the name.
- Popularity does not imply containerability. Read the README for `Docker`, `compose`, `localhost:<port>`, `self-host`, `web`/`PWA` — and for `TUI`, `desktop`, `Electron`, `Mac app`, which disqualify it when the ask is "accessible via web behind Caddy".

## 3. Cheap evidence without burning API quota

- READMEs straight from raw (no quota): `https://raw.githubusercontent.com/<owner>/<repo>/main/README.md`, fallback `master`, then `HEAD`. Keep only the lines matching `docker|compose|localhost:\d|npm (run|start)|pnpm|self-host|web ui|browser`.
- Metadata in ONE batched pass: `https://api.github.com/repos/<owner>/<repo>` → `stargazers_count`, `license.spdx_id`, `language`, `pushed_at`, `archived`. Unauthenticated api.github.com allows roughly 60 requests/hour and `gh auth status` may show only an ENTERPRISE host login, which does not cover github.com — so spend the quota on `/repos/` calls only and take READMEs from raw.
- Also worth one fetch: the project's `SELF_HOSTING.md` / `docker-compose.yml` at the repo root (a 404 means the recipe lives on the docs site, which changes the effort estimate).
- Documentation sites often publish a machine-readable index: `curl -sL https://<docs-site>/llms.txt` returns every page with a one-line summary and a raw-markdown link (`/llms-full.txt`, `/docs/llms.txt`, `/docs/raw/<page>` are the usual variants), so ONE fetch answers "does it do X" — containers, remote/headless mode, auth, agent integrations. Do it before asserting a capability either way: product pages and READMEs lag or contradict the docs, and a vendor limitation that decides feasibility is usually stated only in the docs.

## 4. Gates — a candidate failing one is out

1. A published container image or an officially documented compose/Dockerfile.
2. A browser UI, not a desktop or terminal client.
3. A reverse-proxy escape hatch: a host allow-list env (e.g. `VK_ALLOWED_HOSTS`) or a UI-password env. Without one the app answers 403 / host-mismatch behind a custom domain.
4. License from `license.spdx_id`: OSI open source preferred; `NOASSERTION` or a self-described "source-available" needs the terms read before it runs on a private host.
5. No non-disableable telemetry compiled into the server — if the self-hosting guide says the endpoint is fixed and cannot be redirected, say so and let the user decide; it usually loses on a private VPS.
6. If it runs agents itself, the agent CLIs must be available inside its container, or it must be pointable at agents already running (OpenCode/Codex/pi). Prefer the ones that bundle an agent the host already runs.

## 5. Present the proposal, then wait

The user asks for proposals first, so the deliverable is a table, not an install: repo, stars, license, one line on what it is, how it runs (image, internal port, volumes), the Caddy name and the `127.0.0.1:30xx` host port it would get, disk footprint, and the caveats. When the stars ranking and the technical fit disagree, offer two trios — a "stars" set and a "fit" set — and let the user choose. Never start pulling before he confirms, and cap the count at what he asked for.

## 6. After approval

Its own stack directory under `/opt/arch`, attached to the shared `agents` network only if it must reach the existing agents, the workspace bind-mounted so the agents and the IDE see the same files, data as bind subdirectories (never named volumes), ports published on `127.0.0.1:30xx`, `restart: unless-stopped`, uid 1000 for the bind dirs, and one Caddy route inside the existing wildcard site block plus `caddy validate` + `reload`.
