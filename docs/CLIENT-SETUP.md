# Usage from a client workstation (Linux, macOS, Windows)

The project can be used in two ways:

- **On the VPS** (`local` mode): the repository lives in `/opt/arch/devel/workspace/myrepos/devera`
  and the scripts run directly on the machine.
- **From a workstation** (`remote` mode): clone the repository locally and the command
  `devera` (file `bin/devera`) runs the scripts on the VPS via SSH. The connection
  parameters are in `.env`: `SERVER_NAME`, `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_KEY`,
  `SERVER_IP`; the lab root is `LAB_ROOT` (default `/opt/arch`) with `WORKSPACE_PATH` and `PROJECT_PATH`.

The mode is detected automatically: if the project is under `LAB_ROOT` it starts in `local`,
otherwise in `remote`. It can be forced with `LAB_MODE=local|remote` in `.env`.

## Common requirements

- Server access: with `NETWORK_MODE=tailscale` (recommended) you need the client connected to the tailnet where the VPS lives; with `NETWORK_MODE=direct` SSH reachability of `SERVER_IP` (public IP/hostname) is enough, without Tailscale.
- SSH key for the server's `agent` user (e.g. `~/.ssh/ed25519.hostinger.agent`).
- `git`, `ssh` and `bash`.

Quick connection test:

```bash
ssh -i ~/.ssh/ed25519.hostinger.agent agent@100.89.99.65 'hostname && docker ps --format "{{.Names}}" | head'
```

## Linux

```bash
git clone <url-repo> devera
cd devera
cp config/config.example.env .env
chmod 600 .env
# set SSH_KEY, SSH_USER, SSH_HOST, PROJECT_PATH in .env
make install            # optional: devera in ~/.local/bin
./bin/devera      # or devera
```

## macOS

Same steps as Linux. The system bash (3.2) is supported by the script.
If the SSH key is in a format ssh does not like, check with `ssh -v`.

## Windows

Two paths are supported:

### 1) Git Bash (recommended, no VM)

1. Install [Git for Windows](https://git-scm.com/download/win) (includes Git Bash and `ssh`).
2. Open **Git Bash** and clone the repository:

   ```bash
   git clone <url-repo> devera
   cd devera
   cp config/config.example.env .env
   chmod 600 .env
   ./bin/devera
   ```

   From PowerShell/cmd you can also use the wrapper:

   ```powershell
   .\bin\devera.ps1        # finds Git Bash or WSL and starts the CLI
   .\bin\devera.cmd        # double click / cmd
   ```

### 2) WSL (Windows Subsystem for Linux)

```bash
wsl --install -d Ubuntu
# inside WSL:
git clone <url-repo> devera && cd devera
cp config/config.example.env .env
./bin/devera
```

The `devera.ps1` wrapper uses WSL automatically if Git Bash is not present.

### SSH key on Windows

- In Git Bash: `~/.ssh/ed25519.hostinger.agent` is `C:\Users\<name>\.ssh\ed25519.hostinger.agent`.
- Set `SSH_KEY="C:/Users/<name>/.ssh/ed25519.hostinger.agent"` in `.env` (forward slash)
  or use `~/.ssh/ed25519.hostinger.agent`.
- In PowerShell (native OpenSSH): `ssh -i $env:USERPROFILE\.ssh\ed25519.hostinger.agent agent@<SERVER_IP>` (`SERVER_IP` from your `.env`).

## Non-interactive usage

```bash
devera status
devera run 05 --full
devera json
devera doctor
```

## State and configuration

- `config/lab-state.json`: current state (client, mode, server, reachability, containers, steps),
  updated by the CLI at every menu opening and after every action.
- `.env`: parameters (see `config/config.example.env`). Must not be committed.
