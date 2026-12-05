// Holds departures' own bases to their contigs: for each departure of at
// least --min-bp over the region by the haplotypes asked for, its own bases
// read off getGraphForRange's tables with sequences (departureBases) against
// its contig's bases from hapStart for ownBp, and against the same stretch
// planted at +1, -1, +37 and +ownBp, which must all differ. Contig bases come
// from --bases, a JSON lines file of { name, start, end, bases } with `name`
// the walk's sample#haplotype#contig; a stretch it does not cover is listed
// in --needed as { name, start, end }, from one base before hapStart to the
// end of the +ownBp plant, for a fetcher to fill.
//
//   node scripts/departure-bases.ts <walks.gz or URL>
//     --at <sequence>:<start>-<end> [--haplotypes <sample#hap>,...]
//     --bases <bases.jsonl> --out <rows.tsv> [--unread <unread.tsv>]
//     [--needed <needed.jsonl>] [--min-bp 500] [--window 20000]
//     [--unabridged false|auto|true|<sample#hap>,...]
//
// The TSV has a row per departure and shift: name, hapStart, ownBp, whether
// a step is reversed, shift, bases compared, bases equal and the verdict,
// `same` or `differs`, or `no contig bases`. --unread lists the departures
// whose bases the cut cannot state, with why; --unabridged chooses the
// abridged walks read in full, none by default, and true reads every one, so
// none is a placeholder. Exits 1 where a departure
// differs at shift 0 or is the same at a planted shift, or a window's read
// gives a departure other bases than another window's.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

import { LocalFile, RemoteFile } from 'generic-filehandle2'

import { WalkFile, readUnabridged, sameBases } from '../src/index.ts'
import { UNREAD_BASES, departureBasesRead } from '../src/departureBases.ts'
import { leavesOrRejoinsOn } from '../src/walkDeparture.ts'
import { panSNHaplotypeOrSample } from '../src/util.ts'

import type { UnreadBases } from '../src/departureBases.ts'

const flag = (name: string) => {
  const at = process.argv.indexOf(`--${name}`)
  return at < 0 ? undefined : process.argv[at + 1]
}
const location = process.argv[2] ?? ''
const [, sequence = '', regionStart = '', regionEnd = ''] =
  /^(.*):(\d+)-(\d+)$/.exec((flag('at') ?? '').replaceAll(/[_,]/g, '')) ?? []
const region = { start: Number(regionStart), end: Number(regionEnd) }
const haplotypes = flag('haplotypes')?.split(',').filter(Boolean)
const minBp = Number(flag('min-bp') ?? 500)
const windowBp = Number(flag('window') ?? 20_000)
const basesPath = flag('bases') ?? ''
const outPath = flag('out') ?? ''
const unreadPath = flag('unread')
const neededPath = flag('needed')
const unabridged = readUnabridged(flag('unabridged') ?? 'false')

const open = (url: string) =>
  /^https?:/.test(url) ? new RemoteFile(url) : new LocalFile(url)
