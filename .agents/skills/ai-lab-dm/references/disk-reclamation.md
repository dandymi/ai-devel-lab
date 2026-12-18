# Reclaiming disk on a disk-tight docker host

Goal: free space without breaking a running stack. The order is the procedure — measure read-only, clear the regenerable class immediately, then ask per item for anything that holds data or a live session.

## 1. Measure, read-only

    df -h /
    du -sh /opt/arch/*                      # per stack
    du -sh /opt/arch/<stack>/*              # inside the stack: bind dirs are the data
    du -sh /home/*; du -sh /home/<u>/.[a-z]*
    docker system df                        # Images / Containers / Build Cache + reclaimable
    docker images --format '{{.Repository}}:{{.Tag}}\t{{.Size}}' | sort -k2 -hr
    find / -xdev -type f -size +400M -not -path '/proc/*' -not -path '/sys/*'
    journalctl --disk-usage; du -sh /var/cache/apt/archives /var/log

Read the numbers before proposing anything. On a 96 GB host the usual split: one 10-12 GB vendor image per trial stack, 5 GB+ of `~/.npm/_cacache`, a few GB of language caches (`go-build`, `uv`, `pip`, `pnpm`, `node-gyp`, `electron`, `ms-playwright`, `camoufox`), 0.5-4 GB of IDE server (`~/.vscode-server`), and the stack's own bind data (real state — never a candidate).

## 2. Classify with the right evidence

- mtime separates cache from working state: a cache dir untouched for weeks is dead weight, one touched minutes ago is in use. Check each candidate with `stat -c '%n %y' <dir>`.
- `ps -u <user>` on the host also lists CONTAINER processes, displayed with their container-INTERNAL paths (`/home/dev/.vscode-server/...`, `/home/agent/.hermes/...`). Same uid, same pid list, different namespace: a path there proves it exists inside a container, not that the host copy is live. Do not judge a host dir stale from this list alone, and do not assume a container's data lives under the host user's home.
- `docker ps -a` entry with a random two-word name and a command somebody typed by hand is a leftover from a debugging session, not a service. Confirm ownership: `docker inspect <c> --format '{{.Config.Labels "com.docker.compose.project"}}'` — empty means no stack owns it.
- `docker system df` showing `reclaimable 0B` right after a prune is normal: the remaining entries are shared with live images.

## 3. Clear the regenerable class immediately

Safe without asking, because everything re-creates itself on next use:

- package-manager caches under the operator's home: `~/.npm/_cacache`, the language caches in `~/.cache/`, the pnpm store in `~/.local/share/pnpm`;
- the apt package archive directory — owned by root, so empty it from a throwaway container that mounts `/var/cache/apt/archives` as a volume (the process inside acts as the image's default user);
- `docker builder prune -f` (keeps cache entries shared with live images).

Service-side caches follow the same rule: an agent runtime's `cache/pnpm` and `cache/uv` are installer caches, while its `installs/`, `tools/` and `state.db` are the runtime — clear the first, never the second. Verify one functional probe afterwards (e.g. an ACP `initialize` against the agent whose cache was cleared).

## 4. Ask per item for the rest

Present size + what stops working, then wait for a per-item yes. Needing an explicit decision: an unused whole stack (its vendor image is usually the biggest single win), an IDE server dir that still has a live session, a sandbox daemon's state dir, `pipx` venvs (the binaries in `~/.local/bin` are symlinks into them), rotated logs (needs the root block, small win). Never fold "remove the unused stack" into "clean up caches".

## 5. Tear down a whole stack

1. `docker compose down` in the stack dir — this also deletes the project network.
2. Confirm no remaining container uses its images before removing them: `docker ps -a --filter ancestor=<image> --format '{{.Names}}'` must print nothing.
3. Remove the data dir from a throwaway container with that directory mounted, because the files carry in-container uids and the docker-group user gets `Permission denied` on them. Mount as `/t`, empty `/t`'s contents, then drop the now-empty dir from the host: `rm -rf` on the mount point itself fails with `Resource busy`.
4. Remove the stack's front-proxy routes in the same pass, with a timestamped Caddyfile backup, `caddy validate` + `reload`, and a two-direction proof: the removed names must fall through to the catch-all 404, the surviving names must keep their codes. A route left pointing at a dead upstream answers 502 for a hostname nobody remembers owning.
5. Sweep the strays, the scratch files uploaded during the work, and obsolete Dockerfiles the compose never referenced.

## 6. Remove a host application that has no purpose there

- Deleting the binary by hand leaves the package registered and its payload behind (helpers in `/usr/libexec`, apparmor profiles, a bundled rootfs). Find the owner with `dpkg -S $(command -v <binary>)`, prove nothing needs it with `apt-cache rdepends --installed <pkg>`, then purge from a chroot container: `docker run --rm -v /:/host alpine chroot /host /bin/sh -c 'DEBIAN_FRONTEND=noninteractive apt-get purge -y <pkg>; apt-get clean'`.
- A postrm hook that tries to reach the session bus prints `An AppArmor policy prevents this sender ... org.freedesktop.DBus` — cosmetic, the removal already happened. Verify with `dpkg -l <pkg>` (no version line), `command -v <binary>` (absent) and the payload paths gone.
- Per-user state and config dirs (`~/.local/state/<tool>`, `~/.config/<vendor>`) go separately, and a daemon that was only signalled can recreate a small skeleton dir as it exits: re-check after the delete instead of trusting the first `rm`.

## Rotated logs and journals (small but free)

- `/var/log/journal` is usually the bulk. The `*@*.journal` files are archived rotations and safe to delete (`find <journal> -name '*@*.journal' -mtime +2 -delete` from a root container); never touch the active `system.journal` / `user-*.journal`.
- `du` under-reports sparse journal files: 76 files of 8 MB apparent measured 294 MB on disk while their summed sizes claimed 632 MB — trust `du`, not the apparent size, and never quote the find sum as the gain.
- Also clear `*.gz`, `*.1`..`*.4`, `dmesg.0` and `sysstat` files older than a week. `du` showing `Permission denied` for root-only dirs (`/var/log/private`, `unattended-upgrades`) is expected for the docker-group user and does not invalidate the total.

## 7. Prove the result

`df -h /`, `docker ps` with exactly the expected containers and no stopped/created leftovers, `docker system df` for the new image total, the proxy matrix for every surviving name, one functional probe per subsystem whose cache was cleared. Report before/after free space as absolute numbers and list what remains optional and why (in use, or a decision for the user).
