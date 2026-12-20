---
name: lab-troubleshooting
description: "Diagnosi per sintomi del lab AI DM: servizi giù/5xx, DNS/TLS, compose, agenti, LLM, disco/OOM, Multica; trappole note."
---

# Troubleshooting del lab (sintomo → controlli)

## Regole di diagnosi

- Prima leggi-only: `docker ps -a`, log, porte, config validate; poi un solo cambiamento per volta e verifica.
- Un client che risponde non dimostra che passa dal percorso nuovo: controlla i log del servizio ricevente.
- Da un recreate aspettati warm-up 20–30 s: **503** = app up ma non pronta, **502** = proxy senza backend.
- Testa dal desktop per i nomi tailnet; dal container `dev` per i servizi via rete Docker (perché `127.0.0.1` è
  il loopback del container e il tailnet :443 non è raggiungibile dai bridge).

## Servizio giù / non raggiungibile

1. `docker ps --format '{{.Names}} {{.Status}}'` → 21 container attesi; `docker logs <c> --tail 100`.
2. Porte host/container: `docker inspect <c> --format '{{json .NetworkSettings.Ports}}'`; `ss -tlnp` sull'host.
3. Caddy: `docker exec caddy caddy validate --config /etc/caddy/Caddyfile`; reload; verifica `md5sum` del
   Caddyfile dentro/fuori (`sed -i` cambia inode e il container legge il vecchio file → `docker restart caddy`).
4. DNS/TLS: `getent hosts <fqdn>`; `curl -sv https://<fqdn>/`; certificato con `openssl s_client -servername`.
   Shell ok e browser no → DoH/secure-DNS del browser; TLS ok + 502 → backend giù; certificato CA locale → processo
   sbagliato sulla 443 (Tuxee HTTPS? controlla issuers).
5. Front door: `tailscale status`, `tailscale serve status`; `tailscale serve --bg --tcp=443 tcp://127.0.0.1:4430`;
   Caddy in network host su :4430.

## Compose / modifiche config

- `docker compose config -q` per ogni stack dopo editing; `$` non raddoppiati (`$$`), `environment` mapping o lista
  non misti, volumi con `:`, `.env` con `KEY=VALUE`.
- `docker compose restart` non rilegge `.env` → `up -d`.
- Non usare pipe `up -d | grep -m N` (SIGPIPE). Non `docker rm -f` per immagine/ancestor: solo nome esatto o ID.
- Servizio aggiunto a stack con incumbent: `up -d --no-recreate`; verifica `StartedAt` invariato.
- Placeholder compose (`mem_limit`, immagini inesistenti, porte già allocate): leggere l'errore, `config -q` prima.

## Agenti e ACP

- `docker exec agent-opencode sh -c 'cd /workspace && opencode run "ok"'`; analoghi per pi (`pi -p "ok"`),
  codex (`codex exec --skip-git-repo-check "ok" </dev/null`), hermes (`.../hermes fallback check --live`).
- ACP: `docker exec -i`, **mai** `-t`; Hermes ACP vuole cwd `/workspace` (non `/home/dev/workspace`).
- **Codex** richiede `/v1/responses`: il gateway deve supportarlo (LiteLLM/FreeLLMAPI sì, proxy solo-chat no).
- **Paseo** dietro reverse proxy: senza `PASEO_HOSTNAMES` risponde 403 "Invalid Host header".
- **OpenHands**: volume su `/.openhands` e `host.docker.internal:host-gateway`; monta docker.sock e non ha auth.
- Hermes: web UI è npm pinnata nel Dockerfile (aggiornarla nel container si perde al recreate); update Hermes
  standalone in background (`--check`/`--plan` poi `--yes`), poi recreate.