const reader = new WalkFile({
  walksFilehandle: open(location),
  idxFilehandle: open(location.replace(/(?=$|[?#])/, '.idx')),
})

interface Stretch {
  name: string
  start: number
  end: number
  bases: string
}
const isStretch = (value: unknown): value is Stretch =>
  typeof value === 'object' &&
  value !== null &&
  'name' in value &&
  typeof value.name === 'string' &&
  'start' in value &&
  typeof value.start === 'number' &&
  'end' in value &&
  typeof value.end === 'number' &&
  'bases' in value &&
  typeof value.bases === 'string' &&
  value.bases.length === value.end - value.start
const stretches = new Map<string, Stretch[]>()
const lines =
  basesPath !== '' && existsSync(basesPath)
    ? readFileSync(basesPath, 'utf8').split('\n')
    : []
for (const line of lines) {
  const value: unknown = line.trim() === '' ? undefined : JSON.parse(line)
  if (isStretch(value)) {
    const held = stretches.get(value.name) ?? []
    held.push(value)
    stretches.set(value.name, held)
  } else if (value !== undefined) {
    throw new Error(`not a stretch of contig bases: ${line.slice(0, 200)}`)
  }
}
function contigBases(name: string, start: number, end: number) {
  const held = stretches.get(name)?.find(s => s.start <= start && s.end >= end)
  return held?.bases.slice(start - held.start, end - held.start)
}

type Found = {
  name: string
  hapStart: number
  ownBp: number
  reversedStep: boolean
} & ({ bases: string } | { unread: UnreadBases })

const refName =
  (await reader.getSequenceName(
    (await reader.getHeader()).references[0] ?? '',
    sequence,
  )) ?? sequence
const reference = panSNHaplotypeOrSample(refName)
const found = new Map<string, Found>()
const conflicts: string[] = []
const failedWindows: string[] = []
for (let start = region.start; start < region.end; start += windowBp) {
  const end = Math.min(region.end, start + windowBp)
  try {
    const { tables, sequences = new Map<number, string>() } =
      await reader.getGraphForRange(sequence, start, end, {
        haplotypes,
        sequences: true,
        unabridged,
      })
    const d = tables.departures
    d.names.forEach((name, k) => {
      const ends = {
        ownBp: d.ownBp[k]!,
        leavePos: d.leavePos[k]!,
        leaveReversed: d.leaveReversed[k] === 1,
        rejoinPos: d.rejoinPos[k]!,
        rejoinReversed: d.rejoinReversed[k] === 1,
      }
      if (
        ends.ownBp >= minBp &&
        panSNHaplotypeOrSample(name) !== reference &&
        leavesOrRejoinsOn(ends, region)
      ) {
        const key = [
          name,
          d.hapStarts[k],
          ends.ownBp,
          ends.leavePos,
          ends.rejoinPos,
        ].join('\t')
        const read = departureBasesRead(tables, sequences, k)
        const row: Found = {
          name,
          hapStart: d.hapStarts[k]!,
          ownBp: ends.ownBp,
          reversedStep: d.reversed
            .subarray(d.offsets[k], d.offsets[k + 1])
            .includes(1),
          ...read,
        }
        const held = found.get(key)
        if (
          held &&
          'bases' in held &&
          'bases' in row &&
          held.bases !== row.bases
        ) {
          conflicts.push(key)
        }
        if (held === undefined || ('unread' in held && 'bases' in row)) {
          found.set(key, row)
        }
      }
    })
  } catch (error) {
    failedWindows.push(
      `${sequence}:${start}-${end} ${String(error).slice(0, 200)}`,
    )
  }
}

const SHIFTS = (ownBp: number) => [0, 1, -1, 37, ownBp]
const rows = [
  'name\thapStart\townBp\treversedStep\tshift\tcompared\tequal\tverdict',
]
const needed: Omit<Stretch, 'bases'>[] = []
const unread = new Map<UnreadBases, Found[]>(
  UNREAD_BASES.map(reason => [reason, []]),
)
let wrong = 0
for (const f of found.values()) {
  if ('unread' in f) {
    unread.get(f.unread)?.push(f)
  } else {
    const own = f.bases
    let missing = false
    for (const shift of SHIFTS(f.ownBp)) {
      const at = f.hapStart + shift
      const contig = at < 0 ? undefined : contigBases(f.name, at, at + f.ownBp)
      const same = contig !== undefined && sameBases(own, contig)
      const equal =
        contig === undefined
          ? 0
          : Array.from(contig).filter(
              (base, i) => base.toUpperCase() === own[i]?.toUpperCase(),
            ).length
      const verdict =
        contig === undefined ? 'no contig bases' : same ? 'same' : 'differs'
      missing ||= contig === undefined
      wrong += contig !== undefined && same !== (shift === 0) ? 1 : 0
      rows.push(
        [
          f.name,
          f.hapStart,
          f.ownBp,
          f.reversedStep ? 'yes' : 'no',
          shift,
          contig?.length ?? 0,
          equal,
          verdict,
        ].join('\t'),
      )
    }
    if (missing) {
      needed.push({
        name: f.name,
        start: Math.max(0, f.hapStart - 1),
        end: f.hapStart + 2 * f.ownBp,
      })
    }
  }
}
writeFileSync(outPath, `${rows.join('\n')}\n`)
if (neededPath !== undefined) {
  writeFileSync(neededPath, needed.map(n => `${JSON.stringify(n)}\n`).join(''))
}
if (unreadPath !== undefined) {
  writeFileSync(
    unreadPath,
    ['reason\tname\thapStart\townBp']
      .concat(
        [...unread].flatMap(([reason, fs]) =>
          fs.map(f => [reason, f.name, f.hapStart, f.ownBp].join('\t')),
        ),
      )
      .join('\n') + '\n',
  )
}
const checkable = [...found.values()].filter(f => 'bases' in f)
const print = (line: string) => {
  process.stdout.write(`${line}\n`)
}
print(
  `${location} ${refName}:${region.start}-${region.end}: ${found.size} departures of at least ${minBp} bp by ${new Set([...found.values()].map(f => panSNHaplotypeOrSample(f.name))).size} haplotypes; ${checkable.length} checkable by ${new Set(checkable.map(f => panSNHaplotypeOrSample(f.name))).size} haplotypes, ${checkable.filter(f => f.reversedStep).length} with a reversed step; ${needed.length} lack contig bases`,
)
print(
  `not checkable: ${found.size - checkable.length}: ${[...unread].map(([reason, fs]) => `${reason} ${fs.length}`).join(', ')}`,
)
print(`verdicts against the rule (differs at 0 or same at a plant): ${wrong}`)
for (const line of [
  ...failedWindows.map(w => `WINDOW FAILED ${w}`),
  ...conflicts.map(c => `CONFLICT ${c}`),
]) {
  print(line)
}
process.exitCode = wrong > 0 || conflicts.length > 0 ? 1 : 0
