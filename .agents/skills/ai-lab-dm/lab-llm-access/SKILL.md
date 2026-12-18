---
name: lab-llm-access
description: "Servizio di accesso ai modelli: gateway di governance LiteLLM, router FreeLLMAPI, chiavi virtuali, fallback e wiring agenti."
---

# Accesso ai modelli (governance + provider)

```
agenti (opencode, codex, pi, hermes)
  └─▶ LiteLLM 127.0.0.1:3050 → 4000  (stack gateway, UI /ui)
        └─▶ FreeLLMAPI 3040 → 3001    (stack agents, dashboard freellm.lab)
              └─▶ provider LLM remoti
```

## Componenti

- **Gateway di governance** stack `/opt/arch/gateway`: `litellm` (`ghcr.io/berriai/litellm:main-stable`),
  `127.0.0.1:3050→4000`, reti `gateway_gateway` + `common` + `agents`.
  File: `docker-compose.yml`, `config.yaml` (`model_list` + `fallbacks`), `.env` 600 (`LITELLM_MASTER_KEY`,
  `LITELLM_SALT_KEY`, `DATABASE_URL`, `FREELM_API_KEY`), `keys.env` 600 (`LITELLM_KEY_<AGENTE>`).
  DB `litellm` su `dbpgsql:5432`, ruolo `litellm`. Senza `DATABASE_URL` LiteLLM funziona ma non gestisce chiavi
  virtuali/log; la master key è obbligatoria. Non stampare mai master key/virtual key.
- **Router provider** stack `agents`: `freellmapi` (`ghcr.io/tashfeenahmed/freellmapi`), `127.0.0.1:3040→3001`,
  dati `./freellmapi/data`, `ENCRYPTION_KEY` in `.env`, licenza premium attiva; dashboard
  `https://freellm.lab.danielemaraschi.it`. Endpoint OpenAI-compatibile `/v1` davanti a ~87 provider, routing
  `auto`, failover sui rate limit, chiavi provider cifrate. Se si perde `ENCRYPTION_KEY` le chiavi salvate
  diventano illeggibili.

## Modelli e fallback

- Esposti da LiteLLM: `auto`, `fusion`, `claude-sonnet-4-5`, `deepseek-v4.1-flash`, `qwen3.8-27b` — tutti instradati
  su FreeLLMAPI.
- Modelli diretti in `config.yaml` (uno per provider, chiave da `.env` con `os.environ/<VAR>`): 200 OK
  `gemini-3.1-flash-lite`, `groq-gpt-oss-20b`, `openrouter-glm-5.3`, `nvidia-nemotron-omni-30b`;
  con chiave ma errore credito/quota: `mistral-small`, `minimax-m3.1-flash`, `zai-glm-5.3`, `hf-deepseek-v4.1-flash`,
  `vercel-claude-haiku-4.5`, `opencode-zen-deepseek`.
- Fallback: `auto → fusion → claude-sonnet-4-5`.
- Chiavi virtuali: una per agente, generate con `POST /key/generate` dalla master key e salvate in `keys.env` (600).
  In `.env`/compose gli eventuali `$` vanno raddoppiati (`$$`).
- Provider API keys dirette: 50 slot standard LiteLLM in `gateway/.env` (blocco `# Provider API keys`;
  vuoti = ignorati, restano nel file). Valore dopo `=` → `cd /opt/arch/gateway && docker compose up -d litellm`;
  in `config.yaml` `api_key: os.environ/<NOME>`. Elenco completo in `ARCHITETTURA.md` §5.1.

## Wiring degli agenti

- **opencode**: default `litellm/auto` — `agents/opencode/home/.config/opencode/opencode.json` (provider freellmapi + litellm).
- **codex**: provider litellm, `wire_api = "responses"` (serve `/v1/responses`, supportato da LiteLLM/FreeLLMAPI;
  un proxy solo-chat no) — `agents/codex/home/.codex/config.toml`.
- **pi**: provider litellm — `agents/pi/home/.pi/agent/models.json`.
- **hermes**: fallback 1 `litellm/auto`; primario `kimi-k3` esterno (punto aperto: portare il primario in LiteLLM).
- Ogni container agenti ha `LITELLM_KEY_<AGENTE>` e `FREELM_API_KEY` nell'env (stack `agents/.env`). **LiteLLM e il provider primario** per tutti gli agenti (Hermes, OpenCode, Pi, Codex); FreeLLMAPI resta come fallback.
- Dopo cambi di provider/endpoint dimostrare il cutover dal lato ricevente (log LiteLLM), non solo dal client.

## Verifiche

```bash
curl -s http://127.0.0.1:3050/health/liveliness && echo
docker exec agent-opencode sh -c 'curl -s http://litellm:4000/health/liveliness'
docker logs litellm --tail 100          # non stampare header con chiavi
```
- UI admin: https://litellm.lab.danielemaraschi.it/ui/
- Dashboard router: https://freellm.lab.danielemaraschi.it
- Test rapido di un agente: `docker exec agent-opencode sh -c 'cd /workspace && opencode run "ok"'` (deve rispondere
  passando dal gateway; controlla log LiteLLM se fallisce).

## Note

- I quattro agenti sono migrati a LiteLLM; pulizia dei provider diretti e budget/quote per chiave restano punti
  di valutazione aperti.
- Rotazione token: sovrascrivere il file, nessun rebuild; tabella scadenze in `/opt/arch/INVENTARIO-VPS.md`.
- Le provider API key da `gateway/.env` non compaiono nella UI LiteLLM (API Keys = solo chiavi virtuali; le `/credentials` sono quelle salvate in DB): sono env invisibili, operative solo se un modello le referenzia (`api_key: os.environ/<NOME>` in `config.yaml` o nel campo API key di Add Model). Per verificare che siano arrivate nel container: `docker exec litellm python3 -c "import os; print([k for k in os.environ if k.endswith((\"_API_KEY\",\"_TOKEN\")) and os.environ[k]])"` (nomi, mai valori).
