"""Compile an offline, single-file race viewer. Uses only the standard library."""
from base64 import b64encode
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
def encode(name):
    return b64encode((HERE/name).read_bytes()).decode('ascii')

def build():
    fonts=''
    for name,weight,filename in [('Inter',400,'Inter_400Regular'),('Inter',700,'Inter_700Bold'),('DM',400,'DMMono_400Regular'),('Barlow',700,'BarlowCondensed_700Bold_Italic')]:
        style='italic' if name=='Barlow' else 'normal'
        woff=encode('fonts/'+filename+'.woff')
        fonts+=f"@font-face{{font-family:{name};font-style:{style};font-weight:{weight};src:url(data:font/woff;base64,{woff}) format('woff')}}\n"
    for license_file in sorted((HERE/'fonts').glob('*LICENSE.txt')):
        fonts+='/*'+license_file.read_text(encoding='utf8')+'*/\n'
    html=(HERE/'page.html').read_text(encoding='utf8').replace('/*FONTS*/',fonts)
    for anchor,src in [('CSS','style.css'),('ENGINE','engine.js'),('CAR','car.js'),('APP','app.js')]:
        html=html.replace('/*'+anchor+'*/',(HERE/src).read_text(encoding='utf8'))
    return html.replace('PAYLOAD',encode('replay.json.gz'))

if __name__=='__main__':
    path=Path(sys.argv[1]) if len(sys.argv)>1 else HERE/'Daytona-2026.html'
    path.write_text(build(),encoding='utf8')
    print('Built',path,path.stat().st_size,'bytes')
