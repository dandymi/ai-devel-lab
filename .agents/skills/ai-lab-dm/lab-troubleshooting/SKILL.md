---
name: lab-troubleshooting
description: "Symptom-based diagnosis for the AI DM lab: services down/5xx, DNS/TLS, compose, agents, LLM, disk/OOM, Multica; known traps."
---

# Lab troubleshooting (symptom → checks)

## Diagnosis rules

- First read-only: `docker ps -a`, logs, ports, config validate; then one change at a time and verify.
- A responding client doesn't prove it's going through the new path: check the receiving service's logs.
- Expect a 20–30 s warm-up after a recreate: **503** = app up but not ready, **502** = proxy with no backend.
- Test from the desktop for tailnet names; from the `dev` container for services over the Docker network (because `127.0.0.1` is
  the container's loopback and tailnet :443 isn't reachable from bridges).

## Service down / unreachable

1. `docker ps --format '{{.Names}} {{.Status}}'` → 21 containers expected; `docker logs <c> --tail 100`.
2. Host/container ports: `docker inspect <c> --format '{{json .NetworkSettings.Ports}}'`; `ss -tlnp` on the host.
3. Caddy: `docker exec caddy caddy validate --config /etc/caddy/Caddyfile`; reload; check the `md5sum` of the
   Caddyfile inside/outside (`sed -i` changes the inode and the container reads the old file → `docker restart caddy`).
4. DNS/TLS: `getent hosts <fqdn>`; `curl -sv https://<fqdn>/`; certificate with `openssl s_client -servername`.
   Shell ok and browser not → browser DoH/secure-DNS; TLS ok + 502 → backend down; local CA certificate → wrong
   process on 443 (Tuxee HTTPS? check issuers).
5. Front door: `tailscale status`, `tailscale serve status`; `tailscale serve --bg --tcp=443 tcp://127.0.0.1:4430`;
   Caddy in host network on :4430.

## Compose / config changes

- `docker compose config -q` for every stack after editing; `$` not doubled (`$$`), `environment` mapping or list
  not mixed, volumes with `:`, `.env` with `KEY=VALUE`.
- `docker compose restart` doesn't re-read `.env` → `up -d`.
- Don't pipe `up -d | grep -m N` (SIGPIPE). No `docker rm -f` by image/ancestor: exact name or ID only.
- Service added to a stack with incumbents: `up -d --no-recreate`; check `StartedAt` unchanged.
- Compose placeholders (`mem_limit`, nonexistent images, already-allocated ports): read the error, `config -q` first.

## Agents and ACP

- `docker exec agent-opencode sh -c 'cd /workspace && opencode run "ok"'`; similar for pi (`pi -p "ok"`),
  codex (`codex exec --skip-git-repo-check "ok" </dev/null`), hermes (`.../hermes fallback check --live`).
- ACP: `docker exec -i`, **never** `-t`; Hermes ACP wants cwd `/workspace` (not `/home/dev/workspace`).
- **Codex** requires `/v1/responses`: the gateway must support it (LiteLLM/FreeLLMAPI yes, chat-only proxy no).
- **Paseo** behind a reverse proxy: without `PASEO_HOSTNAMES` it answers 403 "Invalid Host header".
- **OpenHands**: volume on `/.openhands` and `host.docker.internal:host-gateway`; mounts docker.sock and has no auth.
- Hermes: the web UI is an npm package pinned in the Dockerfile (updating it in the container is lost on recreate); update Hermes
  standalone in background (`--check`/`--plan` then `--yes`), then recreate.
- `hermes update` or tools installed in the image: the change in the container lives in the writable layer and disappears on
  recreate → change Dockerfile/pin and rebuild; a tool missing from the upstream image = derived Dockerfile
  (`USER root` → install → restore the upstream user).

## LLM / gateway

- `curl -s http://127.0.0.1:3050/health/liveliness`; `curl -s http://litellm:4000/health/liveliness` from the container;
  `docker logs litellm --tail 100`.
- LiteLLM without `DATABASE_URL` works but without virtual keys/logs; master key mandatory.
- FreeLLMAPI: if `ENCRYPTION_KEY` changes/is lost, the saved provider keys are unreadable; dashboard `freellm.lab`.
- Verify the cutover on the receiver's logs; for Codex test `/v1/responses`.

## Disk / memory / host

- `df -h /`, `docker system df`, `docker buildx prune -af`, `docker image prune -f`; don't delete stacks/data
  without per-item authorization; containers with files written by internal uids require a temporary mounted container.
- Swap/zswap: `swapon --show`, `cat /sys/module/zswap/parameters/{enabled,compressor}`; `dmesg -T | grep -i oom`.
  Kernel without zram; don't test with cgroup `-m` + larger allocation (thrash).
