"""Normalize 2026 Daytona exports. No network access. See README for the source list."""
import csv, datetime, json, re, sys, gzip, hashlib
from pathlib import Path

BASE = ('https://imsa.results.alkamelcloud.com/Results/26_2026/'
        '02_Daytona%20International%20Speedway/01_IMSA%20WeatherTech%20SportsCar%20Championship/'
        '202601241340_Race/')
FILES = {
    'grid.csv':'00_Starting%20Grids/02_Grid_Race_Official.CSV',
    'official.csv':'24_Hour%2024/03_Results_Race_Official.CSV',
    'lap.csv':'24_Hour%2024/23_Time%20Cards_Race.CSV',
    'rc.csv':'24_Hour%2024/25_FlagsAnalysisWithRCMessages_Race.CSV',
    'stops.json':'24_Hour%2024/20_Pit%20Stops%20Time%20Cards_Race.JSON',
    'weather.csv':'24_Hour%2024/26_Weather_Race.CSV'
}

def ms(value):
    if value == '-': return 0
    if not value: return None
    whole,_,frac=value.partition('.')
    total=0
    for n in whole.split(':'):
        total=total*60+int(n)
    return total*1000+int((frac+'000')[:3])

def normalize(folder):
    def rows(file):
        with (folder/file).open(encoding='utf-8-sig',newline='') as f:
            yield from csv.DictReader(f, delimiter=';',skipinitialspace=True)
    controls=list(rows('rc.csv'))
    start=ms(controls[0]['TIME'])
    cars={}
    for r in rows('grid.csv'):
        n=r['NUMBER']
        cars[n]=dict(n=n,cls=r['CLASS'],grid=int(r['POSITION']),team=r['TEAM'],model=r['CAR'],
                    drivers=[r['STARTING_DRIVER']],laps=[],pits=[],out=None)
    def driver(c,s):
        if s not in c['drivers']: c['drivers'].append(s)
        return c['drivers'].index(s)
    for r in rows('lap.csv'):
        c=cars[r['NUMBER']]
        laps=c['laps']
        t=ms(r['ELAPSED'])
        assert len(laps)+1==int(r['LAP_NUMBER'])
        assert abs(t-(laps[-1][0] if laps else 0)-ms(r['LAP_TIME']))<=1
        laps.append([t,ms(r['LAP_TIME']),driver(c,r['DRIVER_NAME']),
                     *[ms(r[k]) for k in ('S1','S2','S3')],
                     int(bool(r['CROSSING_FINISH_LINE_IN_PIT']))])
    for r in rows('official.csv'):
        c=cars[r['NUMBER']]
        c.update(team=r['TEAM'],model=r['VEHICLE'],finish=int(r['POSITION']),best=ms(r['FL_TIME']))
        assert len(c['laps'])==int(r['LAPS']) and c['cls']==r['CLASS']
        assert abs(c['laps'][-1][0]-ms(r['TOTAL_TIME']))<=1
    # The provider can split 04 and 4 into alternating groups. Keep the string IDs.
    for group in json.loads((folder/'stops.json').read_text(encoding='utf-8-sig'))['pit_stop_analysis']:
        c=cars[group['number']]
        for p in group['pit_stops']:
            a,b=[(ms(p[k])-start)%86400000 for k in ('in_time','out_time')]
            assert a<b and abs(b-a-ms(p['pit_time']))<=1
            who=[driver(c,p[k+'_driver_firstname']+' '+p[k+'_driver_surname']) for k in ('in','out')]
            c['pits'].append([a,b,*who])
    for c in cars.values():
        c['pits'].sort()
        assert all(a[1]<=b[0] for a,b in zip(c['pits'],c['pits'][1:]))
    flags,rc=[],[]
    for r in controls:
        t=ms(r['ELAPSED'])
        if r['REC_TYPE']!='RCMessage':
            flags.append([t,r['REC_TYPE']])
            continue
        m=' '.join(r['MESSAGE'].split())
        # Only tag explicit references, never turn, lap or penalty numbers.
        ids=[]
        for group in re.findall(r'\bCARS?\s+((?:#?\d+)(?:(?:\s*[,/&+]\s*|\s+AND\s+)#?\d+)*)',m.upper()):
            ids.extend(n for n in re.findall(r'\d+',group) if n in cars)
        for n in ids:
            if re.search('RETIRED',m,re.I): cars[n]['out']=t
        rc.append([t,m,ids])
    origin=int(datetime.datetime(2026,1,24,5,tzinfo=datetime.timezone.utc).timestamp())*1000+start
    weather=[[int(r['TIME_UTC_SECONDS'])*1000-origin,round(float(r['AIR_TEMP']),1),
              round(float(r['TRACK_TEMP']),1)] for r in rows('weather.csv')]
    end=max(c['laps'][-1][0] for c in cars.values())
    assert len(cars)==60 and sum(len(c['laps']) for c in cars.values())==36756
    assert sorted(c['finish'] for c in cars.values())==list(range(1,61))
    return dict(version=1,localStart=start,end=end,cars=list(cars.values()),
                flags=sorted(flags),rc=sorted(rc),weather=sorted(weather))

if __name__=='__main__':
    here=Path(__file__).resolve().parent
    folder=Path(sys.argv[1])
    race=normalize(folder)
    data=json.dumps(race,separators=(',',':'),ensure_ascii=False).encode()
    (here/'replay.json.gz').write_bytes(gzip.compress(data,compresslevel=9,mtime=0))
    sources={k:dict(url=BASE+v,sha256=hashlib.sha256((folder/k).read_bytes()).hexdigest()) for k,v in FILES.items()}
    (here/'sources.json').write_text(json.dumps(sources,indent=2)+'\n')
    print('Imported',len(race['cars']),'entries,',len(race['rc']),'messages.')
