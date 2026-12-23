---
name: lab-llm-access
description: "Model access service: LiteLLM governance gateway, FreeLLMAPI router, virtual keys, fallbacks and agent wiring."
---

# Model access (governance + providers)

```
agents (opencode, codex, pi, hermes)
  └─▶ LiteLLM 127.0.0.1:3050 → 4000  (gateway stack, UI /ui)
        └─▶ FreeLLMAPI 3040 → 3001    (agents stack, dashboard freellm.lab)
              └─▶ remote LLM providers
```

## Components

- **Governance gateway** stack `/opt/arch/gateway`: `litellm` (`ghcr.io/berriai/litellm:main-stable`),
  `127.0.0.1:3050→4000`, networks `gateway_gateway` + `common` + `agents`.
  Files: `docker-compose.yml`, `config.yaml` (`model_list` + `fallbacks`), `.env` 600 (`LITELLM_MASTER_KEY`,
  `LITELLM_SALT_KEY`, `DATABASE_URL`, `FREELM_API_KEY`), `keys.env` 600 (`LITELLM_KEY_<AGENT>`).
  DB `litellm` on `dbpgsql:5432`, role `litellm`. Without `DATABASE_URL` LiteLLM works but doesn't manage virtual
  keys/logs; the master key is mandatory. Never print master key/virtual key.
- **Provider router** stack `agents`: `freellmapi` (`ghcr.io/tashfeenahmed/freellmapi`), `127.0.0.1:3040→3001`,
  data `./freellmapi/data`, `ENCRYPTION_KEY` in `.env`, premium license active; dashboard
  `https://freellm.lab.danielemaraschi.it`. OpenAI-compatible endpoint `/v1` in front of ~87 providers, `auto`
  routing, failover on rate limits, encrypted provider keys. If `ENCRYPTION_KEY` is lost the saved keys
  become unreadable.

## Models and fallbacks

- Explicit aliases in `model_list` (routed via FreeLLMAPI): `auto`, `fusion`, `claude-sonnet-4-5`,
  `deepseek-v4.1-flash`, `qwen3.8-27b`; plus an explicit alias for each direct provider (200 OK:
  `gemini-3.1-flash-lite`, `groq-gpt-oss-20b`, `openrouter-glm-5.3`, `nvidia-nemotron-omni-30b`; with a key
  but no credit/quota until recharged: `mistral-small`, `minimax-m3.1-flash`, `zai-glm-5.3`,
  `hf-deepseek-v4.1-flash`, `vercel-claude-haiku-4.5`, `opencode-zen-deepseek`).
- **Wildcard routing — 11 providers, the whole catalog with one entry each** (`config.yaml`):
  `freellmapi/*`, `gemini/*`, `groq/*`, `openrouter/*`, `nvidia_nim/*`, `mistral/*`, `minimax/*`, `zai/*`,
  `huggingface/*`, `vercel_ai_gateway/*`, `opencode-zen/*`.
  Request: `model = "<prefix>/<upstream-id>"` (e.g. `freellmapi/deepseek-v4.1-flash-1017`,
  `groq/openai/gpt-oss-20b`, `openrouter/z-ai/glm-5.3:free`). Custom OpenAI-compatible providers
  (`freellmapi/*`, `opencode-zen/*`) have `model: "openai/*"` + `api_base` and the suffix is passed upstream;
  native providers have `model: "<provider>/*"`.
- **Model Discovery active** (`litellm_settings.check_provider_endpoint: true`): `/v1/models` lists ~1420
  models in ~3 s (freellmapi 514, openrouter 382, opencode-zen 116, vercel 104, nvidia_nim 91, mistral 88,
  gemini 50, zai 20, minimax 16, groq 12, huggingface 12, + 15 aliases). Virtual keys with `models: []`
  see them all; a restricted key must include the pattern or the names. Credit/quota limits remain
  the upstream account's (429/402/403 even with correct routing). Models served via wildcard aren't in the
  price map: estimated spend may show 0 (per-key permissions/budget remain valid).
