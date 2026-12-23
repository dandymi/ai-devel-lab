---
name: lab-service-management
description: "Routine management of the AI DM lab stacks: compose, service changes, Caddy, safe recreates, verification and cleanup."
---

# Routine service management

## Access and context

- Host: `ssh -i ~/.ssh/ed25519.hostinger.agent vps-agent` → user `agent`, docker group, no sudo;
  everything under `/opt/arch`.
- Dev box: `ssh -i ~/.ssh/ed25519.hostinger.agent -p 2222 dev@100.89.99.65` → container `dev` (not the host):
  `/opt/arch` is visible and the Docker socket is mounted, but `127.0.0.1` is the container's loopback.
  To test host ports: container names on the Docker network (`docker exec dev curl http://multica-backend:8080/health`)
  or `curl` from the desktop.
- `docker compose` plugin for `dev`: if missing, download the binary to `~/.docker/cli-plugins/docker-compose`
  (GitHub releases, `chmod +x`); `docker-compose` v1 doesn't exist.

## Modifying a service or adding one

1. **Before writing**: `ls -la` in the directory (any abandoned composes); check with
   `docker inspect <c> --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}'` which
   stack a container belongs to; don't redeclare a service from another stack.
2. Follow the policies: stacks in `/opt/arch/<group>/`, bind mounts (never named volumes except `portainer_data`),
   one network per group, ports only on `127.0.0.1`/tailnet IP, secrets in `.env` 600/secrets.
3. For a new service add: compose block, optional `.env`, bind data, network, loopback port, Caddy route
   in `infra/Caddyfile`, entry on the lab page and docs (`lab-documentation`), tests.
4. Edit files with Python scripts/patches or write locally and copy with `scp`; **never** a heredoc inside
   `ssh "cat > file << EOF"` with complex quoting. After every change:
   `cd /opt/arch/<stack> && docker compose config -q`.
5. Apply: `docker compose up -d` for the stack. If you add services to a stack with incumbents whose secrets
   exist only in the container, use `--no-recreate` and check `docker inspect -f '{{.State.StartedAt}}' <c>` is unchanged.
   `docker compose restart` does **not** re-read `.env`: for config changes you need `up -d`.
6. A recreate requires warm-up (5xx for 20–30 s): 503 = app up but not ready, 502 = proxy with no backend;
   wait and check the logs before intervening. Verify with `docker logs <c> --tail 100`.
7. Afterwards: test from the desktop (not only the host) and update docs/lab page/skills.

### Compose rules and traps

- `docker compose config -q` always after manual editing (it flags the index/error).
- In `.env`/compose, `$` must be doubled (`$$`, e.g. argon2 hashes); a `$` not doubled gets eaten.
- `environment:` is either a mapping (`KEY: value`) or a list (`- KEY=value`), don't mix them; a volume declared in `volumes:`
  without a trailing `:` breaks the parse.
- `${VAR}` values require `KEY=VALUE` in `.env`; a line without `=` is silently ignored.
- **Never** `docker rm -f` filtered by image/ancestor: it kills prod services too. Exact name or ID read beforehand.
- Never pipe `docker compose up -d` into `grep -m N` (SIGPIPE mid-create): use `tail -n`.
- Container→lab service: use the service name and internal port (`http://gitea:3000`, `http://multica-backend:8080`);
  the tailnet HTTPS :443 name is not reachable from bridges and published `127.0.0.1` ports don't exist in other containers.

## Caddy (front door)

```bash
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```
- Zero downtime with reload; **do not** recreate the container for a route change.
- **Inode**: the Caddyfile is a single-file bind mount; `sed -i`/rename changes the inode and the container keeps
  reading the old file (even `reload` validates the old one). Edit in place (python `open('w')`) or
  `docker restart caddy`; check `md5sum` inside and outside the container.
- Routes/back-ends in `lab-network-frontdoor`; for WebSocket use `reverse_proxy 127.0.0.1:<port> { flush_interval -1 }`.

## Root without sudo / permissions

User `agent` has no sudo but the docker group is root-equivalent. Host commands (systemd, sysctl, fstab,
modules) from a privileged container with chroot:
```bash
docker run --rm --privileged --pid=host --network=host -v /:/host --entrypoint /bin/sh debian:12 \
  -c 'chroot /host bash /tmp/script.sh'
```
The host's `/tmp` is also visible inside `chroot /host`; copy the script first with `scp`.
Root-owned files: `docker run --rm -v /path:/w alpine sh -c '...'` (backup first). Never rewrite a live config
from a copy with masked secrets; to annotate, use scripts that only insert comments.

## Final verification

```bash
for d in infra common devel agents gateway ade; do (cd /opt/arch/$d && docker compose config -q && echo "$d ok"); done
docker ps --format '{{.Names}} {{.Status}}' | sort        # 21 containers expected
for u in lab git portainer mail tuxee hermes opencode pi paseo chamber freellm litellm multica; do
  printf '%-11s ' "$u"; curl -sk -o /dev/null -w '%{http_code}\n' --max-time 10 "https://$u.lab.danielemaraschi.it/"
done
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
docker exec agent-opencode sh -c 'multica runtime list'
```
Expect 200/302/307 (multica-api root 404, `/health` 200), apex 200, 6/6 composes valid, lab page 200.

## Cleanup and session closeout

- After a build: `docker buildx prune -af` (more effective than `builder prune -f`), `docker image prune -f`.
- Keep ≥20% disk free; before deleting data, measure and ask authorization for each item.
- At end of session: update lab page + ARCHITECTURE.md + VPS-INVENTORY.md (`lab-documentation`), commented
  headers in touched files, remove temporary scripts/`.bak`/scratch (not the snapshots managed by services),
  report what changed and the space freed.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] After a service change, `docker compose config -q` passes and the affected service(s) recreated cleanly; all containers in the stack are running.
- [AT2] The changed behavior is live (health/curl check) and unaffected services still pass their checks.
- [AT3] Cleanup done: temp scripts/.bak/scratch removed (managed snapshots kept) and lab docs updated if the change is architectural.
