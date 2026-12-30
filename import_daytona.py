"""Normalize one or more Daytona sessions. Network access is opt-in."""
import argparse
import datetime as dt
import gzip
import json
from pathlib import Path
import re
from zoneinfo import ZoneInfo

from timing_files import DAY, HERE, catalogue, flags_pdf, ms, prepare, replay_records, rows


def check(ok, message):
    if not ok:
        raise ValueError(message)


def keyed(records):
    result = {}
    for r in records:
        n = r['NUMBER']
        check(re.fullmatch(r'[A-Za-z0-9-]+', n) and n not in result, f'Invalid or duplicate car {n!r}')
        result[n] = r
    return result


def driver(c, name):
    check(name, f"Missing driver on #{c['n']}")
    if name not in c['drivers']:
        c['drivers'].append(name)
    return c['drivers'].index(name)


def read_cards(folder, cars):
    start = None
    for r in rows(folder, 'lap.csv'):
        n = r['NUMBER']
        c = cars[n]
        laps = c['laps']
        check(r['CLASS'] == c['cls'], f'Wrong class on time card for #{n}')
        check(r['CROSSING_FINISH_LINE_IN_PIT'] in ('', 'B'), f'Unexpected pit marker for #{n}')
        t, duration = ms(r['ELAPSED']), ms(r['LAP_TIME'])
        check(len(laps) + 1 == int(r['LAP_NUMBER']) and duration and duration > 0
              and abs(t - (laps[-1][0] if laps else 0) - duration) <= 1,
              f'Invalid lap sequence or duration on #{n}, lap {r["LAP_NUMBER"]}')
        # A crossing's local time and elapsed time identify the actual start
        # even when the session ran late or the timestamps rolled past midnight.
        origin = (ms(r['HOUR']) - t) % DAY
        if start is None:
            start = origin
        check(min((origin-start) % DAY, (start-origin) % DAY) <= 1, f'Clock mismatch on #{n}')
        laps.append([t, duration, driver(c, r['DRIVER_NAME']),
                     *[ms(r[k]) or None for k in ('S1', 'S2', 'S3')],
                     int(bool(r['CROSSING_FINISH_LINE_IN_PIT']))])
    check(start is not None, 'No timed crossings')
    return start


def read_results(folder, spec):
    files = spec['files']
    practice = spec['info']['kind'] == 'practice'
    results = keyed(rows(folder, 'official.csv'))
    grid = {} if practice else keyed(rows(folder, 'grid.csv'))
    check(practice or results.keys() == grid.keys(), 'Grid and classification have different entries')
    extra = {}
    if 'results.json' in files:
        detail = json.loads((folder / 'results.json').read_text(encoding='utf-8-sig'))
        extra = {e['number']: e for e in detail['classification']}
        check(len(extra) == len(detail['classification']), 'Duplicate car in detailed results')
        check(extra.keys() == results.keys(), 'Inconsistent results files')
    cars = {}
    # Never seed a practice order or a driver's first appearance from final results.
    order = sorted(results, key=lambda n: (n.zfill(8), n)) if practice else grid
    for i, n in enumerate(order, 1):
        r = results[n]
        check(re.fullmatch(r'[a-zA-Z0-9 _-]+', r['CLASS']) and r['TEAM'] and r['VEHICLE'],
              f'Invalid class, team or vehicle on #{n}')
        if not practice:
            check(grid[n]['CLASS'] == r['CLASS'], f'Wrong class on #{n}')
        final = extra.get(n, {})
        dns = r.get('STATUS', '').lower() == 'not started'
        position = r.get('POS') or r.get('POSITION') or final.get('position')
        c = dict(n=n, cls=r['CLASS'], team=r['TEAM'], model=r['VEHICLE'],
                 grid=i if practice else int(grid[n]['POSITION']),
                 drivers=['Awaiting lap' if practice else grid[n]['STARTING_DRIVER']],
                 laps=[], pits=[], out=None, finish=int(position),
                 best=ms(r['TIME' if practice else 'FL_TIME']) or None)
        check(c['drivers'][0], f'Missing starting driver on #{n}')
        if not practice and 'stops.json' in files:
            # Only the pre-race grid may supply the entry list. Some listed
            # drivers never take the wheel. Keep lap and pit indexes separate.
            names = [v for k, v in grid[n].items() if re.fullmatch(r'DRIVER_\d+', k) and v]
            check(len(names) == len(set(names)), f'Ambiguous roster on #{n}')
            if names:
                c['roster'] = sorted(set(names + [c['drivers'][0]]))
        if dns:
            check(int(r['LAPS']) == 0, f'Nonstarter has laps on #{n}')
            c['status'] = 'dns'
        elif final.get('not_finished'):
            c['status'] = 'not-running'
        if final:
            check(int(final['position']) == c['finish'] and int(final['laps']) == int(r['LAPS']),
                  f'Classification mismatch on #{n}')
        cars[n] = c
    for field in ['finish', 'grid']:
        check(sorted(c[field] for c in cars.values()) == list(range(1, len(cars) + 1)),
              f'Invalid {field} order')
    start = read_cards(folder, cars)
    for n, c in cars.items():
        r, laps = results[n], c['laps']
        check(len(laps) == int(r['LAPS']), f'Wrong lap count on #{n}')
        if laps and not practice:
            # Post-race time penalties can change the result without moving a crossing.
            delta = ms(r['TOTAL_TIME']) - laps[-1][0]
            if abs(delta) > 1:
                check(delta > 0 and extra.get(n, {}).get('elapsed_time') == r['TOTAL_TIME'],
                      f'Unverified elapsed-time adjustment on #{n}')
                c['adjustment'] = delta
    return cars, start


