---
name: lab-tool-updates
description: "Aggiornare i tool e le immagini del lab AI DM alle ultime release: inventario, check, backup, rebuild, verifica, rollback."
---

# Aggiornamento dei tool del lab

Procedura per portare i tool del lab alle ultime release **senza perdere dati** e con verifica reale.
Vale per i container dello stack `/opt/arch` e per i runtime montati dalla home (Hermes, Multica CLI).

## Principi

- **Mai aggiornare un tool a caldo dentro un container**: quello che installi nel layer writable sparisce al
  primo recreate. Si aggiorna il Dockerfile/pin o si usa l'updater dedicato sul bind mount (Hermes), poi rebuild/recreate.
- **Non fidarsi del tag `latest`**: verificare la versione effettiva (in container o con label/API) e il digest
  remoto (`docker buildx imagetools inspect`). Un digest nuovo a parità di tag può essere un rebuild security.
- **Solo patch/minor in autonomia** (e solo con backup); per major/breaking o modifiche ai match di porta/schema
  fermarsi e proporre all'utente con pro/contro, come da preferenze del lab.
- **Non eseguire `prune` né cancellare immagini/volumi prima della verifica** del nuovo stato; conservare i
  riferimenti per il rollback.
- **Segreti fuori dal build context**: `.env`, `/opt/arch/secrets`, certificati e vault non devono mai finire in
  un tar o in un `docker build` context.

## Inventario dei canali di aggiornamento

Stato al 17/12/2026 (verificare sempre prima di agire; i dettagli puntuali stanno in `INVENTARIO-VPS.md`).

| Famiglia | Tool/servizi | Come si aggiorna | Dove guardare la versione |
|---|---|---|---|
| Git in bind mount | Hermes Agent + web-ui | `hermes update` per il codice; pin `hermes-web-ui` in `agents/Dockerfile` e rebuild | `hermes --version`, `hermes update --check`, `npm view hermes-web-ui version` |
| Build locali npm/base | `opencode` (`sprisa/opencode`), `pi` (npm), `codex` (npm), `paseo` (base GHCR + npm), `dev`, `caddy-desec` | `docker compose build --pull --no-cache <svc>` + `up -d <svc>` | versioni in container; digest base con `buildx imagetools` |
| Immagini upstream | gitea, portainer, litellm, freellmapi, roundcube, openchamber, multica backend/web, obsidian-rest (lab-knowledge), pgvector, postgres, mysql | `docker compose pull <svc>` + `up -d <svc>` (DB solo dopo dump) | digest remoto vs `RepoDigests` locale; `/health`; label/versione |
| CLI persistenti in home | Multica CLI/daemon | sostituire il binario nel path persistente (o copiare dalla release) e riavviare il daemon; `~/.multica/config.json` resta | `multica --version`, `multica runtime list` |

Fonti di verifica senza modificare nulla:
```bash
# release GitHub (sostituire repo)
curl -s https://api.github.com/repos/<owner>/<repo>/releases/latest | jq -r '.tag_name, .published_at'
# npm
npm view <pkg> version
# immagine remota vs locale
docker buildx imagetools inspect <image:tag> --format '{{.Manifest.Digest}}'
docker image inspect <image:tag> --format '{{join .RepoDigests " "}}'
```
Per le build locali che usano `npm install -g` senza pin (pi, codex, paseo, dev):
`npm view` indica la versione che verrà presa al prossimo `--no-cache`; per Hermes web-ui il pin va cambiato a mano.


## Report e aggiornamento automatico (`update-check` + `update-tools`)

- **`update-check.py`** (cron `agent`: `30 5 * * 1`, log `update-check.log`, copia repo
  `templates/maintenance/`) scrive il documento macchina `/opt/arch/maintenance/tools-status.json`:
  elenco di TUTTI i tool monitorati con `current`, `available`, `status` (`ok` / `da aggiornare`) e i
  parametri `update` per lo step successivo; più `update-report.md` (tabella umana, archivio
  `reports/`, ultimi 12). Copre apt, immagini container (digest locale vs remoto: Docker Hub via API
  `hub.docker.com`, GHCR/GCR via `buildx imagetools`), basi `FROM` locali, npm nei container,
  pin `hermes-web-ui`, `opencode` (GitHub Releases), Hermes (`update --check`), Multica CLI (asset
  `multica-cli-*-linux-amd64.tar.gz`). Solo lettura, nessun aggiornamento.