- Fallback: `auto → fusion → claude-sonnet-4-5`.
- Virtual keys: one per agent, generated with `POST /key/generate` from the master key and saved in `keys.env` (600).
  In `.env`/compose any `$` must be doubled (`$$`). Key with `models: []` = no restriction
  (don't use `["*"]`: `/v1/models` would come back empty).
- Direct provider API keys: 50 standard LiteLLM slots in `gateway/.env` (block `# Provider API keys`;
  empty = ignored; currently set: FREELM, GEMINI, GROQ, OPENROUTER, NVIDIA, MISTRAL, MINIMAX, ZAI, HF_TOKEN,
  AI_GATEWAY, OPENCODE). Value after `=` → `cd /opt/arch/gateway && docker compose up -d litellm`;
  in `config.yaml` `api_key: os.environ/<NAME>`. Adding a provider: wildcard + optional alias, then
  `docker compose restart litellm` (config.yaml bind-mounted, re-read on restart); backup `config.yaml.bak-*`
  and YAML check (`docker exec litellm python -c "import yaml; yaml.safe_load(open('/app/config.yaml'))"`).

## Agent wiring

- **opencode**: default `litellm/auto` — `agents/opencode/home/.config/opencode/opencode.json` (freellmapi + litellm providers).
- **codex**: litellm provider, `wire_api = "responses"` (needs `/v1/responses`, supported by LiteLLM/FreeLLMAPI;
  a chat-only proxy no) — `agents/codex/home/.codex/config.toml`.
- **pi**: litellm provider — `agents/pi/home/.pi/agent/models.json`.
- **hermes**: provider `litellm`, default `auto`, base_url `http://litellm:4000/v1`, `key_env LITELLM_KEY_HERMES`,
  fallback litellm/fusion → freellmapi/auto — `/opt/arch/agents/hermes/config.yaml`.
- Every agent container has `LITELLM_KEY_<AGENT>` and `FREELM_API_KEY` in its env (stack `agents/.env`). **LiteLLM is the primary provider** for all agents (Hermes, OpenCode, Pi, Codex); FreeLLMAPI remains as fallback.
- After provider/endpoint changes, prove the cutover from the receiving side (LiteLLM logs), not just from the client.

## Verifications

```bash
curl -s http://127.0.0.1:3050/health/liveliness && echo
docker exec agent-opencode sh -c 'curl -s http://litellm:4000/health/liveliness'
docker logs litellm --tail 100          # don't print headers with keys
```
- Admin UI: https://litellm.lab.danielemaraschi.it/ui/
- Router dashboard: https://freellm.lab.danielemaraschi.it
- Quick agent test: `docker exec agent-opencode sh -c 'cd /workspace && opencode run "ok"'` (must answer
  through the gateway; check LiteLLM logs if it fails).

## Notes

- All four agents are migrated to LiteLLM; cleanup of direct providers and per-key budget/quota remain open
  evaluation items.
- Token rotation: overwrite the file, no rebuild; expiry table in `/opt/arch/VPS-INVENTORY.md`.
- Provider API keys from `gateway/.env` don't show in the LiteLLM UI (API Keys = virtual keys only; `/credentials` are the ones saved in DB): they are invisible env vars, operative only if a model references them (`api_key: os.environ/<NAME>` in `config.yaml` or in the API key field of Add Model). To verify they reached the container: `docker exec litellm python3 -c "import os; print([k for k in os.environ if k.endswith((\"_API_KEY\",\"_TOKEN\")) and os.environ[k]])"` (names, never values).

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] Gateway is up: litellm health/`/v1/models` returns 200 and per-agent virtual keys resolve (`LITELLM_KEY_*`).
- [AT2] An agent wired to the gateway passes `hermes fallback check --live` (ready with a latency) and freeLLMAPI's provider list is reachable.
- [AT3] Wildcard-model keys show a non-empty `/v1/models` (fixed via POST /key/update to `models:[]` where needed).