def control_log(folder, cars, start):
    flags, messages = [], []
    for row in rows(folder, 'rc.csv'):
        t = ms(row['ELAPSED'])
        if row['REC_TYPE'] != 'RCMessage':
            if not flags:
                check(ms(row['TIME']) == start, 'Wrong control log start')
            flags.append([t, row['REC_TYPE']])
            continue
        text = ' '.join(row['MESSAGE'].split())
        ids = []
        for group in re.findall(r'\bCARS?\s+((?:#?\d+)(?:(?:\s*[,/&+]\s*|\s+AND\s+)#?\d+)*)', text.upper()):
            ids.extend(n for n in re.findall(r'\d+', group) if n in cars)
        if re.search('RETIRED', text, re.I):
            for n in ids:
                cars[n]['out'] = t
        messages.append([t, text, ids])
    return sorted(flags), sorted(messages)


def pit_cards(folder, cars, start):
    source = json.loads((folder / 'stops.json').read_text(encoding='utf-8-sig'))
    # An entry can span multiple groups. Keep 04 and 4 distinct and sort after merging.
    for group in source['pit_stop_analysis']:
        c = cars[group['number']]
        for p in group['pit_stops']:
            a = (ms(p['in_time']) - start) % DAY
            b = a + ms(p['pit_time'])
            check(b > a and (b + start) % DAY == ms(p['out_time']), f"Invalid stop on #{c['n']}")
            who = [driver(c, (p[k+'_driver_firstname'] + ' ' + p[k+'_driver_surname']).strip())
                   for k in ('in', 'out')]
            c['pits'].append([a, b, *who])
    for c in cars.values():
        c['pits'].sort()
        who = last = i = 0
        for a, b, before, after in c['pits']:
            check(a >= last and before == who, f"Inconsistent pit sequence on #{c['n']}")
            while i < len(c['laps']) and c['laps'][i][0] < b:
                check(c['laps'][i][2] == who, f"Wrong lap driver on #{c['n']}, lap {i + 1}")
                i += 1
            who, last = after, b
        check(all(l[2] == who for l in c['laps'][i:]), f"Wrong final driver on #{c['n']}")