- **`update-tools.py`** legge `tools-status.json` e applica i `da aggiornare` con la procedura del
  tipo: apt (helper chroot), immagini (`docker compose pull` + `up -d` nella dir compose; DB solo con
  backup del giorno), npm/pin (`Dockerfile` backup `.bak-update-tools-<ts>` + `docker compose build
  --pull --no-cache` + `up -d`), Hermes (`hermes update --yes`), Multica CLI (asset + helper,
  backup in `maintenance/backups/`). Flag: `--dry-run`, `--only <substr>`, `--no-refresh`, `--doc`.
  Alla fine rilancia `update-check.py` per riallineare il documento. Log `update-tools.log`.
  **Non è in cron**: lancio manuale. Prima di ogni modifica verifica il backup daily di oggi
  (se manca lo esegue).
- Uso consigliato: leggere `update-report.md` / `tools-status.json` → `update-tools.py --dry-run`
  → applicare per gruppi (`--only image:`, `--only pin:`, …) o tutto, verificando log e servizi.
  ⚠️ `scripts/04-aggiornamenti.sh` del repo è un vecchio script manuale non allineato (fa upgrade a
  caldo dentro i container, che spariscono al recreate): usare `update-tools.py`.
- Se `update-check.py`/Hermes segnalano `hermes: a source update is unfinished`, eseguire
  `hermes update` da shell e verificare.

## 1. Pre-flight e protezione dati

**Backup live già attivo**: cron `17 3 * * *` di `agent` → `/opt/arch/backups/backup-daily.sh` produce
`/opt/arch/backups/daily/backup-<ts>/` con `opt-arch.tar.gz`, `db/` dump logici, `host-keys.tar.gz` e
`manifest.txt` (vedi skill `lab-data-protection`). Per un aggiornamento, prima di toccare le immagini,
**controlla che esista un backup di oggi** (`ls -d /opt/arch/backups/daily/backup-$(date +%Y%m%d)-*`); se
manca o è vecchio, esegui tu `bash /opt/arch/backups/backup-daily.sh` e attendi exit=0. Questo ti evita di
rifare a mano dump e config nel passo 1-3 qui sotto: **il passo 1 (manifest) e il passo 3 (dump) sono già
coperti dal backup live**. Mantieni il resto (tag `:prev`, warm-up, ordine).

```bash
TS=$(date +%Y%m%d-%H%M); BK=/opt/arch/backups/pre-update-$TS
mkdir -p "$BK"/{db,config}; chmod 700 "$BK" "$BK"/{db,config}
```
1. **Manifest**: salvare in `$BK/manifest.txt` l'output di `docker ps`, `docker images`, `docker image inspect`
   (ID + RepoDigests), versioni correnti dei tool, `hermes --version`, `git rev-parse HEAD` del checkout Hermes.
2. **Config**: copiare/tarare compose, Dockerfile, Caddyfile, `.dockerignore`, docs (`ARCHITETTURA.md`,
   `INVENTARIO-VPS.md`), `lab-index` — **escludendo** `.env` e `/opt/arch/secrets`.
3. **Stato persistente**: controllare `docker inspect <c> --format '{{range .Mounts}}...'` per ogni container da
   toccare; verificare che dati e config siano su bind mount (o `portainer_data`). Per i DB fare dump logici:
   ```bash
   docker exec dbpgsql pg_dump -U gitea -Fc gitea > "$BK/db/gitea.dump"
   docker exec dbpgsql pg_dump -U litellm -Fc litellm > "$BK/db/litellm.dump"
   docker exec dbpgsql pg_dump -U multica -Fc multica > "$BK/db/multica.dump"
   docker exec dbmysql sh -c 'MYSQL_PWD=$(cat /run/secrets/mysql_root_password) mysqldump -uroot roundcube' > "$BK/db/roundcube.sql"
   ```
   (adattare utenti/DB; non stampare password; dump 600; verificare che i file non siano vuoti).
4. **Rollback**: per ogni immagine che verrà sostituita, `docker image inspect` ID e taggarla `...:prev-$TS`
   (il tag non duplica i layer). Per Hermes annotare commit e `git status` (eventuali modifiche locali vengono
   stashate da `hermes update`); `pre_update_backup: false` in config → non lanciare `--backup` (la home è ~8 GB).
