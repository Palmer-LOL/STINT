"""Read a session catalogue and the optional IMSA replay and flag reports."""
import csv
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.request import urlopen
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
DAY = 86_400_000


def ms(value):
    if value == '-':
        return 0
    if not value:
        return None
    if not re.fullmatch(r'(?:\d+:){0,2}\d+(?:\.\d+)?', value):
        raise ValueError(f'Invalid timing value {value!r}')
    whole, _, fraction = value.partition('.')
    seconds = 0
    for part in whole.split(':'):
        seconds = seconds * 60 + int(part)
    return seconds * 1000 + int((fraction + '000')[:3])


def catalogue(path=HERE / 'sessions.json'):
    cfg = json.loads(path.read_text(encoding='utf-8'))
    sessions = cfg['sessions']
    for key, spec in sessions.items():
        info = spec['info']
        if (not re.fullmatch('[a-z0-9-]+', key) or key != info['id']
                or info['kind'] not in ('race', 'practice')):
            raise ValueError(f'Invalid session {key}')
        dt.date.fromisoformat(info['date'])
        if spec['files'] == 'sources.json':
            spec['files'] = json.loads((path.parent / 'sources.json').read_text())
        if 'archive' in spec:
            spec['files']['replay.zip'] = cfg['archives'][spec['archive']]
        for name in spec['files']:
            if not re.fullmatch(r'[a-z0-9_-]+\.(?:csv|zip|json|pdf)', name):
                raise ValueError(f'Invalid input filename {name}')
    return sessions


def prepare(folder, spec, fetch, verify, cache):
    """Opt-in historical downloads only. Never replace an existing input."""
    if fetch:
        folder.mkdir(parents=True, exist_ok=True)
    for name, item in spec['files'].items():
        path = folder / name
        if fetch and not path.exists():
            url = item['url']
            if not url.startswith('https://imsa.results.alkamelcloud.com/Results/'):
                raise ValueError('Expected an IMSA results archive URL')
            if url in cache:
                data = cache[url].read_bytes()
            else:
                with urlopen(url, timeout=90) as response:
                    data = response.read()
            if hashlib.sha256(data).hexdigest() != item['sha256']:
                raise ValueError(f'Download differs from catalogue: {url}')
            with path.open('xb') as f:
                f.write(data)
            cache[url] = path
        if not path.is_file():
            raise FileNotFoundError(path)
        if (verify or fetch) and hashlib.sha256(path.read_bytes()).hexdigest() != item['sha256']:
            raise ValueError(f'Unexpected checksum for {path}')


def rows(folder, name):
    with (folder / name).open(encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f, delimiter=';', skipinitialspace=True):
            yield {k: v.strip() for k, v in row.items() if k and v is not None}


def flags_pdf(path):
    # 2025 published the flag timeline as a table, without the RC message log.
    try:
        text = subprocess.check_output(['pdftotext', '-layout', str(path), '-'], text=True)
    except FileNotFoundError as exc:
        raise RuntimeError('Install Poppler (pdftotext) to import the flag report') from exc
    codes = {'GREEN FLAG': 'GF', 'FULL COURSE YELLOW': 'FCY',
             'RED FLAG': 'RED', 'CHEQUERED FLAG': 'FF'}
    flags = []
    for line in text.splitlines():
        match = re.match(r'^\s*([A-Z ]+?)\s+(\d+:\d+:\d+\.\d+)\s+([\d:.-]+)', line)
        if match:
            label, _, elapsed = match.groups()
            flags.append([ms(elapsed), codes[' '.join(label.split())]])
    if not flags or flags[0] != [0, 'GF'] or flags[-1][1] != 'FF':
        raise ValueError(f'Incomplete flags in {path}')
    return flags


def replay_records(folder, spec, start, cars):
    """Read selected timing loops or flag transitions without extracting the ZIP."""
    practice = spec['info']['kind'] == 'practice'
    date = dt.date.fromisoformat(spec['info']['date'])
    flags, loops = [], {}
    with ZipFile(folder / 'replay.zip') as z, z.open(spec['member']) as fp:
        lines = (line.decode('utf-8-sig').rstrip() for line in fp
                 if line.startswith(b'$F,' if practice else b'$L,'))
        for row in csv.reader(lines):
            if practice:
                state = row[5].strip()
                if not state:
                    continue
                flag = {'Green': 'GF', 'Finish': 'FF', 'Red': 'RED', 'Yellow': 'FCY'}[state]
                if not flags or flag != flags[-1][1]:
                    flags.append([ms(row[4]), flag])
            elif row[1] in cars and row[3] in ('PIP', 'POP'):
                day = dt.datetime.strptime(row[4], '%m/%d/%Y').date()
                t = (day - date).days * DAY + ms(row[5]) - start
                if t >= 0:
                    loops.setdefault(row[1], set()).add((t, row[3]))
    if practice and (not flags or flags[-1][1] != 'FF'):
        raise ValueError('No end flag in practice replay')
    return flags, loops