def pit_loops(cars, loops, end, has_cards):
    for n, c in cars.items():
        pending = None
        last = c['pits'][-1][1] if c['pits'] else -1
        for t, kind in sorted(loops.get(n, [])):
            if t <= last or t > end:
                continue
            if kind == 'PIP':
                pending = t
            elif pending is not None:
                if not has_cards:
                    c['pits'].append([pending, t, 0, 0])
                pending = None
        # A retirement can leave an entry without an exit. Never fabricate one.
        if pending is not None and not any(l[0] > pending and not l[6] for l in c['laps']):
            who = c['pits'][-1][3] if c['pits'] else 0
            c['pits'].append([pending, None, who, None])


def normalize(folder, spec=None):
    if spec is None:
        spec = catalogue()['daytona-2026-race']
    info, files = spec['info'], spec['files']
    cars, start = read_results(folder, spec)
    practice = info['kind'] == 'practice'
    flags, rc, loops = [], [], {}
    if 'replay.zip' in files:
        flags, loops = replay_records(folder, spec, start, cars)
    if 'rc.csv' in files:
        flags, rc = control_log(folder, cars, start)
    elif 'flags.pdf' in files:
        flags = flags_pdf(folder / 'flags.pdf')
    check(flags and flags[-1][1] == 'FF' and all(a[0] <= b[0] for a, b in zip(flags, flags[1:])),
          'Missing checkered flag or unordered flag timeline')
    end = max([l[0] for c in cars.values() for l in c['laps']] + [t for t, _ in flags])
    if 'stops.json' in files:
        pit_cards(folder, cars, start)
    elif not practice:
        check(all(len(c['drivers']) == 1 for c in cars.values()),
              'Multiple race drivers require pit cards to confirm handovers')
    if not practice:
        pit_loops(cars, loops, end, 'stops.json' in files)
    for c in cars.values():
        check(all(a <= end and (b is None or b <= end) for a, b, *_ in c['pits']),
              f"Pit time outside session on #{c['n']}")
    origin = dt.datetime.fromisoformat(info['date']).replace(tzinfo=ZoneInfo('America/New_York'))
    origin = round((origin + dt.timedelta(milliseconds=start)).timestamp() * 1000)
    weather = []
    if 'weather.csv' in files:
        for r in rows(folder, 'weather.csv'):
            at = int(r['TIME_UTC_SECONDS']) * 1000 - origin
            if 0 <= at <= end:
                weather.append([at, round(float(r['AIR_TEMP']), 1), round(float(r['TRACK_TEMP']), 1)])
        check(weather, 'No weather observations overlap the session date')
    return dict(version=1, info=info, practice=practice, localStart=start, end=end,
                cars=list(cars.values()), flags=flags, rc=rc, weather=sorted(weather))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('folder', type=Path, help='Session inputs, or parent folder for --all')
    select = p.add_mutually_exclusive_group()
    select.add_argument('--session', help='Catalogue ID, e.g. daytona-2025-race')
    select.add_argument('--all', action='store_true')
    p.add_argument('--catalog', type=Path, default=HERE / 'sessions.json')
    p.add_argument('--output', '-o', type=Path, help='Snapshot file, or output directory for --all')
    p.add_argument('--verify', action='store_true', help='Check inputs against catalogue hashes')
    p.add_argument('--download', action='store_true', help='Fetch missing official archive files and verify hashes')
    args = p.parse_args()
    sessions = catalogue(args.catalog)
    key = args.session or 'daytona-2026-race'
    if not args.all and key not in sessions:
        p.error('Available sessions: ' + ', '.join(sessions))
    cache = {}
    for key in sessions if args.all else [key]:
        spec = sessions[key]
        folder = args.folder / key if args.all else args.folder
        prepare(folder, spec, args.download, args.verify, cache)
        race = normalize(folder, spec)
        filename = key + '.json.gz'
        if args.all:
            output = (args.output or HERE / 'dist') / filename
        elif args.session:
            output = args.output or HERE / 'dist' / filename
        else:
            # Keep the original command and filename for the 2026 regression suite.
            output = args.output or HERE / 'replay.json.gz'
        output.parent.mkdir(parents=True, exist_ok=True)
        data = json.dumps(race, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
        output.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
        print(key, len(race['cars']), 'entries,', sum(len(c['laps']) for c in race['cars']), 'laps,', output)


if __name__ == '__main__':
    main()