5. **Docker build context**: se manca `.dockerignore` nella directory dello stack (devel, ade, infra), crearlo prima
   di rebuildare escludendo directory dati, `.env`, `workspace/`, `gitea/`, `multica/`, `hermes/` ecc.
   Senza, il contesto include segreti e GB di dati (e può fallire per spazio/permessi).
6. **Spazio disco**: `df -h /` e `docker system df`; tenere ≥20% libero. Aggiornare per blocchi (una famiglia alla
   volta), verificando e liberando le vecchie immagini dangling solo dopo.

## 2. Applicazione

Ordine consigliato: DB/common (dopo dump) → infra → devel → agents → gateway → ade. In caso di intoppo si
ferma il blocco e si ripristina senza toccare gli altri.

### Immagini upstream
```bash
cd /opt/arch/<stack>
docker compose config -q
docker compose pull <servizio>
docker compose up -d <servizio>
docker logs <container> --tail 100
```
Dopo `up -d` la porta può dare 5xx per 20–30 s durante il warm-up: 503 = app in avvio, 502 = backend non pronto.
Non usare `docker compose restart` per una nuova immagine (non ricrea il container).

### Build locali (npm/apt/base)
```bash
cd /opt/arch/<stack>
docker compose build --pull --no-cache <servizio>
docker compose up -d <servizio>
```
- `--pull --no-cache` serve perché `npm install -g`/`apt` sono senza pin e Docker riuserebbe layer vecchi.
- `dev`: se si cambia `ARG DOCKER_CLI_VERSION` in `devel/Dockerfile.dev`, allinearlo all'ultima static Docker
  compatibile con il server host (oggi host 29.10.1, static 29.10.2). Il container `dev` è l'accesso SSH 2222:
  eseguire i comandi dal host (`vps-agent`), non da `dev`; home, workspace e host-key sshd sono bind mount.
- Rebuildare `hermes` con `--no-cache` è necessario dopo aver cambiato il pin `hermes-web-ui`.

### Hermes (checkout git nel bind mount)
```bash
docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes update --check
# se c'è una release: aggiornare senza far ripartire il gateway interno (poi si ricrea il container)
docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes update --yes --no-gateway-restart
# aggiornare il pin web-ui in agents/Dockerfile alla versione npm più recente, poi:
cd /opt/arch/agents && docker compose build --pull --no-cache hermes && docker compose up -d hermes
```
Non aggiornare hermes solo con `hermes update` e poi dimenticare la web-ui: il gateway la spawna e il pin nel
Dockerfile al recreate tornerebbe la versione vecchia.

### Multica (CLI/daemon)
Confrontare `multica --version` con l'ultima release GitHub; se cambia, scaricare il tarball linux-amd64 nel
path persistente dell'utente del container, sostituire il binario (backup del precedente), riavviare il daemon e
verificare `multica daemon status`/`runtime list`. Non toccare `~/.multica/config.json` (token) e non installare
il binario in directory non montate.

## 3. Verifica

```bash
for d in infra common devel agents gateway ade; do (cd /opt/arch/$d && docker compose config -q && echo "$d ok"); done
docker ps --format '{{.Names}} {{.Status}}' | sort        # 21 container, healthy dove previsto
for u in lab hermes opencode pi paseo chamber freellm litellm git portainer vault mail tuxee multica; do
  printf '%-10s ' "$u"; curl -sk -o /dev/null -w '%{http_code}\n' --max-time 10 "https://$u.lab.danielemaraschi.it/"; done
curl -s https://multica-api.lab.danielemaraschi.it/health && echo
docker exec agent-opencode sh -c 'multica daemon status; multica runtime list'
docker exec agent-opencode sh -c 'cd /workspace && opencode run "ok"'
docker exec hermes /home/agent/.hermes/hermes-agent/.hermes/bin/hermes --version
```
Verifiche specifiche dopo un update:
- **Hermes**: versione e `hermes update --check` aggiornati; `config.yaml`, `memories`, skill e container web UI
  raggiungibile; i cron/job meteo non persi (bind `./hermes`).
