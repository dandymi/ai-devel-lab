#!/usr/bin/env python3
"""update-check.py — report settimanale delle versioni dei tool del lab (SOLO REPORT).

Confronta lo stato locale con le origini (apt, registry Docker, npm, GitHub Releases,
hermes update --check) e scrive /opt/arch/maintenance/update-report.md.
Non applica nessun aggiornamento: nessun pull/build/restart.
Cron (utente agent): 30 5 * * 1 — log /opt/arch/maintenance/update-check.log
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
REPORT = os.path.join(MAINT, 'update-report.md')
ARCHIVE = os.path.join(MAINT, 'reports')
LOG = os.path.join(MAINT, 'update-check.log')
GH_TOKEN_FILE = '/opt/arch/secrets/github_token'
KEEP_REPORTS = 12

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


def run(cmd, timeout=30):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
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
        return None  # immagine assente in locale
    return {l.split('@', 1)[1].strip() for l in out.splitlines() if '@' in l}


_remote_cache = {}


def hub_digest(img):
    """Digest di un'immagine Docker Hub via API pubblica (evita il pull rate limit di registry-1)."""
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
        return img, '-', '?', rem[5:]
    if loc is None:
        return img, '-', 'n/d', 'non presente in locale'
    if not loc:
        return img, '-', '?', 'RepoDigests locali assenti'
    if rem in loc:
        return img, rem[7:19], 'ok', ''
    local_short = sorted(loc)[0][7:19]
    return img, local_short, 'AGGIORNABILE', f'remoto {rem[7:19]}'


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


def installed_npm(container):
    rc, out, _ = run(['docker', 'exec', container, 'sh', '-c',
                      'npm ls -g --depth=0 --json 2>/dev/null'], 25)
    if rc != 0 or not out:
        return {}
    try:
        deps = json.loads(out).get('dependencies', {})
        return {k: v.get('version', '?') for k, v in deps.items()}
    except Exception:  # noqa: BLE001
        return {}


_npm_cache = {}


def npm_latest(pkg):
    if pkg in _npm_cache:
        return _npm_cache[pkg]
    url = 'https://registry.npmjs.org/' + urllib.parse.quote(pkg, safe='') + '/latest'
    d = http_json(url, 15)
    _npm_cache[pkg] = (d or {}).get('version') or 'ERR'
    return _npm_cache[pkg]


