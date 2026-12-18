# LLM gateways, provider aggregators and agent wiring

Four different jobs get conflated under "LLM proxy". Decide which layer is missing before installing anything; they compose (gateway in front, aggregator upstream, per-client keys at the edges).

| Role | What it solves | Representative | Notes |
|---|---|---|---|
| Provider aggregator | one OpenAI endpoint over many free tiers/providers, routing + failover on rate limits | FreeLLMAPI (`ghcr.io/tashfeenahmed/freellmapi`) | catalog of free tiers; "personal experimentation" ToS caveat; requests leave for third parties — it is a router, not local inference |
| Governance gateway | per-client virtual keys, budgets, spend logs, retries/fallbacks, one place to change models | LiteLLM (`ghcr.io/berriai/litellm:main-stable`) | the layer a growing agent fleet actually needs; ~3-4 GB image |
| Gateway alt | same, Go core + bundled UI | Bifrost (`maximhq/bifrost`) | pick ONE of gateway alternatives, not both |
| UI-first multi-tenant gateway | key distribution + console | new-api (`calciumion/new-api`) | AGPL-3.0 + attribution obligations; `one-api` is the stale ancestor (no pushes for ~a year) |
| Key pool | rotate many keys of the SAME provider | gpt-load (`tbphp/gpt-load`) | only worth it with 10+ keys per provider |
| Agent control plane | route Claude Code/Codex/OpenCode/Pi through one endpoint | claude-code-router | desktop/Electron-first; the headless server alone has no UI — watch, do not adopt on a VPS |
| Observability | tracing, cost per request/session | Langfuse, Helicone | complement, not a substitute |

Portkey gateway is MIT and fast but exposes no self-hosted UI (dashboard is hosted), which makes it a config file for a single-operator host — skip unless that is wanted.

## FreeLLMAPI container

