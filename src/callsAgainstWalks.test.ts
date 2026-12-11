import { readFileSync } from 'node:fs'

import { LocalFile } from 'generic-filehandle2'

import { HollowWalkFile, gfaCrossings } from './testing.ts'
import { calledOver } from './walkDepartures.ts'

const DATA = new URL('../test_data/', import.meta.url).pathname

// build.sh's fixtures: each walk file, the GFA it is built from and its
// reference sample
const fixtures = readFileSync(`${DATA}build.sh`, 'utf8')
  .split('\n')
  .flatMap(line => {
    const m = /^build (\S+) (\S+) --refs (\S+)/.exec(line)
    const twins = /^for twin in (.+); do$/.exec(line)
    return m
      ? [{ name: `${m[1]}.${m[3]}`, gfa: m[2]!, reference: m[3]! }]
      : twins
        ? twins[1]!.split(' ').map(twin => ({
            name: `${twin}.R`,
            gfa: `${twin}.R.gfa`,
            reference: 'R',
          }))
        : []
  })
  .filter(f => !f.name.includes('/'))

// Each window of a grid over a contig: eighths of it, a quarter, half and
// all of it wide
const gridOver = (length: number) =>
  Array.from({ length: 8 }, (_, k) => Math.floor((k * length) / 8)).flatMap(
    start =>
      [length / 4, length / 2, length].map(width => ({
        start,
        end: Math.min(length, start + Math.ceil(width)),
      })),
  )

// Up to 8 of the boundaries inside a window, evenly picked, and every span
// between two of them, points included
const spansIn = (boundaries: number[], start: number, end: number) => {
  const inside = boundaries.filter(b => b >= start && b <= end)
  const step = Math.max(1, Math.ceil(inside.length / 8))
  const picked = inside.filter((_, i) => i % step === 0)
  return picked.flatMap((a, i) => picked.slice(i).map(b => [a, b] as const))
}

const checked = async () => {
  const wrong: string[] = []
  const called = new Set<string>()
  const read: string[] = []
  for (const { name, gfa, reference } of fixtures) {
    const path = `${DATA}${name}.walks.gz`
    const walks = new HollowWalkFile({
      walksFilehandle: new LocalFile(path),
      idxFilehandle: new LocalFile(`${path}.idx`),
    })
    const header = await walks.getHeader().catch(() => undefined)
    const oracle = gfaCrossings(
      readFileSync(`${DATA}${gfa}`, 'utf8'),
      reference,
    )
    if (header?.revisited === 0) {
      for (const contig of oracle.contigs.filter(
        c => !oracle.ambiguous.has(c),
      )) {
        const boundaries = oracle.boundaries(contig)
        for (const window of gridOver(boundaries.at(-1)!)) {
          const haplotypes = await walks
            .getFormsForRange(contig, window.start, window.end)
            .catch(() => undefined)
          if (haplotypes) {
            read.push(name)
            for (const h of haplotypes.filter(
              x => !oracle.bothStrands(x.haplotype, contig),
            )) {
              const walkEnds = oracle.walkEnds(h.haplotype, contig)
              for (const [start, end] of spansIn(
                boundaries,
                window.start,
                window.end,
              )) {
                if (
                  !walkEnds.has(start) &&
                  !walkEnds.has(end) &&
                  calledOver(h, start, end, window)
                ) {
                  const where = `${name} ${contig}:${window.start}-${window.end} ${h.haplotype} ${start}-${end}`
                  called.add(where)
                  const ends = [
                    oracle.crossings(h.haplotype, contig, start),
                    oracle.crossings(h.haplotype, contig, end),
                  ]
                  if (ends[0] !== 1 || ends[1] !== 1) {
                    wrong.push(`${where} crosses ${ends.join(',')}`)
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  return { wrong, called, read: new Set(read) }
}

test('every call over a span crosses each of its ends exactly once in the raw walks, over every fixture, window of the grid and span', async () => {
  const { wrong, called, read } = await checked()
  expect(wrong).toEqual([])
  expect(read.size).toBeGreaterThan(40)
  expect(called.size).toBeGreaterThan(1000)
  expect(
    [
      'drawnedge.R chr:0-15000 H#1 4000-13000',
      'drawnedge.R chr:3750-18750 H#1 4000-13000',
      'drawnedge.R chr:7500-15000 H#1 13000-13000',
      'reach.R c:0-12000 DEL#1 2000-6000',
      'blocks.R c:0-120 JUMP#1 80-100',
      'blocks.R c:0-120 PARTIAL#1 80-100',
    ].filter(where => !called.has(where)),
  ).toEqual([])
}, 120_000)
