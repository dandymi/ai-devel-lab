# Uso da postazione client (Linux, macOS, Windows)

Il progetto puo' essere usato in due modi:

- **Sul VPS** (modalita' `local`): il repository sta in `/opt/arch/devel/workspace/myrepos/ai-devel-lab`
  e gli script girano direttamente sulla macchina.
- **Da una postazione** (modalita' `remote`): si clona il repository in locale e il comando
  `ai-devel-lab` (file `bin/ai-devel-lab`) esegue gli script sul VPS via SSH. I parametri
  di connessione stanno in `.env`: `SERVER_NAME`, `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_KEY`,
  `SERVER_IP`; la radice del lab e' `LAB_ROOT` (default `/opt/arch`) con `WORKSPACE_PATH` e `PROJECT_PATH`.

La modalita' viene rilevata automaticamente: se il progetto e' sotto `LAB_ROOT` parte in `local`,
altrimenti in `remote`. Si puo' forzare con `LAB_MODE=local|remote` nel `.env`.

## Requisiti comuni

- Accesso al server: se `NETWORK_MODE=tailscale` (consigliato) serve il client connesso alla tailnet dove vive il VPS; se `NETWORK_MODE=direct` basta la raggiungibilità SSH di `SERVER_IP` (IP/hostname pubblico), senza Tailscale.
- Chiave SSH per l'utente `agent` del server (es. `~/.ssh/ed25519.hostinger.agent`).
- `git`, `ssh` e `bash`.

Test rapido della connessione:

```bash
ssh -i ~/.ssh/ed25519.hostinger.agent agent@100.89.99.65 'hostname && docker ps --format "{{.Names}}" | head'
```

## Linux

```bash
git clone <url-repo> ai-devel-lab
cd ai-devel-lab
cp config/config.example.env .env
chmod 600 .env
# imposta SSH_KEY, SSH_USER, SSH_HOST, PROJECT_PATH nel .env
make install            # opzionale: ai-devel-lab in ~/.local/bin
./bin/ai-devel-lab      # oppure ai-devel-lab
```

## macOS

Stessi passi di Linux. Bash di sistema (3.2) e' supportato dallo script.
Se la chiave SSH e' in un formato non gradito da ssh, verifica con `ssh -v`.

## Windows

Sono supportate due strade:

### 1) Git Bash (consigliata, nessuna VM)

1. Installa [Git for Windows](https://git-scm.com/download/win) (include Git Bash e `ssh`).
2. Apri **Git Bash** e clona il repository:

   ```bash
   git clone <url-repo> ai-devel-lab
   cd ai-devel-lab
   cp config/config.example.env .env
   chmod 600 .env
   ./bin/ai-devel-lab
   ```

   Da PowerShell/cmd puoi anche usare il wrapper:

   ```powershell
   .\bin\ai-devel-lab.ps1        # trova Git Bash o WSL e avvia il CLI
   .\bin\ai-devel-lab.cmd        # doppio clic / cmd
   ```

### 2) WSL (Windows Subsystem for Linux)

```bash
wsl --install -d Ubuntu
# dentro WSL:
git clone <url-repo> ai-devel-lab && cd ai-devel-lab
cp config/config.example.env .env
./bin/ai-devel-lab
```

Il wrapper `ai-devel-lab.ps1` usa WSL automaticamente se Git Bash non e' presente.

### Chiave SSH su Windows

- In Git Bash: `~/.ssh/ed25519.hostinger.agent` e' `C:\Users\<nome>\.ssh\ed25519.hostinger.agent`.
- Imposta `SSH_KEY="C:/Users/<nome>/.ssh/ed25519.hostinger.agent"` nel `.env` (forward slash)
  oppure usa `~/.ssh/ed25519.hostinger.agent`.
- In PowerShell (OpenSSH nativo): `ssh -i $env:USERPROFILE\.ssh\ed25519.hostinger.agent agent@<SERVER_IP>` (`SERVER_IP` del proprio `.env`).

## Uso non interattivo

```bash
ai-devel-lab status
ai-devel-lab run 05 --full
ai-devel-lab json
ai-devel-lab doctor
```

## State e configurazione

- `config/lab-state.json`: stato corrente (client, modalita', server, raggiungibilita', container, passi),
  aggiornato dal CLI a ogni apertura del menu e dopo ogni azione.
- `.env`: parametri (vedi `config/config.example.env`). Non va committato.