- `PORT=3001`, `ENCRYPTION_KEY` (hex) REQUIRED — provider keys are encrypted with it; losing it orphans every stored key.
- State is SQLite under `/app/server/data` (bind-mount that dir, run as the image's uid). `/health` is the unauthenticated probe; `/v1/*` answers 401 without the unified key, which is the correct state, not a fault.
- First run prints a setup code and says a unified `freellmapi-…` key was generated; read them with `docker logs <c> | grep -iE 'setup code|unified API key'` and have the USER finish the dashboard (password, premium activation) and paste the key into the 600 env file themselves — never route a credential through chat.
- Ships keyless providers enabled (kilo, ovh, parallel, …), so `/v1/chat/completions` with `model: auto` works before any user key is added. It syncs its model catalog on boot and every 12 h.

## LiteLLM container

- `ghcr.io/berriai/litellm:main-stable`, listen 4000; `command: [--config, /app/config.yaml, --port, 4000, --num_workers, 1]`.
- env: `LITELLM_MASTER_KEY` (sk-…), `LITELLM_SALT_KEY` (encrypts provider keys in the DB — do not rotate casually), `DATABASE_URL`, plus the upstream keys referenced from the config. Optional direct-provider slots (50 standard names such as `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`) sit empty in the same `.env` and are ignored until filled — after filling, `docker compose up -d litellm` to reload env; reference them from `config.yaml` with `os.environ/<NAME>`.
- Give it its OWN postgres role+database, not the credentials of another app on the shared server: `docker exec -i dbpgsql psql -U <superuser> -d <db>` uses the socket's local trust, so no password is needed for the bootstrap — but drive that SQL from a scp'd script, never inline (quoting). LiteLLM creates its tables and indexes on first start (watch the log until "Request-log indexes are all in place").
- Attach it to the network(s) of BOTH its upstream and the DB (`common` + `agents` here) so `dbpgsql` and `freellmapi` resolve by name.
- `config.yaml`: each entry `model_name` (what clients ask for) + `litellm_params: {model: openai/<upstream-name>, api_base: http://<svc>:<port>/v1, api_key: os.environ/<VAR>}`. OpenAI-compatible upstreams need the `openai/` prefix; LiteLLM strips it and sends the bare name. Order the fallbacks explicitly: `litellm_settings: {fallbacks: [{auto: ["fusion", "claude-sonnet-4-5"]}], drop_params: true}`.
- `general_settings: {master_key: os.environ/LITELLM_MASTER_KEY, database_url: os.environ/DATABASE_URL, store_model_in_db: true}`.
- Virtual keys: `POST /key/generate {"key_alias": "<agent>", "models": ["*"]}` with the master key; store each returned key in a 600 env file. **`max_budget: 0` means zero budget and blocks every request** — omit the field for unlimited instead of "0 for no limit".
- Verify in this order: `/health/liveliness` → `/v1/models` (master key) → `/v1/chat/completions` (virtual key) → **`/v1/responses` (virtual key) whenever Codex is a client**, since that is the API Codex speaks → `/ui/` 200 → DB proof that governance works: `select key_alias from "LiteLLM_VerificationToken"` and `select count(*), max(model) from "LiteLLM_SpendLogs"`. Spend logs land a few seconds AFTER the response; an empty table right after the first call is lag, not a defect — re-read before concluding.

## Wiring each agent to an OpenAI-compatible endpoint

The key env var must exist INSIDE each agent container: add it to the service's `environment:` in the agents compose (from the 600 env file) and recreate — a config file alone is not enough.

- **opencode** — `~/.config/opencode/opencode.json`: `provider.<id> = {npm: "@ai-sdk/openai-compatible", name, options: {baseURL, apiKey: "{env:VAR}"}, models: {"<model>": {name}}}`. Verify with `opencode models | grep <id>` and `opencode run --model <id>/<model> "Rispondi solo: OK"`.
- **codex** — `~/.codex/config.toml`: top-level `model` + `model_provider`, then `[model_providers.<id>] {name, base_url, env_key, wire_api = "responses"}`. Non-interactive proof: `codex exec --skip-git-repo-check "..." </dev/null` — without `--skip-git-repo-check` it refuses outside a git dir, and without stdin redirected it waits for input. Warnings about bubblewrap and "model metadata for <alias> not found" are cosmetic; the alias is unknown to codex's catalog, not broken.
- **pi** — `<agent-dir>/models.json` (`~/.pi/agent/models.json`): `providers.<id> = {baseUrl, api: "openai-completions", apiKey: "$VAR", models: [{id}]}`; keys interpolate env, and a dummy string is valid for endpoints that ignore it. Proof: `pi -p --model <id>/<model> "..."`.
- **hermes** — `config.yaml` needs a TOP-LEVEL `providers:` map entry `{name, base_url, key_env, transport: openai_chat}`; a `fallback_providers:` entry alone does not define the provider and `hermes fallback check` fails with "Unknown provider '<id>'" (static check, no request). With both in place `hermes fallback check --live` must show `ready` with a latency, which is the only proof inference actually works. Keep the existing primary untouched and add the gateway as fallback (`- provider: <id>, model: <m>, base_url, key_env`) — a fallback only fires on rate-limit/5xx/connection errors, so nothing current breaks.

Migrate ONE agent at a time and leave the others on their previous endpoint until the routed call is proven; that keeps the blast radius at one config file and makes the rollback a one-line revert.

Cutover rules that apply to every agent:

- Point the agent's DEFAULT at the gateway in the same pass, not only a flag the operator has to remember: opencode takes a top-level `"model": "<provider>/<model>"` in `opencode.json` (prove it by running WITHOUT `--model`); codex takes top-level `model` + `model_provider`; pi and hermes have their own default fields. A provider that exists but is never selected is not a migration.
- Keep the previously working provider block in the same file (a second entry or a comment) so the rollback is flipping one line — `model_provider = "<old>"` — never a config rebuilt from memory.
- Prove the cutover from the GATEWAY, not from the client: the agent printing "OK" is fully compatible with it still using its old endpoint. Two signatures: the gateway's own log shows `POST /v1/responses` (codex) or `POST /v1/chat/completions` `200 OK` from the agent container's IP, and `LiteLLM_SpendLogs` grows by exactly the number of calls made. A run that leaves the row count unchanged took another path — keep debugging, do not report success.
- Agent CLIs reuse the obvious flag names for something else: in codex `-p/--profile` selects the SANDBOX policy, not a config profile, so it cannot choose a provider — the provider comes from `model_provider` in `config.toml`.
