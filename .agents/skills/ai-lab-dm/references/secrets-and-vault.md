# Secrets on the VPS: docker secrets + caveau cloud

Two layers:
- MACHINE layer: docker compose `secrets:` — values as 600 files under /opt/arch/secrets/, mounted read-only at /run/secrets/<name>. A container reads its secret itself; nothing plaintext in the compose.
- HUMAN layer: a cloud password safe with Bitwarden-compatible clients — the operator's single view
  of every credential; nothing self-hosted on the VPS.

## Migrating a plaintext compose password to a docker secret

All host-side, in ONE python script that never prints a value:
1. Read the current value from its live source (compose line or .env KEY=VALUE) and write it to /opt/arch/secrets/<name> with os.open(..., 0o600).
2. Replace the KEY line with the *_FILE form IN THE STYLE OF ITS OWN environment block — a mapping-style line inside a list-style block is a YAML error (`did not find expected '-' indicator`); peek at the next non-comment line of the block and match `- KEY_FILE=...` vs `KEY_FILE: ...`. Then add service-level `secrets: [<name>]` above `environment:`.
3. Add the top-level section: `secrets: <name>: { file: /opt/arch/secrets/<name> }`.
4. `docker compose config -q` BEFORE touching containers; then `up -d` recreates only that service; prove the mount (`docker exec <c> sh -c 'test -r /run/secrets/<name> && echo ok'`) and function (e.g. `mysqladmin ping -uroot -p$(cat /run/secrets/<name>)` read INSIDE the container).
5. Only after the checks pass, delete the old plaintext source (the .env file or the old compose line). Consumers that had the same value in their own env keep working — the value never changed, only its storage.

## Image support matrix for *_FILE
- postgres: POSTGRES_PASSWORD_FILE ✓ · mysql: MYSQL_ROOT_PASSWORD_FILE ✓
- gitea: env-only — GITEA__database__PASSWD has no _FILE form · caddy: env-only — {env.VAR} in the Caddyfile; a file-backed value would need an entrypoint wrapper, not worth the fragility
- No _FILE support ⇒ the value stays in a 600 agent-only file, the limitation is documented in the inventory, and the vault holds the human backup of the same value.

## Seeding the cloud safe without secrets through chat
- Build a Bitwarden import JSON host-side by reading the live values (chmod 600): {"encrypted": false, "items": [{"type": 1, "name": ..., "login": {"username": ..., "password": ..., "uris": [...]}, "notes": ...}]}
- User flow: log into the cloud safe (web vault) → Tools → Import data (Bitwarden .json) → then DELETE the import file immediately: it is plaintext by design.
- The operator's safe is a cloud service (Bitwarden ecosystem clients: browser extension, desktop/mobile apps);
  the VPS runs no self-hosted password vault.

## A new service consuming the shared DBs

The shared DB containers (dbpgsql/dbmysql on the common network) outlive any single consumer — gitea, a webmail, whatever comes next. Onboarding recipe:

1. Generate the consumer's DB password host-side into /opt/arch/secrets/<svc>_db_password (600) — the operative copy; the vault entry comes via the import pattern.
2. Create schema + user with a python-built SQL file (password substituted host-side, never in chat or argv), piped via `docker exec -i <db> sh -c 'mysql -uroot -p$(cat /run/secrets/<root secret>)' < /tmp/svc.sql` then delete the file. The user MUST be `'<svc>'@'%'` — consumers connect from bridge-network container IPs, not localhost. Grant only on its own schema, and verify with `SHOW GRANTS FOR '<svc>'@'%'` before declaring done.
3. SQL pitfalls: never type a password-setting statement from memory — the supported form on MySQL 8 is `ALTER USER 'x'@'%' IDENTIFIED BY '<pw>'` (old PASSWORD()-style helpers are gone). A multi-statement script that errors midway leaves EARLIER lines committed: check what actually took effect (SHOW DATABASES / SHOW GRANTS) and re-run idempotently (`CREATE ... IF NOT EXISTS`) instead of assuming the script failed or succeeded as a unit.
4. Config injection for images with no *_FILE support whose entrypoint generates the main config only when the file is ABSENT: mount a complete custom config over that path — the entrypoint's `[ ! -e config ]` check keeps yours, so your file is the source of truth. Read secrets inside it with `getenv('VAR')` fed by a per-service env_file (600): no plaintext in any mounted file, no compose env inlining.
5. The consumer joins its OWN group network plus `common` (service-level `networks: [<own>, common]`, footer `common: { external: true }`) and reaches the DB by service DNS name — nothing about the DB changes, so values that worked for previous consumers keep working.

## One source of truth for machine secrets? (recorded decision)

Asked whether to collapse the two layers into a single vault the machines read from, the choice on this host is KEEP the two-layer scheme (user-confirmed; also in the fact store). Reuse this reasoning when the question returns:
- OpenBao / HashiCorp Vault: KV+API fits machines, but on a single node every reboot needs a manual unseal — auto-unseal wants a cloud KMS or a second instance, and the single-node workaround (unseal-key file 0400 on the same disk) is protection-equivalent to the 600 files it would replace, while breaking unattended `restart: always` boots.
- Infisical (MIT, the real one-place candidate: web UI + machine tokens + `infisical run` wrapper, no unseal): costs three containers (app+postgres+redis, ~4 GB) and makes every consumer's boot depend on it being up — a new SPOF; the last mile persists anyway (each service still carries a scoped token as a file).
- Single-node docker swarm secrets: same `secrets:` syntax already in use, but `docker stack deploy` drops `build:` and `env_file:`, and its port publishing (ingress, or host-mode on 0.0.0.0) breaks the tailscale-IP/loopback bind pattern — while raft on one node stores the encryption key next to the data: no real gain. The compose `secrets:` definitions are already swarm-portable, so nothing is owed to a future switch.
- Revisit criteria: many more services, more people, rotation/dynamic-secrets or compliance needs. Below that scale, the duplication is two documented files — cheaper than any platform.
- A password-manager vault (Bitwarden-class) can never be the machine layer: zero-knowledge means only the master-password holder can decrypt, so there is no API a container could fetch its own secret from at boot.