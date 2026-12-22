#!/usr/bin/env python3
"""update-check.py — inventario versioni dei tool del lab (SOLO REPORT).

Scrive:
  /opt/arch/maintenance/tools-status.json  elenco macchina-leggibile di TUTTI i tool
  /opt/arch/maintenance/update-report.md   stesso elenco in markdown (per umani)
Ogni tool ha: current, available, status ("ok" | "da aggiornare") e i parametri per update-tools.py.
Non applica nessun aggiornamento. Cron (agent): 30 5 * * 1 — log update-check.log.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

os.environ['PATH'] = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:' + os.environ.get('PATH', '')

MAINT = '/opt/arch/maintenance'
DOC = os.path.join(MAINT, 'tools-status.json')
REPORT = os.path.join(MAINT, 'update-report.md')
ARCHIVE = os.path.join(MAINT, 'reports')
LOG = os.path.join(MAINT, 'update-check.log')
GH_TOKEN_FILE = '/opt/arch/secrets/github_token'
KEEP_REPORTS = 12
DB_IMAGES = {'postgres', 'mysql', 'pgvector/pgvector'}

NPM_PACKAGES = {
    'agent-pi': ['@earendil-works/pi-coding-agent', '@agegr/pi-web', 'pi-acp'],
    'agent-codex': ['@openai/codex', '@agentclientprotocol/codex-acp'],
    'ade-paseo': ['@openai/codex', 'opencode-ai'],
    'dev': ['typescript', 'tsx'],
}
DOCKERFILES = [
    '/opt/arch/agents/Dockerfile', '/opt/arch/agents/Dockerfile.opencode',
    '/opt/arch/agents/Dockerfile.pi', '/opt/arch/agents/Dockerfile.codex',
    '/opt/arch/ade/Dockerfile.paseo', '/opt/arch/devel/Dockerfile.dev',
    '/opt/arch/memory/Dockerfile.hindsight', '/opt/arch/infra/Dockerfile',
]


def run(cmd, timeout=30, cwd=None):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, cwd=cwd)
        return p.returncode, p.stdout.strip(), p.stderr.strip()
    except subprocess.TimeoutExpired:
        return 124, '', 'timeout'
    except Exception as e:  # noqa: BLE001
        return 1, '', str(e)


def http_json(url, timeout=15):
    headers = {'User-Agent': 'ai-devel-lab-update-check', 'Accept': 'application/json'}
    if url.startswith('https://api.github.com') and os.path.exists(GH_TOKEN_FILE):
        try:
            headers['Authorization'] = 'Bearer ' + open(GH_TOKEN_FILE, encoding='utf-8').read().strip()
        except OSError:
            pass
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode())
    except Exception:  # noqa: BLE001
        return None


def ver_tuple(v):
    nums = re.findall(r'\d+', v or '')
    return tuple(int(n) for n in nums[:4]) if nums else (0,)


def local_digests(img):
    rc, out, _ = run(['docker', 'image', 'inspect', img,
                      '--format', '{{range .RepoDigests}}{{println .}}{{end}}'], 15)
    if rc != 0:
        return None
    return {l.split('@', 1)[1].strip() for l in out.splitlines() if '@' in l}


_remote_cache = {}


def hub_digest(img):
    name = img.split('@')[0]
    last = name.rsplit('/', 1)[-1]
    if ':' in last:
        repo, tag = name.rsplit(':', 1)
    else:
        repo, tag = name, 'latest'
    parts = repo.split('/')
    if len(parts) == 1:
        ns, rp = 'library', parts[0]
    else:
        ns, rp = parts[0], '/'.join(parts[1:])
    d = http_json(f'https://hub.docker.com/v2/repositories/{ns}/{rp}/tags/{tag}', 20)
    dig = (d or {}).get('digest') or ''
    return dig if dig.startswith('sha256:') else ''


def is_docker_hub(img):
    first = img.split('/')[0]
    return '/' not in img or ('.' not in first and ':' not in first and first != 'localhost')


def remote_digest(img):
    if img in _remote_cache:
        return _remote_cache[img]
    d = ''
    if is_docker_hub(img):
        d = hub_digest(img)
    if not d:
        rc, out, err = run(['docker', 'buildx', 'imagetools', 'inspect', img,
                            '--format', '{{.Manifest.Digest}}'], 30)
        d = out.splitlines()[-1].strip() if rc == 0 and out else ''
        if not d:
            d = 'ERR: ' + (err.splitlines()[-1][:90] if err else f'rc={rc}')
    _remote_cache[img] = d
    return d


def check_image(img):
    loc = local_digests(img)
    rem = remote_digest(img)
    if rem.startswith('ERR:'):
        return {'img': img, 'local': None, 'remote': None, 'error': rem[5:]}
    if loc is None:
        return {'img': img, 'local': None, 'remote': rem, 'error': None, 'missing_local': True}
    if not loc:
        return {'img': img, 'local': None, 'remote': rem, 'error': 'RepoDigests locali assenti'}
    local_any = sorted(loc)[0]
    ok = rem in loc
    return {'img': img, 'local': local_any, 'remote': rem, 'ok': ok, 'error': None}


def container_map():
    rc, out, _ = run(['docker', 'ps', '--format', '{{.Names}}|{{.Image}}'], 15)
    res = {}
    for line in out.splitlines():
        if '|' in line:
            n, i = line.split('|', 1)
            res.setdefault(i, []).append(n)
    return res


def container_compose(name):
    rc, out, _ = run(['docker', 'inspect', name, '--format',
                      '{{index .Config.Labels "com.docker.compose.project.working_dir"}}|'
                      '{{index .Config.Labels "com.docker.compose.service"}}'], 10)
    if rc == 0 and '|' in out:
        d, s = out.split('|', 1)
        if d and s and d != '<no value>':
            return {'dir': d, 'service': s}
    return None


def parse_dockerfile_bases():
    bases = set()
    for path in DOCKERFILES:
        if not os.path.exists(path):
            continue
        txt = open(path, encoding='utf-8', errors='replace').read()
        args = dict(re.findall(r'^\s*ARG\s+([A-Z0-9_]+)=([^\s#]+)', txt, re.M))
        for tok in re.findall(r'^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)', txt, re.M):
            img = re.sub(r'\$\{?([A-Z0-9_]+)\}?', lambda m: args.get(m.group(1), m.group(0)), tok)
            if '$' in img or img.lower() == 'scratch':
                continue
            bases.add(img)
    return sorted(bases)


_npm_cache = {}


def npm_latest(pkg):
    if pkg in _npm_cache:
        return _npm_cache[pkg]
    url = 'https://registry.npmjs.org/' + urllib.parse.quote(pkg, safe='') + '/latest'
    d = http_json(url, 15)
    _npm_cache[pkg] = (d or {}).get('version') or 'ERR'
    return _npm_cache[pkg]


def installed_npm(container):
    rc, out, _ = run(['docker', 'exec', container, 'sh', '-c', 'npm ls -g --depth=0 --json 2>/dev/null'], 25)
    if rc != 0 or not out:
        return {}
    try:
        return {k: v.get('version', '?') for k, v in json.loads(out).get('dependencies', {}).items()}
    except Exception:  # noqa: BLE001
        return {}


def entry(kind, name, current, available, target='', update=None, note='', eid=None, ok=None):
    if ok is None:
        ok = bool(current) and current == available and available not in ('', 'ERR', '?')
    return {
        'id': eid or f'{kind}:{name}',
        'kind': kind,
        'name': name,
        'current': current or '?',
        'available': available or '?',
        'status': 'ok' if ok else 'da aggiornare',
        'target': target,
        'update': update or {},
        'note': note,
    }


def main():
    now = datetime.now().astimezone()
    tools = []
    errors = []
    notes = []

    # ---- 1. Host apt ----
    env = dict(os.environ, LC_ALL='C')
    try:
        p = subprocess.run(['apt', 'list', '--upgradable'], capture_output=True, text=True, timeout=40, env=env)
        out = p.stdout
    except Exception:  # noqa: BLE001
        out = ''
    try:
        p = subprocess.run(['apt-mark', 'showhold'], capture_output=True, text=True, timeout=15, env=env)
        held = {l.strip() for l in p.stdout.splitlines() if l.strip()}
    except Exception:  # noqa: BLE001
        held = set()
    apt_re = re.compile(r'^(\S+)/(\S+)\s+(\S+)\s+(\S+)(?:\s+\[upgradable from: ([^\]]+)\])?')
    apt_pkgs = []
    for line in out.splitlines():
        m = apt_re.match(line.strip())
        if m and m.group(5):
            apt_pkgs.append((m.group(1), m.group(5), m.group(3)))
    for pkg, cur, avail in apt_pkgs:
        is_held = pkg in held
        tools.append(entry('apt_package', pkg, cur, avail, target='host apt',
                           update={'package': pkg}, eid=f'apt:{pkg}',
                           note='apt-mark hold: escluso dagli upgrade automatici' if is_held else '',
                           ok=True if is_held else None))
    reboot = os.path.exists('/var/run/reboot-required')
    reboot_pkgs = ''
    if os.path.exists('/var/run/reboot-required.pkgs'):
        reboot_pkgs = ', '.join(sorted(set(open('/var/run/reboot-required.pkgs', encoding='utf-8').read().split())))
    ua = False
    try:
        ua = 'Unattended-Upgrade "1"' in open('/etc/apt/apt.conf.d/20auto-upgrades', encoding='utf-8').read()
    except OSError:
        pass
    held_up = sorted(p for p, _, _ in apt_pkgs if p in held)
    notes.append(f'Host apt: {len(apt_pkgs) - len(held_up)} aggiornamenti disponibili'
                 + (f'; in hold (esclusi): {", ".join(held_up)}' if held_up else '')
                 + f'; unattended-upgrades sicurezza '
                 f'{"attivo" if ua else "non attivo"}; reboot richiesto: '
                 f'{"SÌ" + (" (" + reboot_pkgs + ")") if reboot else "no"}')

    # ---- 2. Immagini container remote ----
    cmap = container_map()
    images = sorted({i for i in cmap if i and not i.endswith(':local')})
    with ThreadPoolExecutor(max_workers=6) as ex:
        img_res = list(ex.map(check_image, images))
    for r in img_res:
        img = r['img']
        if r['error']:
            errors.append({'what': f'immagine {img}', 'detail': r['error']})
            continue
        if r.get('missing_local'):
            continue
        conts = cmap.get(img, [])
        projects = []
        for c in conts:
            comp = container_compose(c)
            if comp:
                found = next((p for p in projects if p['dir'] == comp['dir']), None)
                if found:
                    if comp['service'] not in found['services']:
                        found['services'].append(comp['service'])
                else:
                    projects.append({'dir': comp['dir'], 'services': [comp['service']]})
        repo_name = img.split('/')[-1].split(':')[0]
        is_db = img.split('/')[0] in DB_IMAGES or img.split(':')[0] in DB_IMAGES or repo_name in ('postgres', 'mysql')
        tools.append(entry(
            'docker_image', img, r['local'], r['remote'],
            target=', '.join(conts),
            update={'image': img, 'containers': conts, 'projects': projects, 'db_backup': is_db},
            note=('DB: dump/backup prima di aggiornare' if is_db else ''),
            eid=f'image:{img}', ok=r['ok']))

    # ---- 3. Basi immagini dei build locali ----
    base_present = []
    base_missing = []
    bases = parse_dockerfile_bases()
    for img in bases:
        if local_digests(img) is None:
            base_missing.append(img)
    with ThreadPoolExecutor(max_workers=6) as ex:
        for r in ex.map(check_image, [b for b in bases if b not in base_missing]):
            if r['error']:
                errors.append({'what': f'base {r["img"]}', 'detail': r['error']})
            elif r.get('missing_local'):
                base_missing.append(r['img'])
            else:
                base_present.append(r)
    for r in base_present:
        tools.append(entry('docker_image_base', r['img'], r['local'], r['remote'],
                           target='base Dockerfile',
                           update={'image': r['img'], 'containers': [], 'projects': [], 'pull_only': True},
                           eid=f'base:{r["img"]}', ok=r['ok']))
    if base_missing:
        notes.append('Basi FROM non presenti in locale (confronto al prossimo rebuild con `--pull`/`--no-cache`): '
                     + ', '.join(f'`{b}`' for b in base_missing))

    # ---- 4. Pacchetti npm nei container dei build locali ----
    for container, pkgs in NPM_PACKAGES.items():
        comp = container_compose(container)
        inst = installed_npm(container)
        if not inst:
            errors.append({'what': f'npm {container}', 'detail': 'container non attivo / npm assente'})
            continue
        for pkg in pkgs:
            cur = inst.get(pkg)
            latest = npm_latest(pkg)
            if latest == 'ERR':
                errors.append({'what': f'npm {pkg}', 'detail': 'registry npm non raggiungibile'})
            tools.append(entry(
                'npm_package', pkg, cur or 'assente', latest,
                target=f'container {container}',
                update={'container': container, 'package': pkg, 'rebuild': comp},
                note=('rebuild immagine per applicare (npm -g non persistente)' if comp else ''),
                eid=f'npm:{container}:{pkg}', ok=(cur == latest)))

    # ---- 5. Pin hermes-web-ui nel Dockerfile ----
    try:
        dtxt = open('/opt/arch/agents/Dockerfile', encoding='utf-8').read()
        m = re.search(r'hermes-web-ui@([0-9][^\s\\]*)', dtxt)
        if m:
            pin = m.group(1)
            latest = npm_latest('hermes-web-ui')
            tools.append(entry(
                'dockerfile_pin', 'hermes-web-ui', pin, latest,
                target='pin agents/Dockerfile',
                update={'file': '/opt/arch/agents/Dockerfile',
                        'old_token': f'hermes-web-ui@{pin}',
                        'new_token': f'hermes-web-ui@{latest}',
                        'rebuild': {'dir': '/opt/arch/agents', 'service': 'hermes'}},
                note='rebuild immagine hermes', eid='pin:hermes-web-ui'))
    except OSError:
        pass

    # ---- 6. opencode (GitHub Releases + pin Dockerfile) ----
    rc, out, _ = run(['docker', 'exec', 'agent-opencode', 'sh', '-c', 'opencode --version 2>&1 | head -1'], 20)
    m = re.search(r'([0-9]+\.[0-9]+[0-9.]*)', out)
    cur = m.group(1) if m else ''
    rel = http_json('https://api.github.com/repos/anomalyco/opencode/releases/latest')
    latest = ((rel or {}).get('tag_name') or '').lstrip('v')
    if not cur or not latest:
        errors.append({'what': 'opencode', 'detail': f'versione locale={cur or "?"} remota={latest or "?"}'})
    else:
        try:
            otxt = open('/opt/arch/agents/Dockerfile.opencode', encoding='utf-8').read()
            pm = re.search(r'ARG\s+OPENCODE_VERSION=([0-9][^\s#]*)', otxt)
            pin = pm.group(1) if pm else cur
        except OSError:
            pin = cur
        tools.append(entry(
            'github_release_pin', 'opencode', cur, latest,
            target='container agent-opencode',
            update={'file': '/opt/arch/agents/Dockerfile.opencode',
                    'old_token': f'ARG OPENCODE_VERSION={pin}',
                    'new_token': f'ARG OPENCODE_VERSION={latest}',
                    'rebuild': {'dir': '/opt/arch/agents', 'service': 'opencode'},
                    'verify_container': 'agent-opencode', 'verify_cmd': 'opencode --version'},
            note=('pin Dockerfile ' + pin + (' (= installato)' if pin == cur else f' != installato {cur}')),
            eid='github:opencode', ok=ver_tuple(cur) >= ver_tuple(latest)))

    # ---- 7. Hermes ----
    rc, out, _ = run(['docker', 'exec', 'hermes', 'sh', '-c', 'timeout 40 hermes --version 2>&1 | head -1'], 45)
    hv = out.splitlines()[0] if out else ''
    vm = re.search(r'v?([0-9]+\.[0-9]+\.[0-9]+)', hv)
    hcur = vm.group(1) if vm else ''
    rc, chk, _ = run(['docker', 'exec', 'hermes', 'sh', '-c', 'timeout 60 hermes update --check 2>&1'], 70)
    summary = [l.strip() for l in chk.splitlines() if l.strip()][-1] if chk.strip() else ''
    am = re.search(r'latest release \(stable v([0-9][^\s)]*)', chk)
    havail = am.group(1) if am else hcur
    hok = 'Up to date' in chk or (hcur and hcur == havail and 'update available' not in chk.lower())
    hnote = ''
    if 'unfinished' in chk:
        hnote = 'residuo hermes update non concluso: eseguire hermes update da shell'
    if hcur:
        tools.append(entry('hermes', 'hermes', hcur, havail, target='container hermes',
                           update={'container': 'hermes', 'cmd': ['hermes', 'update', '--yes']},
                           note=(summary[:120] + ('; ' + hnote if hnote else '')),
                           eid='hermes:agent', ok=hok))
    else:
        errors.append({'what': 'hermes', 'detail': 'versione non rilevata'})

    # ---- 8. Multica CLI (GitHub Releases) ----
    rc, out, _ = run(['sh', '-c', 'multica --version 2>/dev/null | head -1'], 10)
    mm = re.search(r'multica\s+([0-9]+\.[0-9]+\.[0-9]+)', out or '')
    mcur = mm.group(1) if mm else ''
    rel = http_json('https://api.github.com/repos/multica-ai/multica/releases/latest')
    mtag = ((rel or {}).get('tag_name') or '')
    mavail = mtag.lstrip('v')
    if mcur and mavail:
        asset = f'multica-cli-{mavail}-linux-amd64.tar.gz'
        assets = [a.get('name') for a in (rel or {}).get('assets', [])]
        if asset not in assets:
            errors.append({'what': 'multica cli', 'detail': f'asset {asset} assente nella release {mtag}'})
        else:
            tools.append(entry('github_release_cli', 'multica', mcur, mavail,
                               target='/usr/local/bin/multica',
                               update={'repo': 'multica-ai/multica', 'tag': mtag, 'asset': asset,
                                       'binary_name': 'multica', 'dest': '/usr/local/bin/multica',
                                       'backup_dir': '/opt/arch/maintenance/backups'},
                               note='salto di versione: verificare compatibilità con backend',
                               eid='cli:multica', ok=ver_tuple(mcur) >= ver_tuple(mavail)))
    else:
        notes.append(f'Multica CLI: locale `{mcur or "?"}`, remota `{mavail or "?"}` (canale non verificato)')

    # ---- ordine e documenti ----
    kind_order = {'apt_package': 0, 'docker_image': 1, 'docker_image_base': 2, 'npm_package': 3,
                  'dockerfile_pin': 4, 'github_release_pin': 5, 'hermes': 6, 'github_release_cli': 7}
    tools.sort(key=lambda t: (kind_order.get(t['kind'], 99), t['name'], t['id']))
    todo = [t for t in tools if t['status'] == 'da aggiornare']
    doc = {
        'schema': 1,
        'generated_at': now.isoformat(timespec='seconds'),
        'host': 'vps-ubuntu /opt/arch',
        'summary': {'tools': len(tools), 'ok': len(tools) - len(todo), 'da_aggiornare': len(todo)},
        'tools': tools,
        'errors': errors,
        'notes': notes,
    }
    os.makedirs(MAINT, exist_ok=True)
    os.makedirs(ARCHIVE, exist_ok=True)
    tmp = DOC + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(doc, f, indent=2, ensure_ascii=False)
        f.write('\n')
    os.replace(tmp, DOC)

    md = []
    md.append('# Report strumenti aggiornabili — ' + now.strftime('%Y-%m-%d %H:%M %Z'))
    md.append('')
    md.append('Solo report: nessun aggiornamento applicato. Documento macchina: `tools-status.json` '
              '(letto da `update-tools.py`).')
    md.append('')
    md.append(f'**Riepilogo:** {len(tools)} tool monitorati — **{len(todo)} da aggiornare**, '
              f'{len(tools) - len(todo)} ok' + (f' — **reboot richiesto**' if reboot else ''))
    md.append('')
    md.append('| Tool | Tipo | Attuale | Disponibile | Stato | Note |')
    md.append('|---|---|---|---|---|---|')
    for t in tools:
        cur = t['current']
        av = t['available']
        if t['kind'].startswith('docker_image'):
            cur = '`' + cur.replace('sha256:', '')[:12] + '`'
            av = '`' + av.replace('sha256:', '')[:12] + '`'
        md.append(f"| `{t['name']}` | {t['kind']} | {cur} | {av} | **{t['status']}** | {t['note']} |")
    md.append('')
    if notes:
        md.append('## Note')
        for n in notes:
            md.append('- ' + n)
        md.append('')
    if errors:
        md.append('## Errori di rilevazione')
        for e in errors:
            md.append(f"- {e['what']}: {e['detail']}")
        md.append('')
    text = '\n'.join(md) + '\n'
    tmp = REPORT + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write(text)
    os.replace(tmp, REPORT)
    arch = os.path.join(ARCHIVE, 'update-report-' + now.strftime('%Y%m%d') + '.md')
    shutil.copyfile(REPORT, arch)
    olds = sorted(glob.glob(os.path.join(ARCHIVE, 'update-report-*.md')))
    for old in olds[:-KEEP_REPORTS]:
        try:
            os.remove(old)
        except OSError:
            pass
    with open(LOG, 'a', encoding='utf-8') as f:
        f.write(f"{now.isoformat(timespec='seconds')} tools={len(tools)} ok={len(tools)-len(todo)} "
                f"da_aggiornare={len(todo)} doc={DOC}\n")
    print(f'update-check: tools={len(tools)} da_aggiornare={len(todo)} -> {DOC} / {REPORT}')


if __name__ == '__main__':
    main()
