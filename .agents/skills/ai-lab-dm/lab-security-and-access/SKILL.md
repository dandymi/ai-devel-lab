---
name: lab-security-and-access
description: "Sicurezza e gestione accessi del lab: segreti, token, cassaforte cloud, identità SSH/gh, permessi, esposizione."
---

# Sicurezza e gestione accessi

## Principi

- Superficie esterna: solo **tailnet**. Nessuna porta verso internet; l'unico listener esterno è `tailscaled :443`.
- Porte container solo `127.0.0.1` o IP tailnet `100.89.99.65`; mai `0.0.0.0`. UFW non filtra i publish Docker:
  il bind esplicito è la difesa. UFW gestisce solo i servizi host (`in on tailscale0` per 80/3389/8000/8081/9443).
- Segreti: mai in chat, log, repo, compose in chiaro o documenti/skill. File 600 in `/opt/arch/secrets` e `.env`
  per stack (600); docker secrets montati in `/run/secrets` dove supportato. Caveau umano: cassaforte cloud (client Bitwarden).
- Utente host `agent` uid 1000 gruppo docker **senza sudo**; container uid 1000; il gruppo docker è root-equivalente
  sul motore (comandi host tramite container chroot, vedi `lab-host-maintenance`).
- Comandi che richiedono approvazione (delete root path, restart container, pipe remote a shell) in chiamate separate.

## Segreti e file chiave

- `/opt/arch/secrets/` (600): `dbpgsql_password`, `mysql_root_password` (docker secrets), `github_token` (dandymi),
  `gh_nexi_token` (CO09064), `gitea_token`, `gh-hosts.conf` (registro alias→host→file token),
  `multica_db_password`.
- `.env` per stack (600): caddy (`DESEC_TOKEN`), devel (`GITEA_DB_PASSWD`, `DEV_SSH_PASSWORD`, `MULTICA_*`),
  agents (`OPENCODE_PASSWORD`, `PI_WEB_PASSWORD`, `OPENAI_API_KEY`, `PI_WEB_ALLOWED_HOSTS`, `ENCRYPTION_KEY`,
  `FREELM_API_KEY`, `LITELLM_KEY_*`), gateway (`.env` + `keys.env`), ade (`PASEO_PASSWORD`,
  `OPENCHAMBER_UI_PASSWORD`), roundcube.
- Non copiare valori fuori dal VPS, non stamparli nei log/chat; mostrare solo path/lunghezza/alias.
- `ENCRYPTION_KEY` (FreeLLMAPI): se persa, le chiavi provider salvate diventano illeggibili.
  `LITELLM_MASTER_KEY`/`LITELLM_SALT_KEY` stessa attenzione.

## Token e rotazione

| Token | File | Usato da | Scadenza |
|---|---|---|---|
| GitHub personale (fine-grained) | `secrets/github_token` | `gh`, login ghcr, Multica images | **15/03/2027** |
| GitHub Nexi (GHE, OAuth) | `secrets/gh_nexi_token` | `gh-nexi` | da verificare in GHE → Applications |
| Gitea API | `secrets/gitea_token` | creazione repo/script | senza scadenza |
| Gitea agenti (write:repository) | `agents/git/token` | gitconfig agenti | senza scadenza |
| LiteLLM master key | `gateway/.env` | gateway/script chiavi | senza scadenza |
| Multica CLI/daemon | `~/.multica/config.json` degli home | daemon nei agenti | token utente (mul_…) |

- Ruotare = rigenerare dal provider e **sovrascrivere il file** (600, owner 1000): i wrapper leggono a runtime,
  nessun rebuild. Per il token Nexi la scadenza si legge solo dalla pagina delle applicazioni autorizzate GHE
  (`/admin/tokens` è riservato ai site admin → 404).

## Accessi umani e agenti

- **Host**: `ssh -i ~/.ssh/ed25519.hostinger.agent vps-agent` → utente `agent` (gruppo docker, no sudo).
  root solo per comandi host via container chroot o blocco sudo fornito all'utente.
- **Dev box**: `ssh -i ~/.ssh/ed25519.hostinger.agent -p 2222 dev@100.89.99.65` → dentro il container `dev`,
  non l'host. Utente `dev` uid 1000; home e host key sshd persistenti nei bind mount.
- **Container agenti**: lavorano in `/workspace` come uid 1000; git via `/run/git/gitconfig` ro
  (`GIT_CONFIG_GLOBAL`), toolbox via `/run/git/dev` (SSH sulla rete `agents`, chiave dedicata,
  `authorized_keys` ristretta `from="172.16.0.0/12,127.0.0.1"`).
- **GitHub**: `gh` → dandymi (`github_token`), `gh-nexi` → CO09064 (`gh_nexi_token`); i token sono passati per
  singola invocazione, mai in ambiente globale. Dettagli in `lab-agent-development`.
- **Roundcube** (`mail.lab:8083`) per le caselle Keliweb (IMAPS 993 / SMTP 587). Password manager umano:
  cassaforte cloud (client Bitwarden), fuori dal VPS.
- **Tuxee** (`tuxee.lab`, systemd :8081): login PAM sugli account host; HTTPS spento per non rubare la 443.
- **Multica**: account in PostgreSQL `multica` (tabella `public.user`, password non in chiaro). Signup ancora
  aperto (`ALLOW_SIGNUP=true`): chiudere con `ALLOW_SIGNUP=false` e `docker compose up -d` dopo la creazione account.

## Punti aperti / rischi noti

- **OpenHands** (`openhands.lab:3021`) raggiungibile dal tailnet **senza autenticazione** e con il socket Docker
  montato: decidere basic auth/proxy o spegnerlo se non usato.
- Token in scadenza (GitHub 15/03/2027; Nexi da verificare); possibili quote/budget per chiave LiteLLM non ancora impostati.
- Multica: signup aperto e nessuna email configurata → i codici di verifica compaiono nei log del backend (non
  esporre i log a estranei; configurare SMTP/Resend se serve).
- Nessun backup automatico (vedi `lab-data-protection`).

## Checklist di sicurezza

```bash
# porte pubbliche: solo 443 (tailscale) e 22/2222 non esposti all'IP pubblico
ss -tlnp | grep -E ':(443|4430|8081|2222)\b'
# container con bind su 0.0.0.0 (non deve esserci): controllare docker inspect Ports
docker ps --format '{{.Names}}'
# certificato sulla 443: deve essere Let's Encrypt/TS, non CA locale
echo | openssl s_client -connect 100.89.99.65:443 -servername nope.lab.danielemaraschi.it | openssl x509 -noout -issuer
# compose/permessi segreti (senza stampare i valori)
find /opt/arch/secrets -maxdepth 1 -type f -printf '%m %f\n' | sort
```
