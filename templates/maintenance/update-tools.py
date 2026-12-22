#!/usr/bin/env python3
"""update-tools.py — applica gli aggiornamenti elencati in tools-status.json.

Legge /opt/arch/maintenance/tools-status.json (prodotto da update-check.py) e aggiorna
i tool con status "da aggiornare" usando la procedura adatta a ciascun tipo:
  apt_package, docker_image(_base), npm_package (rebuild), dockerfile_pin/github_release_pin
  (pin + rebuild), hermes (hermes update), github_release_cli (binario in /usr/local/bin).

Uso:
  update-tools.py                 applica tutti i "da aggiornare"
  update-tools.py --dry-run       mostra il piano senza modificare nulla
  update-tools.py --only <substr> limita a id/nome che contengono substr (ripetibile)
  --doc <path>                    documento alternativo
  --no-refresh                    non rigenerare tools-status.json alla fine

NON è configurato in cron (per ora solo manuale).
Backup: prima di ogni modifica richiede un backup daily di oggi (altrimenti lo esegue).
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
from datetime import datetime

os.environ['PATH'] = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:' + os.environ.get('PATH', '')
MAINT = '/opt/arch/maintenance'
DEFAULT_DOC = os.path.join(MAINT, 'tools-status.json')
LOG = os.path.join(MAINT, 'update-tools.log')
CHECK = os.path.join(MAINT, 'update-check.py')
BACKUP_DIR = '/opt/arch/backups/daily'
GH_TOKEN_FILE = '/opt/arch/secrets/github_token'
HELPER_IMAGE = 'postgres:18'
TS = time.strftime('%Y%m%d-%H%M%S')


def log(msg):
    line = f"[{datetime.now().astimezone().isoformat(timespec='seconds')}] {msg}"
    print(line, flush=True)
    try:
        with open(LOG, 'a', encoding='utf-8') as f:
            f.write(line + '\n')
    except OSError:
        pass


def run(cmd, timeout=300, cwd=None, env=None):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, cwd=cwd, env=env)
        return p.returncode, p.stdout.strip(), p.stderr.strip()
    except subprocess.TimeoutExpired:
        return 124, '', 'timeout'
    except Exception as e:  # noqa: BLE001
        return 1, '', str(e)


def tail(txt, n=1600):
    txt = (txt or '').strip()
    return txt[-n:]


def today_backup_exists():
    day = datetime.now().strftime('%Y%m%d')
    return bool([d for d in os.listdir(BACKUP_DIR)
                 if d.startswith('backup-' + day) and
                 os.path.exists(os.path.join(BACKUP_DIR, d, 'opt-arch.tar.gz'))]) if os.path.isdir(BACKUP_DIR) else False


def ensure_backup(dry_run):
    if today_backup_exists():
        log('backup: backup daily di oggi presente')
        return True
    if dry_run:
        log('backup: [dry-run] manca il backup di oggi, in esecuzione verrebbe lanciato backup-daily.sh')
        return True
    log('backup: manca il backup di oggi -> eseguo /opt/arch/backups/backup-daily.sh')
    rc, out, err = run(['bash', '/opt/arch/backups/backup-daily.sh'], timeout=900)
    if rc != 0:
        log(f'backup: FALLITO rc={rc}: {tail(err or out)}')
        return False
    log('backup: completato')
    return today_backup_exists()


def compose(dir_, args, timeout=300):
    return run(['docker', 'compose', '-f', os.path.join(dir_, 'docker-compose.yml')] + args,
               timeout=timeout, cwd=dir_)


def container_running(name):
    rc, out, _ = run(['docker', 'inspect', '-f', '{{.State.Running}}', name], 10)
    return rc == 0 and out == 'true'


def apply_apt(entries, dry_run):
    held_out = run(['apt-mark', 'showhold'], 15)[1]
    held = {l.strip() for l in held_out.splitlines() if l.strip()}
    pkgs = sorted({e['update']['package'] for e in entries if e['update']['package'] not in held})
    skipped = sorted({e['update']['package'] for e in entries if e['update']['package'] in held})
    if skipped:
        log(f"apt: in hold, esclusi: {', '.join(skipped)}")
    if not pkgs:
        log('apt: nulla da fare')
        return True
    log(f"apt: upgrade {len(pkgs)} pacchetti: {', '.join(pkgs[:15])}{' …' if len(pkgs) > 15 else ''}")
    if dry_run:
        return True
    cmd = ('DEBIAN_FRONTEND=noninteractive apt-get update -qq && '
           'DEBIAN_FRONTEND=noninteractive apt-get -y --only-upgrade install ' +
           ' '.join(pkgs))
    rc, out, err = run(['docker', 'run', '--rm', '--privileged', '--pid=host', '--network=host',
                        '-v', '/:/host', '-v', '/proc:/host/proc', '-v', '/sys:/host/sys',
                        '-v', '/dev:/host/dev', '-v', '/run:/host/run',
                        HELPER_IMAGE, 'chroot', '/host', 'sh', '-c', cmd], timeout=900)
    if rc != 0:
        log(f'apt: FALLITO rc={rc}: {tail(err or out)}')
        return False
    rc, out, _ = run(['apt', 'list', '--upgradable'], 30, env=dict(os.environ, LC_ALL='C'))
    still = [p for p in pkgs if any(line.startswith(p + '/') for line in out.splitlines())]
    if still:
        log(f'apt: ancora da aggiornare dopo upgrade: {still}')
        return False
    log('apt: ok')
    return True


def apply_image(e, dry_run):
    u = e['update']
    img = u['image']
    log(f"image: {e['id']} ({e['current'][:19]} -> {e['available'][:19]})")
    if dry_run:
        if u.get('projects'):
            for p in u['projects']:
                log(f"  [dry-run] docker compose -f {p['dir']}/docker-compose.yml pull+up {','.join(p['services'])}")
        else:
            log(f'  [dry-run] docker pull {img}')
        return True
    if u.get('pull_only') or not u.get('projects'):
        rc, out, err = run(['docker', 'pull', img], timeout=900)
        if rc != 0:
            log(f'  pull FALLITO rc={rc}: {tail(err or out)}')
            return False
    else:
        for p in u['projects']:
            svcs = p['services']
            rc, out, err = compose(p['dir'], ['pull'] + svcs, timeout=900)
            if rc != 0:
                log(f"  compose pull {p['dir']} {svcs} FALLITO rc={rc}: {tail(err or out)}")
                return False
            rc, out, err = compose(p['dir'], ['up', '-d'] + svcs, timeout=300)
            if rc != 0:
                log(f"  compose up -d {p['dir']} {svcs} FALLITO rc={rc}: {tail(err or out)}")
                return False
    rc, out, _ = run(['docker', 'image', 'inspect', img, '--format', '{{range .RepoDigests}}{{println .}}{{end}}'], 15)
    digests = {l.split('@', 1)[1].strip() for l in out.splitlines() if '@' in l}
    if e['available'] not in digests:
        log(f"  verifica: digest locale non corrisponde all'atteso {e['available'][:19]} (trovati: {', '.join(d[:19] for d in digests)})")
        return False
    for c in u.get('containers', []):
        if not container_running(c):
            log(f'  verifica: container {c} non running dopo aggiornamento')
            return False
    log('  ok')
    return True


def apply_rebuild(rebuilds, dry_run):
    """rebuilds: dict (dir,service) -> {'ops': [...], 'entries': [...]}"""
    ok_all = True
    for (dir_, svc), info in rebuilds.items():
        pins = info.get('pins', [])
        log(f'rebuild: {dir_} / {svc} per {", ".join(info["entries"])}')
        # 1) modifiche pin (prima del build)
        for pin in pins:
            u = pin['update']
            fpath = u['file']
            old_t, new_t = u['old_token'], u['new_token']
            log(f"  pin {pin['id']}: '{old_t}' -> '{new_t}' in {fpath}")
            if dry_run:
                continue
            try:
                txt = open(fpath, encoding='utf-8').read()
            except OSError as ex:
                log(f'  pin FALLITO lettura {fpath}: {ex}')
                ok_all = False
                continue
            if new_t in txt and old_t not in txt:
                log('  pin: già aggiornato')
                continue
            if old_t not in txt:
                log(f'  pin FALLITO: token non trovato in {fpath}')
                ok_all = False
                continue
            shutil.copy2(fpath, fpath + '.bak-update-tools-' + TS)
            with open(fpath, 'w', encoding='utf-8') as f:
                f.write(txt.replace(old_t, new_t, 1))
            log(f'  pin aggiornato (backup {fpath}.bak-update-tools-{TS})')
        if dry_run:
            log(f'  [dry-run] docker compose -f {dir_}/docker-compose.yml build --pull --no-cache {svc}')
            log(f'  [dry-run] docker compose -f {dir_}/docker-compose.yml up -d {svc}')
            continue
        rc, out, err = compose(dir_, ['build', '--pull', '--no-cache', svc], timeout=1200)
        if rc != 0:
            log(f'  build FALLITO rc={rc}: {tail(err or out)}')
            ok_all = False
            continue
        rc, out, err = compose(dir_, ['up', '-d', svc], timeout=300)
        if rc != 0:
            log(f'  up -d FALLITO rc={rc}: {tail(err or out)}')
            ok_all = False
            continue
        # verifiche per tipo
        for ent in info.get('entries_objs', []):
            if ent['kind'] == 'npm_package':
                cont = ent['update']['container']
                pkg = ent['update']['package']
                rc, out, _ = run(['docker', 'exec', cont, 'sh', '-c', 'npm ls -g --depth=0 --json 2>/dev/null'], 25)
                ver = ''
                try:
                    ver = json.loads(out).get('dependencies', {}).get(pkg, {}).get('version', '')
                except Exception:  # noqa: BLE001
                    pass
                if ver != ent['available']:
                    log(f'  verifica npm {cont} {pkg}: atteso {ent["available"]}, trovato {ver or "?"}')
                    ok_all = False
                else:
                    log(f'  verifica npm {cont} {pkg}={ver} ok')
            elif ent['kind'] in ('github_release_pin', 'dockerfile_pin') and ent['update'].get('verify_cmd'):
                uc = ent['update'].get('verify_container', '')
                vc = ent['update']['verify_cmd']
                rc, out, _ = run(['docker', 'exec', uc, 'sh', '-c', vc], 20)
                clean = re.sub(r'\x1b\[[0-9;]*m', '', out)
                if ent['available'] not in clean:
                    log(f'  verifica {ent["name"]}: atteso {ent["available"]} in output {clean[:80]!r}')
                    ok_all = False
                else:
                    log(f'  verifica {ent["name"]}: {clean.strip()[:60]} ok')
        if not container_running({'hermes': 'hermes', 'opencode': 'agent-opencode', 'pi': 'agent-pi',
                                  'codex': 'agent-codex', 'paseo': 'ade-paseo', 'dev': 'dev'}.get(svc, svc)):
            log(f'  verifica: container del servizio {svc} non running')
            ok_all = False
        else:
            log(f'  build+up {svc} ok')
    return ok_all


def apply_hermes(e, dry_run):
    log(f"hermes: {e['current']} -> {e['available']}")
    if dry_run:
        log('  [dry-run] docker exec hermes hermes update --yes')
        return True
    rc, out, err = run(['docker', 'exec', 'hermes', 'sh', '-c', 'timeout 600 hermes update --yes 2>&1'], timeout=660)
    if rc != 0:
        log(f'  hermes update FALLITO rc={rc}: {tail(out or err)}')
        return False
    rc, out, _ = run(['docker', 'exec', 'hermes', 'sh', '-c', 'timeout 40 hermes --version 2>&1 | head -1'], 45)
    log(f'  dopo update: {out.strip()[:120]}')
    if not container_running('hermes'):
        log('  verifica: container hermes non running')
        return False
    return True


def apply_cli(e, dry_run):
    u = e['update']
    log(f"cli: {e['name']} {e['current']} -> {e['available']} ({u['asset']})")
    if dry_run:
        log(f"  [dry-run] download {u['repo']} {u['tag']} {u['asset']} -> sostituzione {u['dest']} (backup in {u['backup_dir']})")
        return True
    url = f"https://github.com/{u['repo']}/releases/download/{u['tag']}/{u['asset']}"
    tmp = tempfile.mkdtemp(prefix='update-tools-')
    try:
        tgz = os.path.join(tmp, u['asset'])
        headers = {'User-Agent': 'ai-devel-lab-update-tools'}
        if os.path.exists(GH_TOKEN_FILE):
            try:
                headers['Authorization'] = 'Bearer ' + open(GH_TOKEN_FILE, encoding='utf-8').read().strip()
            except OSError:
                pass
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=120) as r, open(tgz, 'wb') as f:
            shutil.copyfileobj(r, f)
        binf = None
        with tarfile.open(tgz) as tf:
            for m in tf.getmembers():
                if m.isfile() and os.path.basename(m.name) == u['binary_name']:
                    binf = tf.extractfile(m)
                    outbin = os.path.join(tmp, u['binary_name'])
                    with open(outbin, 'wb') as f:
                        shutil.copyfileobj(binf, f)
                    os.chmod(outbin, 0o755)
                    binf = outbin
                    break
        if not binf:
            log(f"  FALLITO: binario {u['binary_name']} non trovato in {u['asset']}")
            return False
        os.makedirs(u['backup_dir'], exist_ok=True)
        if os.path.exists(u['dest']):
            shutil.copy2(u['dest'], os.path.join(u['backup_dir'], f"{u['binary_name']}-{e['current']}-{TS}"))
        rc, out, err = run(['docker', 'run', '--rm', '-v', '/:/host', '-v', tmp + ':/src:ro',
                            HELPER_IMAGE, 'sh', '-c',
                            f"install -m 755 /src/{u['binary_name']} /host{u['dest']}"], timeout=120)
        if rc != 0:
            log(f'  install FALLITO rc={rc}: {tail(err or out)}')
            return False
        rc, out, _ = run(['sh', '-c', f"{u['dest']} --version 2>&1 | head -1"], 15)
        if e['available'] not in out:
            log(f'  verifica: versione attesa {e["available"]}, output {out[:80]!r}')
            return False
        log(f'  ok: {out.strip()[:80]}')
        return True
    except Exception as ex:  # noqa: BLE001
        log(f'  FALLITO: {ex}')
        return False
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser(description='Applica gli aggiornamenti di tools-status.json')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--only', action='append', default=[])
    ap.add_argument('--doc', default=DEFAULT_DOC)
    ap.add_argument('--no-refresh', action='store_true')
    args = ap.parse_args()

    try:
        doc = json.load(open(args.doc, encoding='utf-8'))
    except Exception as ex:  # noqa: BLE001
        log(f'ERRORE lettura {args.doc}: {ex}')
        return 2
    gen = doc.get('generated_at', '?')
    todo = [t for t in doc.get('tools', []) if t.get('status') == 'da aggiornare']
    if args.only:
        todo = [t for t in todo if any(sub in t['id'] or sub in t['name'] for sub in args.only)]
    log(f"update-tools start (dry_run={args.dry_run}, doc generato {gen}): {len(todo)} tool da aggiornare")
    if not todo:
        log('nulla da aggiornare')
        return 0

    # piano
    apt_e = [t for t in todo if t['kind'] == 'apt_package']
    img_e = [t for t in todo if t['kind'] in ('docker_image', 'docker_image_base')]
    rebuilds = {}
    for t in todo:
        if t['kind'] in ('npm_package', 'dockerfile_pin', 'github_release_pin'):
            rb = t['update'].get('rebuild')
            if not rb:
                log(f"ATTENZIONE {t['id']}: manca rebuild, salto")
                continue
            key = (rb['dir'], rb['service'])
            info = rebuilds.setdefault(key, {'pins': [], 'entries': [], 'entries_objs': []})
            if t['kind'] in ('dockerfile_pin', 'github_release_pin'):
                info['pins'].append(t)
            info['entries'].append(t['id'])
            info['entries_objs'].append(t)
    hermes_e = [t for t in todo if t['kind'] == 'hermes']
    cli_e = [t for t in todo if t['kind'] == 'github_release_cli']

    # backup guard per operazioni su immagini/build/cli (tutto ciò che tocca il sistema)
    if not args.dry_run:
        if not ensure_backup(False):
            log('ABORT: backup non disponibile')
            return 1

    ok = True
    if apt_e:
        ok = apply_apt(apt_e, args.dry_run) and ok
    for e in img_e:
        ok = apply_image(e, args.dry_run) and ok
    if rebuilds:
        ok = apply_rebuild(rebuilds, args.dry_run) and ok
    for e in hermes_e:
        ok = apply_hermes(e, args.dry_run) and ok
    for e in cli_e:
        ok = apply_cli(e, args.dry_run) and ok

    if not args.dry_run:
        if ok:
            log('tutte le operazioni completate con successo')
        else:
            log('alcune operazioni sono FALLITE (vedi sopra)')
        if not args.no_refresh:
            log('refresh documento con update-check.py')
            rc, out, err = run(['python3', CHECK], timeout=300)
            log(f'update-check rc={rc}: {out or tail(err, 300)}')
    log('update-tools end')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