- Host with root commands: privileged container with `chroot /host` (`lab-host-maintenance`).

## Multica / orchestration

- `curl -s https://multica-api.lab.../health` (API root `/` is 404); `/api/config` for `daemon_server_url`.
- Daemon in the containers: `docker exec agent-opencode sh -c 'multica daemon status'` and `multica runtime list`;
  log `multica daemon logs -n 30`.
- Email/verification codes: no SMTP → `docker logs multica-backend 2>&1 | grep "Verification code" | tail`.
- Stale runtimes after recreates: `multica runtime delete <id>` (no cascade if no agent is linked).
- If the daemon doesn't restart after a recreate: check the entrypoint wrapper in `/opt/arch/agents/docker-compose.yml`,
  the persistent binary path and (for hermes) the PATH without `sh -lc`.

## Known traps (already seen)

- `sed -i` on a bind-mounted Caddyfile → old inode (restart caddy).
- SSH `100.89.99.65:2222` enters the `dev` container: wrong port/loopback tests if you think it's the host.
- `docker exec` for ACP always `-i`, never `-t`.
- Container→container: use service names/internal ports, not the tailnet :443 URL nor 127.0.0.1.
- `docker compose down` also removes networks created by the project unless handled carefully; to move/merge
  stacks: `down` in the old one BEFORE `up` in the new one, and consistent physical names.
- `ufw` doesn't filter Docker publishes; `gateway_gateway` is LiteLLM's own network (compose project name).
- deSEC: `propagation_delay 16m` mandatory with TTL 900; Keliweb delegation slow (up to 30-60 min).
- Don't use interactive `sudo` or ask for a password; use Docker or hand the sudo block to the user.

## LiteLLM / Hermes: valid key but `/v1/models` empty

- Symptom: an agent's virtual key authenticates (chat completion 200) but `GET /v1/models` and
  `GET /model/info` return 200 with `data: []`; Hermes (discover_models) shows "no models".
- Cause: LiteLLM keys with `models: ["*"]` → the filtered model list comes back empty.
  Fix with the master key: `POST /key/update` body `{"key": "<key>", "models": []}` (`[]` = no
  restriction). Then verify `GET /v1/models` with each key and a chat `model=auto`.
- Agent keys in `/opt/arch/gateway/keys.env` (`LITELLM_KEY_HERMES|CODEX|OPENCODE|PI`), injected
  into the containers by `/opt/arch/agents/.env` + compose. The LiteLLM image has no `curl`: use `python3`.
- Hermes (`/opt/arch/agents/hermes/config.yaml`): `model.provider: litellm`, `default: auto`,
  `base_url: http://litellm:4000/v1`, `api_mode: chat_completions`, `key_env: LITELLM_KEY_HERMES`;
  `providers.litellm.discover_models: true`; fallback `litellm/fusion` then `freellmapi/auto`
  (`FREELM_API_KEY`). After the edit: `docker restart hermes`; model cache in
  `provider_models_cache.json` (entry `custom:http://litellm:4000/v1#<hash>`).
  End-to-end test: `docker exec hermes hermes -z "Reply with only the word PONG"`.

## LiteLLM wildcards and Model Discovery

- 11 `provider/*` routes in `/opt/arch/gateway/config.yaml` (`freellmapi/*`, `gemini/*`, `groq/*`, `openrouter/*`,
  `nvidia_nim/*`, `mistral/*`, `minimax/*`, `zai/*`, `huggingface/*`, `vercel_ai_gateway/*`, `opencode-zen/*`):
  request `model: "<prefix>/<upstream-id>"`. The config read by the container is `/app/config.yaml` (bind mount),
  not `.litellm/config.yaml`; after editing: YAML check with python in the container + `docker compose restart litellm`.
- `/v1/models` lists the wildcards only with `litellm_settings.check_provider_endpoint: true` (Model Discovery):
  with keys `models: []` there are ~1420 entries in ~3 s; without the flag the wildcard routes but doesn't list, with
  `models: ["*"]` the key sees an empty list.
- `provider/<id>` answering 402/403/429 with the correct `model group` = routing ok, credit/quota missing
  on the upstream account (minimax, zai, huggingface, vercel_ai_gateway, opencode-zen, mistral) or FreeLLMAPI
  free-tier rate limit. Models via wildcard aren't in the price map: estimated spend 0, per-key permissions valid.
- Test with an agent's key: copy a python script to the VPS and `docker exec -i hermes python3 - < file`
  (a heredoc nested inside `ssh ... 'bash -s' <<` eats stdin).

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] The root cause is identified and the original symptom no longer reproduces (the check that failed now passes).
- [AT2] The fix is durable (survives a restart/recreate), does not mask the cause, and introduces no new error in the logs.
