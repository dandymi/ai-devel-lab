---
name: lab-security-and-access
description: "Lab security and access management: secrets, tokens, cloud vault, SSH/gh identities, permissions, exposure."
---

# Security and access management

## Principles

- External surface: **tailnet** only. No port facing the internet; the only external listener is `tailscaled :443`.
- Container ports only `127.0.0.1` or tailnet IP `100.89.99.65`; never `0.0.0.0`. UFW doesn't filter Docker publishes:
  explicit binding is the defense. UFW only manages host services (`in on tailscale0` for 80/3389/8000/8081/9443).
- Secrets: never in chat, logs, repos, plaintext compose or docs/skills. Files 600 in `/opt/arch/secrets` and `.env`
  per stack (600); docker secrets mounted in `/run/secrets` where supported. Human vault: cloud vault (Bitwarden client).
- Host user `agent` uid 1000 group docker **no sudo**; container uid 1000; the docker group is root-equivalent
  on the engine (host commands via chroot container, see `lab-host-maintenance`).
- Commands requiring approval (delete root path, restart container, remote pipe to shell) in separate calls.

## Secrets and key files

- `/opt/arch/secrets/` (600): `dbpgsql_password`, `mysql_root_password` (docker secrets), `github_token` (dandymi),
  `gh_nexi_token` (CO09064), `gitea_token`, `gh-hosts.conf` (alias→host→token file registry),
  `multica_db_password`.
- `.env` per stack (600): caddy (`DESEC_TOKEN`), devel (`GITEA_DB_PASSWD`, `DEV_SSH_PASSWORD`, `MULTICA_*`),
  agents (`OPENCODE_PASSWORD`, `PI_WEB_PASSWORD`, `OPENAI_API_KEY`, `PI_WEB_ALLOWED_HOSTS`, `ENCRYPTION_KEY`,
  `FREELM_API_KEY`, `LITELLM_KEY_*`), gateway (`.env` + `keys.env`), ade (`PASEO_PASSWORD`,
  `OPENCHAMBER_UI_PASSWORD`), roundcube.
- Don't copy values off the VPS, don't print them in logs/chat; show only path/length/alias.
- `ENCRYPTION_KEY` (FreeLLMAPI): if lost, the saved provider keys become unreadable.
  `LITELLM_MASTER_KEY`/`LITELLM_SALT_KEY` same care.

## Tokens and rotation

| Token | File | Used by | Expiry |
|---|---|---|---|
| Personal GitHub (fine-grained) | `secrets/github_token` | `gh`, ghcr login, Multica images | **15/03/2027** |
| Nexi GitHub (GHE, OAuth) | `secrets/gh_nexi_token` | `gh-nexi` | to verify in GHE → Applications |
| Gitea API | `secrets/gitea_token` | repo creation/script | no expiry |
| Gitea agents (write:repository) | `agents/git/token` | agent gitconfig | no expiry |
| LiteLLM master key | `gateway/.env` | gateway/key scripts | no expiry |
| Multica CLI/daemon | `~/.multica/config.json` of the homes | daemon in the agents | user token (mul_…) |

- Rotating = regenerating from the provider and **overwriting the file** (600, owner 1000): wrappers read at runtime,
  no rebuild. For the Nexi token the expiry can only be read from the GHE authorized applications page
  (`/admin/tokens` is reserved for site admins → 404).

## Human and agent access

- **Host**: `ssh -i ~/.ssh/ed25519.hostinger.agent vps-agent` → user `agent` (docker group, no sudo).
  root only for host commands via chroot container or a sudo block provided to the user.
- **Dev box**: `ssh -i ~/.ssh/ed25519.hostinger.agent -p 2222 dev@100.89.99.65` → inside the `dev` container,
  not the host. User `dev` uid 1000; home and sshd host keys persistent in bind mounts.
- **Agent containers**: they work in `/workspace` as uid 1000; git via read-only `/run/git/gitconfig`
  (`GIT_CONFIG_GLOBAL`), toolbox via `/run/git/dev` (SSH on the `agents` network, dedicated key,
  `authorized_keys` restricted to `from="172.16.0.0/12,127.0.0.1"`).
- **GitHub**: `gh` → dandymi (`github_token`), `gh-nexi` → CO09064 (`gh_nexi_token`); tokens are passed per
  single invocation, never in the global environment. Details in `lab-agent-development`.
- **Roundcube** (`mail.lab:8083`) for the Keliweb mailboxes (IMAPS 993 / SMTP 587). Human password manager:
  cloud vault (Bitwarden client), outside the VPS.
- **Tuxee** (`tuxee.lab`, systemd :8081): PAM login on the host accounts; HTTPS off so it doesn't steal 443.
- **Multica**: account in PostgreSQL `multica` (table `public.user`, password not plaintext). Signup still
  open (`ALLOW_SIGNUP=true`): close it with `ALLOW_SIGNUP=false` and `docker compose up -d` after creating the account.

## Open items / known risks

- **OpenHands** (`openhands.lab:3021`) reachable from the tailnet **without authentication** and with the Docker socket
  mounted: decide basic auth/proxy or shut it down if unused.
- Expiring tokens (GitHub 15/03/2027; Nexi to verify); possible LiteLLM per-key quotas/budgets not yet set.
- Multica: signup open and no email configured → verification codes appear in the backend logs (don't
  expose logs to strangers; configure SMTP/Resend if needed).
- No automatic backup (see `lab-data-protection`).

## Security checklist

```bash
# public ports: only 443 (tailscale) and 22/2222 not exposed to the public IP
ss -tlnp | grep -E ':(443|4430|8081|2222)\b'
# containers bound to 0.0.0.0 (must be none): check docker inspect Ports
docker ps --format '{{.Names}}'
# certificate on 443: must be Let's Encrypt/TS, not local CA
echo | openssl s_client -connect 100.89.99.65:443 -servername nope.lab.danielemaraschi.it | openssl x509 -noout -issuer
# compose/secret permissions (without printing values)
find /opt/arch/secrets -maxdepth 1 -type f -printf '%m %f\n' | sort
```

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] `find /opt/arch/secrets -maxdepth 1 -type f -printf '%m %f\n'` shows all secrets as 600 and no secret value was printed to logs/chat.
- [AT2] No container binds 0.0.0.0 (docker inspect check) and the only public ports are 443 (tailscale) plus those explicitly required.
- [AT3] Every line of the security checklist (public ports, 0.0.0.0 binds, cert type, compose/secret perms) passes.
