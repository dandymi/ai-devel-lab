---
name: lab-host-maintenance
description: "Host maintenance for the AI DM lab: swap/zswap, disk and prune, host systemd, root access via Docker, checks."
---

# Lab host maintenance

## Host and resources

- Hostinger VPS `srv1619230` "vps-ubuntu": Ubuntu 24.04.5 LTS, kernel 6.8, x86_64, KVM; 2 vCPU, 7.8 GiB RAM,
  96 GB SSD (steady state ~79 GB used / 18 GB free, 82%). Keep ≥20% free.
- User `agent` uid 1000, group `docker`, **no sudo**; container `dev` uid 1000; home/bind mount uid 1000.
- Uptime/load: `uptime`, `free -h`, `df -h /`, `nproc`.

## Swap and memory

- `/swapfile` 2 GB (`pri=10`, `/etc/fstab`) + **zswap** active, **zstd** compressor, 25% pool;
  `vm.swappiness=10` (`/etc/sysctl.d/99-swap.conf`); `zswap-tune.service` reapplies the parameters at boot.
- On this kernel **zram does not exist** (`CONFIG_ZRAM` absent, no `/sys/class/zram-control`): don't install
  zram-tools; use swapfile+zswap.
- Why: without swap a spike (image builds, `hermes update`, multiple agents) can trigger the OOM killer on
  hermes/litellm/db. Swap is insurance for spikes, not a substitute for RAM; if it swaps often, the answer
  is upgrading RAM to 16 GB.
- Verify: `swapon --show`, `cat /sys/module/zswap/parameters/{enabled,compressor}`, `systemctl status zswap-tune`.
- Don't test swap with `docker run -m 600m` + allocation larger than the limit: the cgroup thrashes and the command
  hangs. Check `dmesg -T | grep -i oom` read-only.

## Disk and cleanup

- Images ~28 GB (22), containers ~1.4 GB (21); build cache can be zeroed.
- Order: measure read-only → remove regenerable cache (`docker buildx prune -af`, `docker image prune -f`,
  possibly package/apt cache) → for data/services ask authorization item by item (don't delete whole stacks
  for "cleanup").
- `docker compose down` without `-v` preserves named volumes; files written by internal uids require a
  temporary container with that path mounted; a stack directory is a docker mount point.
- After a build or large images: `df -h /`, `docker system df`. Report the space recovered.
- Automatic monthly cleanup: agent crontab `0 5 1 * * /bin/bash /opt/arch/maintenance/cleanup-monthly.sh`
  (first of the month 05:00, log `/opt/arch/maintenance/cleanup.log`; copy in the repo `templates/maintenance/`).
  Clears agent caches (hermes pnpm/uv, opencode mise, pi npm), /root/.cache via helper container
  (`postgres:18`), apt cache/lists, archived journals, dangling Docker images + build cache >7d,
  and keeps only the 2 most recent versions of `.vscode-server/cli/servers`. It does NOT remove images in use
  (e.g. `node:20-bookworm` of act-runner) nor projects/backups/stacks. Run manually on 20/12/2026:
  disk from 93G/97% to 76G/79%; the manual cleanup had also included old backups, browser cache
  and unused images, not repeated by cron.

## Host services (systemd)

- `sshd :22` for administration; `tailscaled :443` for the front door; `xrdp :3389` (ufw scoped);
  **Tuxee** on `:8081` with PAM login and **HTTPS off** (`tuxee ports --https-port 0 --config /etc/tuxee/config.json`).
  Port 80 free (reserved public site).
- If Tuxee is updated/reinstalled, check that it hasn't re-enabled :443:
  `echo | openssl s_client -connect 100.89.99.65:443 -servername nope.lab.danielemaraschi.it | openssl x509 -noout -issuer`
  must show Let's Encrypt (or TS), not a local CA.
- UFW: `default deny incoming`; allow only `in on tailscale0` for 80/3389/8000/8081/9443. Docker publishes
  **bypass ufw**: ports must be bound to loopback/tailnet in the compose. `ufw status` run from a
  helper container requires `--network=host`, otherwise it reads the container netns and says "inactive".
- `lightdm.service` disabled and masked (20/12/2026, alias `/etc/systemd/system/display-manager.service`
  removed): headless host, the display manager failed at every boot; `xrdp` stays `active` (doesn't depend on
  lightdm). `systemctl --failed` = 0.
- NTP synchronized (TLS and tokens depend on the clock).

## Root without sudo (host)

User `agent` has no sudo but the docker group is root-equivalent. For systemd/sysctl/fstab/modules:
```bash
docker run --rm --privileged --pid=host --network=host -v /:/host --entrypoint /bin/sh debian:12 \
  -c 'chroot /host bash /tmp/script.sh'
```
The host `/tmp` is visible as `/tmp` in the chroot; copy the script first with `scp`. For root-owned files:
`docker run --rm -v /path:/w alpine sh -c '...'`; always back up and keep a revert line. Commands that
require approval (delete root path, restart container) go in separate calls.

## Periodic checks

- `docker ps --format '{{.Names}} {{.Status}}'` → 29 containers up, 0 unhealthy, 9 stacks; `docker system df`;
  `df -h /`; `free -h`; `systemctl --failed` (must be empty).
- After a reboot: `uname -r` = expected kernel, `/var/run/reboot-required` absent, 29 containers and stacks up,
  HTTPS endpoints 200, Hermes gateway running/Telegram connected/PONG, crons present, last backup intact.
- Monitoring (`/opt/arch/monitoring`): cAdvisor has `mem_limit: 384m` and `--docker_only=true
  --housekeeping_interval=15s --disable_metrics=disk,diskIO`; with 160m and the defaults (scan of all cgroups,
  housekeeping 1s) it was OOM-killed in a loop (continuous restarts, `dmesg` "Memory cgroup out of memory").
  Loki `/ready` may return 503 for a few seconds after a recreate: wait, it's not a failure.
- `tailscale status`, `swapon --show`, `systemctl status zswap-tune`.
- `docker exec caddy caddy list-certificates` (wildcard/apex expiries).
- `docker compose pull && docker compose up -d` per stack when updating images (verify afterwards for warm-up/logs);
  Hermes: `hermes update --check` then `--plan`/`--yes`, standalone/background, then recreate container.
- Expiring tokens: table in `/opt/arch/VPS-INVENTORY.md` (rotation = overwrite the file, no rebuild).

## What not to do

- Don't use interactive `sudo` or ask for a password; use Docker or hand the user a single sudo block with backup/revert.
- Don't modify `tuxee.service`/host units without need; don't re-enable Tuxee HTTPS.
- Don't move/rename stack directories without updating compose, networks, `ARCHITECTURE.md`, `VPS-INVENTORY.md`, lab page.

## Acceptance tests
A task run under this skill **terminates** (is complete) only when **every** acceptance test
below passes. If any test fails, fix the root cause and re-run; do not report success,
mark the work done, or move to the next step until all tests are green.

- [AT1] Host resources are within limits: `df -h /` below threshold, free RAM adequate, and swap/zswap status matches the configured state.
- [AT2] Intended systemd services are active and ones meant off (e.g. Tuxee HTTPS) remain off; no host unit was modified unnecessarily.
- [AT3] Any disk-cleanup freed the expected space and no bind-mounted data was removed.
