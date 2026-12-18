#!/usr/bin/env python3
# Prints, as JSON, the events rows gfa-to-tabix's scripts/check-events.py
# computes from a walk file alone: the header line and, per sequence in the
# walk file's order, its length, its cover rows and its event rows, coarse
# then fine, each unit's rows in the order the checker gives them, and
# every event row in row order: start, end, then bytes.
# Usage: expected.py CHECK-EVENTS.py WALKS.walks.gz
import importlib.util
import json
import sys

spec = importlib.util.spec_from_file_location('check_events', sys.argv[1])
check = importlib.util.module_from_spec(spec)
sys.modules['check_events'] = check
spec.loader.exec_module(check)


def haps(column):
    if column == '.':
        return [], []
    pairs = [item.split('*') for item in column.split(',')]
    return [int(p[0]) for p in pairs], [int(p[1]) if len(p) > 1 else 1 for p in pairs]


def row(line):
    f = line.split('\t')
    if f[3] == 'cover':
        return {'start': int(f[1]), 'end': int(f[2]), 'haps': haps(f[4])[0]}
    h, k = haps(f[10])
    return {'start': int(f[1]), 'end': int(f[2]), 'leavePos': int(f[4]), 'leaveStrand': f[5],
            'rejoinPos': int(f[6]), 'rejoinStrand': f[7], 'ownBp': int(f[8]), 'missingBp': int(f[9]),
            'haps': h, 'times': k}


header, result = check.expected(sys.argv[2], 1)
sequences = []
for seq, length, units in result:
    kinds = {kind: rows for kind, rows in units}
    sequences.append({
        'refName': seq,
        'length': length,
        'units': [kind for kind, _ in units],
        'cover': [row(r) for r in kinds['coarse'] if r.split('\t')[3] == 'cover'],
        'coarse': [row(r) for r in kinds['coarse'] if r.split('\t')[3] == 'event'],
        'fine': [row(r) for r in kinds.get('fine', [])],
        'all': [row(r) for r in sorted(
            (r for rows in kinds.values() for r in rows if r.split('\t')[3] == 'event'),
            key=lambda r: (int(r.split('\t')[1]), int(r.split('\t')[2]), r.encode()))],
    })
print(json.dumps({'header': header, 'sequences': sequences}, indent=1))
