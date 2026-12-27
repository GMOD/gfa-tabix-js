#!/usr/bin/env python3
"""state-nruns.py <coarse.gz> <n>: adds nRuns:i:<n> to the first line of a
coarse walk file, in place, and to its .idx. gfa-to-tabix 6.8.3 writes coarse
walk files without that tag, which docs/coarse-walks-format.md requires. The
header unit grows, so every offset in the tables and the directory moves with
it. Not needed once gfa-to-tabix states the tag itself."""
import gzip
import struct
import sys
import zlib

path, runs = sys.argv[1:]
data = open(path, 'rb').read()
index = [line.split('\t') for line in open(path + '.idx').read().splitlines()]


def unit(offset, length):
    return gzip.decompress(data[int(offset):int(offset) + int(length)]).decode()


def bgzf(text):
    out, body = b'', text.encode()
    for at in range(0, len(body), 65280):
        chunk = body[at:at + 65280]
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        packed = c.compress(chunk) + c.flush()
        out += b'\x1f\x8b\x08\x04\0\0\0\0\0\xff\x06\0BC\x02\0' + struct.pack('<H', len(packed) + 25)
        out += packed + struct.pack('<II', zlib.crc32(chunk), len(chunk))
    return out


def stated(line):
    assert line.startswith('#coarse-walks\t') and '\tnRuns:i:' not in line, line
    return line.replace('\twalks:Z:', f'\tnRuns:i:{runs}\twalks:Z:')


header = next(line for line in index if line[0] == '#header')
first, rest = unit(*header[1:]).split('\n', 1)
out = bgzf(stated(first) + '\n' + rest)
header[2] = str(len(out))
# the tables in file order, each after the units it lists
for line in sorted((l for l in index if l[0][0] != '#'), key=lambda l: int(l[1])):
    entries = [entry.split('\t') for entry in unit(*line[1:]).splitlines()]
    for entry in entries[1:]:
        offset, length = int(entry[6]), int(entry[7])
        entry[6] = str(len(out))
        out += data[offset:offset + length]
    table = bgzf(''.join('\t'.join(entry) + '\n' for entry in entries))
    end = int(line[1]) + int(line[2])
    line[1:] = [str(len(out)), str(len(table))]
    out += table
out += data[end:]
index[0] = (stated(first) + f'\tbytes:i:{len(out)}').split('\t')
open(path, 'wb').write(out)
open(path + '.idx', 'w').write(''.join('\t'.join(line) + '\n' for line in index))
