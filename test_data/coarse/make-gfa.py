#!/usr/bin/env python3
"""Writes steps.R.gfa: 200 kb of reference in nodes of 500 bp, but for one of
30 bp, over four tiles of 65,536 bp, and haplotypes with changes of 1 kb or
more among changes of 500 bp and less. Segments state their length alone."""
import random

rng = random.Random(7)
reference = list(range(1, 401))
length = dict.fromkeys(reference, 500)
length[200] = 30
own = iter(range(1001, 2000))


def new(count, bp):
    nodes = [next(own) for _ in range(count)]
    length.update(dict.fromkeys(nodes, bp))
    return nodes


def walk(edits, first=1, last=400):
    """Reference `first` to `last` with each edit (from, to, instead) made, and
    ten changes under 1 kb, at nodes away from the edits and from each other."""
    steps, at = [], first
    small = {}
    while len(small) < 10:
        node = rng.randrange(first + 3, last - 3)
        if all(abs(node - n) > 2 for n in small) and all(node < a - 3 or node > b + 3 for a, b, _ in edits):
            small[node] = rng.choice(['skip', 'add'])
    edits = sorted(edits + [(n, n if kind == 'skip' else n - 1, [] if kind == 'skip' else new(1, 120))
                            for n, kind in small.items()])
    for start, end, instead in edits:
        steps += range(at, start)
        steps += instead
        at = end + 1
    return steps + list(range(at, last + 1))


walks = [
    # 20 kb of its own in nodes of 300 bp for 5 kb of reference
    ('SWAP', 1, walk([(60, 69, new(67, 300))])),
    # 3 kb left out, and 4 kb turned round
    ('TURN', 1, walk([(100, 105, []), (250, 257, [-n for n in range(257, 249, -1)])])),
    # two changes of 500 bp with 30 bp of reference between them, which are one
    ('NEAR', 1, walk([(199, 199, []), (201, 201, [])])),
    # 82.5 kb left out, past a whole tile
    ('JUMP', 1, walk([(140, 304, [])])),
    # a contig that starts and one that ends on the reference
    ('ENDS', 1, walk([(30, 29, new(5, 300))], last=170)),
    ('ENDS', 2, walk([(330, 341, new(2, 700))], first=210)),
    # own sequence of 1.4 kb across a tile's edge
    ('EDGE', 1, walk([(132, 131, new(2, 700))])),
]
print('H\tVN:Z:1.1')
for node, bp in sorted(length.items()):
    print(f'S\t{node}\t*\tLN:i:{bp}')
for sample, haplotype, steps in [('R', 0, reference), *walks]:
    bp = sum(length[abs(n)] for n in steps)
    text = ''.join(('>' if n > 0 else '<') + str(abs(n)) for n in steps)
    print(f'W\t{sample}\t{haplotype}\tc\t0\t{bp}\t{text}')
