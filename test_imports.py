"""Compare the pinned Daytona imports with their local source records.

Usage: python3 test_imports.py raw dist
"""
from collections import Counter
from decimal import Decimal
import csv
import gzip
import json
from pathlib import Path
import sys

from import_daytona import keyed, normalize
from timing_files import DAY, catalogue, prepare

# Reference values belong in tests. The importer derives its totals from the inputs.
# Entries, laps, completed pit visits, open visits, handovers, explicit retirements,
# non-running results, full course yellows, entries with no laps.
EXPECTED = {
    'daytona-2025-race': (61, 37885, 1622, 12, 620, 0, 21, 14, 0),
    'daytona-2026-race': (60, 36756, 1525, 0, 631, 11, 0, 9, 0),
    'roar-2025-vp-1': (33, 759, 2, 1, 0, 0, 3, 0, 1),
    'roar-2025-vp-2': (33, 630, 3, 2, 0, 0, 0, 2, 0),
}
for i, (laps, idle) in enumerate([(1311, 1), (2520, 1), (2114, 0), (1370, 0),
                                   (3004, 0), (619, 18), (649, 41)], 1):
    EXPECTED[f'roar-2025-session-{i}'] = (61, laps, 0, 0, 0, 0, 0, int(i == 3), idle)


def millis(s):
    if not s or s == '-':
        return None
    return int(1000 * sum(Decimal(v) * 60**i for i, v in enumerate(reversed(s.split(':')))))


def records(file):
    with file.open(encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f, delimiter=';', skipinitialspace=True):
            yield {k: v.strip() for k, v in row.items() if k and v is not None}


def check_archive(key, src, dist):
    x = json.loads(gzip.decompress((dist / (key + '.json.gz')).read_bytes()))
    spec = catalogue()[key]
    prepare(src, spec, False, True, {})
    assert x['info']['id'] == key and x == normalize(src, spec)
    cars = {c['n']: c for c in x['cars']}
    stops = [p for c in cars.values() for p in c['pits']]
    closed = [p for p in stops if p[1] is not None]
    totals = (len(cars), sum(len(c['laps']) for c in cars.values()), len(closed),
              len(stops) - len(closed), sum(a != b for _, _, a, b in closed),
              sum(c['out'] is not None for c in cars.values()),
              sum(c.get('status') == 'not-running' for c in cars.values()),
              sum(f == 'FCY' for _, f in x['flags']), sum(not c['laps'] for c in cars.values()))
    assert totals == EXPECTED[key], (key, totals)
    for i, r in enumerate(records(src / 'official.csv'), 1):
        c = cars[r['NUMBER']]
        assert c['finish'] == i and len(c['laps']) == int(r['LAPS'])
        assert c['best'] == millis(r['TIME' if x['practice'] else 'FL_TIME'])
        if r.get('STATUS') == 'Not started':
            assert c.get('status') == 'dns' and not c['laps']
        elif not x['practice']:
            assert abs(c['laps'][-1][0] + c.get('adjustment', 0) - millis(r['TOTAL_TIME'])) <= 1
    if not x['practice']:
        for r in records(src / 'grid.csv'):
            c = cars[r['NUMBER']]
            assert (c['grid'], c['drivers'][0]) == (int(r['POSITION']), r['STARTING_DRIVER'])
            if 'stops.json' in spec['files']:
                expected = {v for k, v in r.items() if k.startswith('DRIVER_') and v}
                assert c['roster'] == sorted(expected | {r['STARTING_DRIVER']})
    for r in records(src / 'lap.csv'):
        c = cars[r['NUMBER']]
        lap = c['laps'][int(r['LAP_NUMBER']) - 1]
        assert (lap[0], lap[1], c['drivers'][lap[2]]) == (
            millis(r['ELAPSED']), millis(r['LAP_TIME']), r['DRIVER_NAME'])
        assert lap[3:6] == [millis(r[k]) or None for k in ('S1', 'S2', 'S3')]
        assert lap[6] == (r['CROSSING_FINISH_LINE_IN_PIT'] == 'B')
    if 'stops.json' in spec['files']:
        cards = json.loads((src / 'stops.json').read_text(encoding='utf-8-sig'))['pit_stop_analysis']
        timed = Counter((c['n'], (a + x['localStart']) % DAY, b-a, c['drivers'][p], c['drivers'][q])
                        for c in cars.values() for a, b, p, q in c['pits'] if b is not None)
        assert timed == Counter((group['number'], millis(p['in_time']), millis(p['pit_time']),
                                 (p['in_driver_firstname'] + ' ' + p['in_driver_surname']).strip(),
                                 (p['out_driver_firstname'] + ' ' + p['out_driver_surname']).strip())
                                for group in cards for p in group['pit_stops'])
    if 'results.json' in spec['files']:
        detail = json.loads((src / 'results.json').read_text(encoding='utf-8-sig'))['classification']
        for row in detail:
            c = cars[row['number']]
            if c.get('status') != 'dns':
                assert (c.get('status') == 'not-running') == row['not_finished']
    if key == 'daytona-2025-race':
        assert x['localStart'] == 49228229 and cars['75']['finish'] == 60
        assert len(cars['75']['laps']) == 150 and cars['75']['pits'][-1][1] is None
        assert sum(int(row['pit_stops']) for row in detail) == 1628
    if key.startswith('roar-2025-vp'):
        assert {n: c['adjustment'] for n, c in cars.items() if c.get('adjustment')} == (
            {'31': 10000, '54': 20000} if key.endswith('1') else {'8': 10000, '80': 10000})
    print('PASS', key, totals[1], 'lap cards, grid and results' if not x['practice'] else 'practice lap cards and results')


if __name__ == '__main__':
    raw, dist = map(Path, sys.argv[1:])
    for key in EXPECTED:
        check_archive(key, raw / key, dist)
    try:
        keyed([{'NUMBER': '04'}, {'NUMBER': '04'}])
    except ValueError:
        pass
    else:
        raise AssertionError('Accepted duplicate entry')