- `hermes update` o tool installati nell'immagine: la modifica nel container vive nel layer writable e sparisce al
  recreate → cambiare Dockerfile/pin e rebuildare; un tool mancante in immagine upstream = Dockerfile derivato
  (`USER root` → install → ripristinare l'utente upstream).

## LLM / gateway

- `curl -s http://127.0.0.1:3050/health/liveliness`; `curl -s http://litellm:4000/health/liveliness` dal container;
  `docker logs litellm --tail 100`.
- LiteLLM senza `DATABASE_URL` funziona ma senza chiavi virtuali/log; master key obbligatoria.
- FreeLLMAPI: se `ENCRYPTION_KEY` cambia/perde, le chiavi provider salvate sono illeggibili; dashboard `freellm.lab`.
- Verifica il cutover sui log del ricevente; per Codex testa `/v1/responses`.

## Disco / memoria / host

- `df -h /`, `docker system df`, `docker buildx prune -af`, `docker image prune -f`; non cancellare stack/dati
  senza autorizzazione per voce; container con file scritti da uid interni richiedono container temporaneo montato.
- Swap/zswap: `swapon --show`, `cat /sys/module/zswap/parameters/{enabled,compressor}`; `dmesg -T | grep -i oom`.
  Kernel senza zram; non testare con cgroup `-m` + allocazione maggiore (thrash).
- Host con comandi root: container privilegiato con `chroot /host` (`lab-host-maintenance`).

## Multica / orchestrazione

- `curl -s https://multica-api.lab.../health` (root `/` API è 404); `/api/config` per `daemon_server_url`.
- Daemon nei container: `docker exec agent-opencode sh -c 'multica daemon status'` e `multica runtime list`;
  log `multica daemon logs -n 30`.
- Email/codici di verifica: nessun SMTP → `docker logs multica-backend 2>&1 | grep "Verification code" | tail`.
- Runtime stantii dopo recreate: `multica runtime delete <id>` (senza cascade se nessun agente legato).
- Se il daemon non riparte dopo recreate: controlla il wrapper entrypoint in `/opt/arch/agents/docker-compose.yml`,
  il path del binario persistente e (per hermes) il PATH senza `sh -lc`.

## Trappole note (già viste)

- `sed -i` su Caddyfile bind-montato → inode vecchio (restart caddy).
- SSH `100.89.99.65:2222` entra nel container `dev`: test porte/loopback sbagliati se credi sia l'host.
- `docker exec` su ACP sempre `-i`, mai `-t`.
- Container→container: usa nomi servizio/porte interne, non URL tailnet :443 né 127.0.0.1.
- `docker compose down` elimina anche reti create dal progetto se non gestite con attenzione; per spostare/mergiare
  stack: `down` nel vecchio PRIMA di `up` nel nuovo, e nomi fisici coerenti.
- `ufw` non filtra i publish Docker; `gateway_gateway` è una rete propria di LiteLLM (nome progetto compose).
- deSEC: `propagation_delay 16m` obbligatorio con TTL 900; delega Keliweb lenta (fino a 30-60 min).
- Non usare `sudo` interattivo né chiedere password; usa Docker o passa blocco sudo all'utente.

## LiteLLM / Hermes: chiave valida ma `/v1/models` vuoto

- Sintomo: la chiave virtuale di un agente autentica (chat completion 200) ma `GET /v1/models` e
  `GET /model/info` rispondono 200 con `data: []`; Hermes (discover_models) mostra "nessun modello".
- Causa: chiavi LiteLLM con `models: ["*"]` → la lista modelli filtrata torna vuota.
  Fix con master key: `POST /key/update` body `{"key": "<chiave>", "models": []}` (`[]` = nessuna
  restrizione). Verificare poi `GET /v1/models` con ogni chiave e una chat `model=auto`.
- Chiavi agenti in `/opt/arch/gateway/keys.env` (`LITELLM_KEY_HERMES|CODEX|OPENCODE|PI`), iniettate
  nei container da `/opt/arch/agents/.env` + compose. L'immagine LiteLLM non ha `curl`: usare `python3`.
- Hermes (`/opt/arch/agents/hermes/config.yaml`): `model.provider: litellm`, `default: auto`,
  `base_url: http://litellm:4000/v1`, `api_mode: chat_completions`, `key_env: LITELLM_KEY_HERMES`;
  `providers.litellm.discover_models: true`; fallback `litellm/fusion` poi `freellmapi/auto`
  (`FREELM_API_KEY`). Dopo l'edit: `docker restart hermes`; cache modelli in
  `provider_models_cache.json` (voce `custom:http://litellm:4000/v1#<hash>`).
  Test end-to-end: `docker exec hermes hermes -z "Rispondi solo con la parola PONG"`.

## LiteLLM wildcard e Model Discovery

- 11 rotte `provider/*` in `/opt/arch/gateway/config.yaml` (`freellmapi/*`, `gemini/*`, `groq/*`, `openrouter/*`,
  `nvidia_nim/*`, `mistral/*`, `minimax/*`, `zai/*`, `huggingface/*`, `vercel_ai_gateway/*`, `opencode-zen/*`):
  richiesta `model: "<prefisso>/<id-upstream>"`. La config letta dal container è `/app/config.yaml` (bind mount),
  non `.litellm/config.yaml`; dopo edit: check YAML con python nel container + `docker compose restart litellm`.
- `/v1/models` elenca le wildcard solo con `litellm_settings.check_provider_endpoint: true` (Model Discovery):
  con chiavi `models: []` sono ~1420 voci in ~3 s; senza il flag la wildcard instrada ma non elenca, con
  `models: ["*"]` la chiave vede lista vuota.
- `provider/<id>` che risponde 402/403/429 con `model group` corretto = routing ok, manca credito/quota
  sull'account upstream (minimax, zai, huggingface, vercel_ai_gateway, opencode-zen, mistral) o rate-limit
  free-tier FreeLLMAPI. I modelli via wildcard non sono nel price map: spend stimata 0, permessi per chiave validi.
- Test con la chiave di un agente: copiare uno script python sul VPS e `docker exec -i hermes python3 - < file`
  (un heredoc annidato dentro `ssh ... 'bash -s' <<` si mangia lo stdin).