def main():
    now = datetime.now().astimezone()
    lines = []
    todo = {'img': 0, 'base': 0, 'npm': 0, 'tool': 0, 'apt': 0}

    lines.append('# Report aggiornamenti lab — ' + now.strftime('%Y-%m-%d %H:%M %Z'))
    lines.append('')
    lines.append('Solo report: nessun aggiornamento applicato. Generato da `/opt/arch/maintenance/update-check.py`.')
    lines.append('')

    # ---- 1. Host OS ----
    rc, out, _ = run(['apt', 'list', '--upgradable'], 40)
    env = dict(os.environ, LC_ALL='C')
    try:
        p = subprocess.run(['apt', 'list', '--upgradable'], capture_output=True, text=True, timeout=40, env=env)
        out = p.stdout
    except Exception:  # noqa: BLE001
        out = ''
    apt_pkgs = [l.strip() for l in out.splitlines() if '/' in l and 'Listing' not in l]
    reboot = os.path.exists('/var/run/reboot-required')
    reboot_pkgs = ''
    if os.path.exists('/var/run/reboot-required.pkgs'):
        reboot_pkgs = ', '.join(sorted(set(open('/var/run/reboot-required.pkgs', encoding='utf-8').read().split())))
    ua = False
    try:
        ua = 'Unattended-Upgrade "1"' in open('/etc/apt/apt.conf.d/20auto-upgrades', encoding='utf-8').read()
    except OSError:
        pass
    lines.append('## Host (Ubuntu)')
    lines.append(f'- Aggiornamenti apt disponibili: **{len(apt_pkgs)}**' +
                 (' (sicurezza automatici: attivi)' if ua else ' (unattended-upgrades non attivo)'))
    for l in apt_pkgs[:25]:
        lines.append('  - `' + l + '`')
    if len(apt_pkgs) > 25:
        lines.append(f'  - … altri {len(apt_pkgs) - 25}')
    lines.append(f'- Reboot richiesto: {"SÌ" + (" (" + reboot_pkgs + ")" if reboot_pkgs else "") if reboot else "no"}')
    lines.append('')
    todo['apt'] = len(apt_pkgs)

    # ---- 2. Immagini container remote ----
    rc, out, _ = run(['docker', 'ps', '--format', '{{.Image}}'], 15)
    images = sorted({i for i in out.splitlines() if i and not i.endswith(':local')})
    with ThreadPoolExecutor(max_workers=6) as ex:
        img_res = list(ex.map(check_image, images))
    lines.append('## Immagini container (digest locale vs remoto)')
    lines.append('| Immagine | Locale | Stato | Note |')
    lines.append('|---|---|---|---|')
    for img, loc, st, note in img_res:
        if st == 'AGGIORNABILE':
            todo['img'] += 1
        lines.append(f'| `{img}` | `{loc}` | {st} | {note} |')
    lines.append('')

    # ---- 3. Basi dei build locali (FROM) ----
    bases = parse_dockerfile_bases()
    with ThreadPoolExecutor(max_workers=6) as ex:
        base_res = list(ex.map(check_image, bases))
    lines.append('## Basi immagini dei build locali (Dockerfile)')
    present = [r for r in base_res if r[2] != 'n/d']
    missing = [r[0] for r in base_res if r[2] == 'n/d']
    if present:
        lines.append('| Base | Locale | Stato | Note |')
        lines.append('|---|---|---|---|')
        for img, loc, st, note in present:
            if st == 'AGGIORNABILE':
                todo['base'] += 1
            lines.append(f'| `{img}` | `{loc}` | {st} | {note} |')
    if missing:
        lines.append('- Basi non presenti in locale (confronto al prossimo rebuild con `--pull`/`--no-cache`): '
                     + ', '.join(f'`{x}`' for x in missing))
    if not present and not missing:
        lines.append('- nessuna base remota nei Dockerfile')
    lines.append('')

    # ---- 4. Pacchetti npm nei container dei build locali ----
    lines.append('## Pacchetti npm nei container (build locali)')
    lines.append('| Container | Pacchetto | Installato | Ultimo | Stato |')
    lines.append('|---|---|---|---|---|')
    for container, pkgs in NPM_PACKAGES.items():
        inst = installed_npm(container)
        if not inst:
            lines.append(f'| `{container}` | — | — | — | container non attivo / npm assente |')
            continue
        for pkg in pkgs:
            cur = inst.get(pkg, '(assente)')
            latest = npm_latest(pkg)
            st = 'ok' if cur == latest else ('AGGIORNABILE' if cur != '(assente)' and latest != 'ERR' else '?')
            if st == 'AGGIORNABILE':
                todo['npm'] += 1
            lines.append(f'| `{container}` | `{pkg}` | {cur} | {latest} | {st} |')
    # hermes-web-ui: pin nel Dockerfile
    try:
        dtxt = open('/opt/arch/agents/Dockerfile', encoding='utf-8').read()
        m = re.search(r'hermes-web-ui@([0-9][^\s\\]*)', dtxt)
        if m:
            pin = m.group(1)
            latest = npm_latest('hermes-web-ui')
            st = 'ok' if pin == latest else 'AGGIORNABILE'
            if st == 'AGGIORNABILE':
                todo['tool'] += 1
            lines.append(f'| `hermes` | `hermes-web-ui` (pin Dockerfile) | {pin} | {latest} | {st} — rebuild `hermes` |')
    except OSError:
        pass
    lines.append('')

    # ---- 5. Tool con canale proprio ----
    lines.append('## Tool con canale proprio')
    lines.append('')
    # opencode
    rc, out, _ = run(['docker', 'exec', 'agent-opencode', 'sh', '-c', 'opencode --version 2>&1 | head -1'], 20)
    cur = ''
    m = re.search(r'([0-9]+\.[0-9]+[0-9.]*)', out)
    if m:
        cur = m.group(1)
    rel = http_json('https://api.github.com/repos/anomalyco/opencode/releases/latest')
    latest = ((rel or {}).get('tag_name') or '').lstrip('v') or 'ERR'
    if cur and latest != 'ERR':
        st = 'ok' if ver_tuple(cur) >= ver_tuple(latest) else 'AGGIORNABILE'
        if st == 'AGGIORNABILE':
            todo['tool'] += 1
        lines.append(f'- **opencode** (container `agent-opencode`): installato `{cur}`, ultima release `{latest}` → **{st}**'
                     ' (pin `ARG OPENCODE_VERSION` in `agents/Dockerfile.opencode` + rebuild).')
    else:
        lines.append(f'- **opencode**: versione locale `{cur or "?"}`, ultima `{latest}` (controllo incompleto).')
    # hermes
    rc, out, _ = run(['docker', 'exec', 'hermes', 'sh', '-c', 'timeout 40 hermes --version 2>&1 | head -1'], 45)
    hermes_ver = out.splitlines()[0] if out else ''
    rc, chk, _ = run(['docker', 'exec', 'hermes', 'sh', '-c', 'timeout 60 hermes update --check 2>&1'], 70)
    chk_lines = [l.strip() for l in chk.splitlines() if l.strip()]
    summary = chk_lines[-1] if chk_lines else '(nessun output)'
    if 'Up to date' in chk:
        hst = 'ok'
    elif re.search(r'update available|nuova versione|new version', chk, re.I):
        hst = 'AGGIORNABILE'
        todo['tool'] += 1
    else:
        hst = 'da verificare'
    lines.append(f'- **Hermes**: `{hermes_ver or "?"}` — check: {summary} → **{hst}**')
    if 'unfinished' in chk:
        lines.append('  - ⚠️ residuo `hermes update` non concluso (lock/unfinished): eseguire `hermes update` da shell e verificare.')
    # multica CLI
    rc, out, _ = run(['sh', '-c', 'multica --version 2>/dev/null | head -1'], 10)
    lines.append(f'- **Multica CLI** (host): `{out or "non installata"}` — canale di release non mappato automaticamente (verifica manuale).')
    lines.append('')

    # ---- Riepilogo + scrittura ----
    counts = (f"apt={todo['apt']}, immagini={todo['img']}, basi={todo['base']}, "
              f"npm={todo['npm']}, tool={todo['tool']}")
    tot = todo['apt'] + todo['img'] + todo['base'] + todo['npm'] + todo['tool']
    header = [f'**Riepilogo:** {tot} aggiornamenti disponibili — {counts}' +
              (' — **reboot richiesto**' if reboot else ''), '']
    lines[4:4] = header
    text = '\n'.join(lines) + '\n'
    os.makedirs(MAINT, exist_ok=True)
    os.makedirs(ARCHIVE, exist_ok=True)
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
        f.write(f'{now.isoformat(timespec="seconds")} report={REPORT} {counts}\n')
    print(f'update-check: {counts} -> {REPORT}')


if __name__ == '__main__':
    main()