- **Agenti**: versioni dentro il container (es. `npm list -g --depth=0`); smoke test di opencode/pi/codex; è ripartito il daemon;
  workspace e `/workspace/.agents/skills/ai-lab-dm/` presenti.
- **DB**: `pg_isready`, query rapida su una tabella; Gitea login/API; Multica apre; Portainer apre; Hindsight `health` verde (banca
  `lab`); Roundcube login page.
- **Stato**: i repository Gitea, gli upload Multica, i file workspace e i config degli agenti sono ancora lì
  (controllo puntuale, non solo porta HTTP 200).
- **Log**: `docker logs <c> --tail 100` senza errori/migrazioni fallite. Se un servizio ha endpoint `/health`,
  usarlo; per gli altri verificare login/API.

Dopo che tutto è verificato: rimuovere i tag `:prev-$TS` e le immagini dangling (`docker image prune -f`),
`docker buildx prune -af`; **mantenere** la directory `$BK` (config+db) e aggiornare documentazione e skill.

## Lezioni dalla run reale 17/12/2026

- `hermes update --yes --no-gateway-restart` può superare i 5 minuti (tail di completamento: deps + sync
  pnpm/electron dentro il container, con swap già sotto pressione). Non ripeterlo in foreground con timeout
  corti: il secondo lancio si blocca in coda; verificare con `hermes update --check` e processi in container
  (`ps -eo pid,etime,args`) prima di intervenire.
- `opencode-agent` base `sprisa/opencode` resta indietro sulla CLI: per portare l'agente all'ultima release
  ufficiale aggiungere `ARG OPENCODE_VERSION` + download del tarball `opencode-linux-x64.tar.gz` da
  `github.com/anomalyco/opencode/releases` e `install` su `/usr/local/bin/opencode` (dopo il FROM, come USER root).
- `multica runtime list` dopo i recreate accumula runtime duplicati (claude/codex extra da vps-opencode):
  `multica runtime delete <id>` per quelli orfani, tenuto uno per `--device-name` previsto.
- La tar di `gitea/` fallisce come utente `agent` su `gitea/ssh/` (permessi host key): riprovare con
  `docker run --rm -v /opt/arch/devel/gitea:/data:ro -v "$BK":/bk alpine tar czf ...` (uid container root).
- `dbpgsql`: il ruolo `multica` non esiste su dbpgsql (il DB multica sta nel container `multica-db`);
  il dump multica va fatto lì, non via `dbpgsql -U multica`.
- Il ricreate di `portainer` avvisa che `portainer_data` appartiene al progetto `portainer`: è l'attesa
  policy (unico volume nominato), il dato è sopravvissuto; mettere `external: true` nel compose toglierebbe
  l'avviso senza toccare i dati.
- `roundcube` ricreato: l'entrypoint stampa "config.inc.php: Read-only file system" (montaggio ro voluto) e
  l'app parte comunque; attendere ~20 s dopo il recreate prima di giudicare un 502.
- `docker exec hermes ... hermes update --check` da `vps-agent` può andare in timeout quando il gateway è
  sotto carico: usare `timeout 25` e ripetere, non concludere che il container è morto.

## 4. Rollback

- **Immagine upstream**: `docker tag <image>:prev-$TS <image>:<tag>` oppure `docker pull <image>@<vecchio-digest>`;
  poi `docker compose up -d <servizio>`.
- **Build locale**: ripristinare Dockerfile/pin dal backup, oppure `docker tag <image>:prev-$TS <image>:local`
  e recreate.
- **Hermes**: `cd /home/agent/.hermes/hermes-agent && git checkout <vecchio-commit>` (le modifiche locali erano
  stashate), poi ricreare il container; non lanciare `hermes update --backup` su home da 8 GB senza spazio.
- **DB**: solo se una migrazione ha rotto lo schema/avvio; fermare i consumer, ripristinare il dump in DB pulito e
  riavviare. Non ripristinare a cuore leggero sopra migrazioni riuscite.
- Non cancellare il backup `$BK` finché il lab non è stabile; segnalare all'utente cosa è stato ripristinato.

## 5. Chiusura

Aggiornare `INVENTARIO-VPS.md` (versioni/digest, immagini), lab page se cambiano versioni/descrizioni, e questa
skill con nuove eccezioni scoperte. Verificare `df -h /`. Le skill condivise del lab vivono in
`.agents/skills/ai-lab-dm/`.
