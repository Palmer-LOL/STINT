"""Compile an offline, single-file race viewer. Uses only the standard library."""
from base64 import b64encode
from pathlib import Path
import argparse
import gzip
import html as markup
import json
import re

HERE=Path(__file__).resolve().parent
def encode(name):
    return b64encode((HERE/name).read_bytes()).decode('ascii')

def archives(snapshots):
    seen = set()
    for path in snapshots:
        raw = path.read_bytes()
        data = json.loads(gzip.decompress(raw))
        info = data.get('info')
        if info is None:
            # Compatibility for the original single-session 2026 file.
            sessions = json.loads((HERE / 'sessions.json').read_text(encoding='utf8'))
            info = sessions['sessions']['daytona-2026-race']['info']
        key = info['id']
        if not re.fullmatch('[a-z0-9-]+', key) or key in seen:
            raise ValueError(f'Invalid or duplicate session ID {key}')
        seen.add(key)
        attrs = markup.escape(json.dumps(info, ensure_ascii=False))
        yield (f'<script type="application/octet-stream" data-info="{attrs}" '
               f'class="snapshot">{b64encode(raw).decode("ascii")}</script>')


def build(broadcast=False, snapshots=None):
    fonts=''
    for name,weight,filename in [('Inter',400,'Inter_400Regular'),('Inter',700,'Inter_700Bold'),('DM',400,'DMMono_400Regular'),('Barlow',700,'BarlowCondensed_700Bold_Italic')]:
        style='italic' if name=='Barlow' else 'normal'
        woff=encode('fonts/'+filename+'.woff')
        fonts+=f"@font-face{{font-family:{name};font-style:{style};font-weight:{weight};src:url(data:font/woff;base64,{woff}) format('woff')}}\n"
    for license_file in sorted((HERE/'fonts').glob('*LICENSE.txt')):
        fonts+='/*'+license_file.read_text(encoding='utf8')+'*/\n'
    html=(HERE/'page.html').read_text(encoding='utf8').replace('/*FONTS*/',fonts)
    html=html.replace('START_MODE','broadcast' if broadcast else 'replay')
    resources = [('CSS','style.css'), ('ENGINE','engine.js'), ('EVENTS','events.js'),
                 ('DAYTONA','daytona.js'), ('BROADCAST','broadcast.js'), ('RECOVERY','recovery.js'), ('CAR','car.js'),
                 ('COMPANION','companion.js'), ('APP','app.js')]
    for anchor,src in resources:
        html=html.replace('/*'+anchor+'*/',(HERE/src).read_text(encoding='utf8'))
    return html.replace('<!--ARCHIVES-->', '\n'.join(archives(snapshots or [HERE / 'replay.json.gz'])))

if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--broadcast', action='store_true', help='Open on the delayed simulator')
    parser.add_argument('--snapshots', nargs='+', type=Path,
                        help='One or more session archives, in menu order. Put output before this option.')
    parser.add_argument('output', nargs='?', type=Path)
    args = parser.parse_args()
    path = args.output or (HERE / 'STINT-Daytona.html' if args.snapshots else HERE/('STINT-Broadcast-2026.html' if args.broadcast else 'Daytona-2026.html'))
    path.write_text(build(args.broadcast, args.snapshots),encoding='utf8')
    print('Built',path,path.stat().st_size,'bytes')
