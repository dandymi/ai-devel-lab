# Host systemd service → container (self-contained app home)

For services that bundle their own runtimes inside their home directory
(source checkout + vendored python/node toolchains, e.g. an agent
instance): the container is only an OS base — app, data and runtimes
arrive as a bind mount of the whole home. Never reinstall the app into
the image; a home-bound app migrates as files.

## Recon (read-only, before promising anything)
- Locate the launcher, the unit files (`~/.config/systemd/user/<svc>.service`
  + any `.service.d/*.conf` override) and EVERY env the unit sets — above
  all PATH: in-home scripts tend to call naked `python3`/`node` and resolve
  them through the home's vendored toolchain.
- Inventory the data: whole-home `du`, sqlite DBs (copy only with the
  service stopped), the scheduler's jobs with their secrets injection, and
  grep the home for absolute paths OUTSIDE it — each is an extra bind or
  an image shim.
- Anything the service spawns from OUTSIDE its home (npm globals, nvm
  paths) is a container dependency: pin the exact version found on the
  host; compiled deps (node-pty-style) need a toolchain at build time.
- Cron-style jobs live in the app's own scheduler state, usually with
  runtime-injected secrets ("applied N secrets"): enumerate them with the
  launcher's cron list BEFORE the migration, and check the OTHER profiles
  too — only the default profile's jobs show up in a plain listing.

## Image
- Base image = the runtime family the spawned children need (node for
  web components) + git, curl, tini. The app is NOT installed in it.
- uid match: bind files stay writable only if the container user matches
  the host owner. Base images with a built-in uid-1000 user (node images
  ship `node`) make `groupadd -g 1000 && useradd -u 1000` fail with exit 4 —
  reuse the built-in user and point HOME at the host path instead.
- Same-paths principle: keep the in-container home IDENTICAL to the host
  (`HOME=/home/<user>`, env home vars unchanged) so nothing inside the
  migrated data ever resolves a different path.
- Compiled npm deps: multistage — build stage installs with
  python3/make/g++, final stage COPYies the node_modules and recreates
  the package's bin symlinks from its package.json (symlinkSync loop),
  keeping the toolchain out of the final image.
- Vendored binaries are built for the HOST distro, not the slim base:
  `ldd` each vendored interpreter/binary inside the skeleton container
  and apt-install every `not found` library (vendored node needs
  libatomic1; vendored python is usually self-contained). A companion
  that builds its web assets at startup fails on the first missing
  lib — that surfaces only at container start, never at image build.
- Absolute paths baked into the MIGRATED config (host nvm node, host
  global node_modules): do NOT edit the migrated data — add symlink shims
  in the image at the exact host paths pointing at the container
  equivalents. Config and profiles stay verbatim; every future host-side
  reference keeps working.
- `.dockerignore` every bind-mounted data dir: they grow to many GB and
  must never enter the build context.

## Compose
- command = the unit's ExecStart, launcher path as seen inside the bind.
- environment: replicate the unit's PATH verbatim (vendored toolchain
  first, `/usr/local/bin` last for the image's own runtime) plus any
  supervision flag the unit set; `restart: unless-stopped` replaces
  systemd Restart=always.
- Unit override envs carrying secrets go to an env_file extracted
  server-side from the `.conf` (python regex on `Environment=KEY=VALUE`,
  chmod 600) — the values never pass through the chat. Values with `$`
  need the `$$` escaping rule from SKILL.md.
- Publish nothing on the first cutover pass; expose ports as a separate,
  user-confirmed decision (the host-net proxy reaches loopback publishes).
- Companions that talked to the main service over the HOST's shared
  localhost (a dashboard/bridge hitting the service's localhost API or
  websocket) get `network_mode: service:<main>` plus `depends_on:` — two
  plain containers own two EMPTY loopbacks, and the companion then reports
  the main service as down while it is perfectly healthy. With a shared
  netns the companion cannot declare its own `ports:` — publish the
  companion's port on the netns-OWNING service instead, still loopback-
  only with the host-net proxy as sole client.

## Phased cutover (each phase user-confirmed)
1. Skeleton: container up on `sleep infinity`, empty bind; verify uid
   write-access with a touch/rm probe; host untouched.
2. Backup + copy: stop the host units (detached script if the terminal
   guard blocks the pattern), tar the home + companion dirs, `rsync -a`
   into the bind, VERIFY (file counts equal, second `rsync --dry-run`
   residue-free, md5 of the critical DBs), then RESTART the host units —
   the host keeps serving until the cutover.
3. Cutover: stop the host units for good, delta rsync (everything since
   phase 2) + first sync of companion dirs, `up -d`, check the logs for
   platform adapters connecting.
4. Post-cutover: DISABLE the host units immediately — enabled-but-stopped
   units resurrect a second instance at the next host reboot (diverging
   data, double pollers). Decommission files only after days of stability.
5. Functional proof: force-run one scheduled job (`<launcher> cron run
   <name>`) and watch it succeed with its secrets injected. Idempotent
   upserts keep row counts flat — assert on MAX(date) or the scheduler's
   last-run stamp, not on row counts.

## Secrets: which copy is LIVE?
- A migrated app may read its own home .env at RUNTIME and ignore the
  compose environment entirely — before declaring a leaked secret
  rotated, probe which source is authoritative: hit an authed endpoint
  with (no key / compose-env value / home-file value) and read the
  401-vs-200 matrix; the value that answers 200 is the live one — rotate
  THAT file. A runtime-read .env makes the rotation effective with no
  restart; a compose env_file copy that turns out to be ignored gets
  DELETED, not kept "aligned" — two copies of one secret drift.
- `docker exec` without `-i` silently drops heredoc stdin and the piped
  probe runs EMPTY (success-shaped, zero output) — always `docker exec
  -i <c> <python> - <<EOF` for stdin-driven probes.

## Modernization pass (deprecated companion UI → gateway-served webapp)
- When the app deprecates the companion UI in favor of a webapp served
  by the MAIN process (e.g. `hermes webapp` replacing `hermes
  dashboard`), take the built-in path instead of re-containerizing the
  legacy companion: the companion container AND its shared-netns/pidns
  machinery get DELETED, and the compose shrinks to a single service
  whose port publish moves to the webapp's.
- Prefer the app's own migration helper with a dry-run first (report-only
  mode is typical); on a containerized setup it merely reports, and the
  real switch is compose-level.
- Enable via the CLI (`webapp --host 0.0.0.0 --port N --no-open`): it
  persists `webapp.*` keys in the app config and builds the renderer
  INTO THE BIND (survives recreates). A bind beyond loopback demands a
  sign-in provider — the legacy companion's password store usually
  already covers it; verify the login page instead of assuming.
- Enabling config the process reads AT START triggers its
  SELF-RESTART: a docker-exec session inside dies (exit 137) and the
  container bounces on its restart policy — expected, not a failure.
  Wait out the bounce, then verify.
- Expect a startup window after any recreate: the first proxyed request
  may 503/502 for tens of seconds while adapters spin up — re-verify
  after a wait before diagnosing an upstream failure.
