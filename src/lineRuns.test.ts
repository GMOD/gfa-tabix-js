import { readFileSync } from 'node:fs'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

import { BlobFile } from 'generic-filehandle2'

import { ownRuns } from './ownRuns.ts'
import { bgzf } from './testing.ts'
import { WalkFormatError } from './walkContainer.ts'
import { EventsPairingError, fnv1a64 } from './walkEvents.ts'
import { WalkFile } from './walkFile.ts'
import { NoLinesError, bytesOf, holesOn, parseLines } from './walkLines.ts'
import { END_KINDS } from './walkRuns.ts'

import type { LineRuns } from './lineRuns.ts'
import type { WalkCacheOptions } from './walkContainer.ts'
import type { LineRunsForRangeOptions } from './walkFile.ts'
import type { WalkRuns } from './walkRuns.ts'
import type { ReadFileOptions } from 'generic-filehandle2'

const SEQ = 'REF#0#chr'

const tabbed = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim().split(/\s+/).join('\t'))
    .filter(line => line !== '')
    .join('\n')

// A container's data and directory from its header's lines and one sequence's
// units, as `kind` and rows
function container(
  header: string[],
  units: [kind: string, rows: string][],
  length: number,
) {
  const parts: Uint8Array<ArrayBuffer>[] = []
  let offset = 0
  const write = (lines: string[]) => {
    const blocks = bgzf(`${lines.join('\n')}\n`)
    const from = offset
    for (const block of blocks) {
      parts.push(block)
      offset += block.length
    }
    return { offset: from, length: offset - from }
  }
  const head = write(header)
  const entries = units.map(([kind, rows]) => {
    const at = write(
      [`#unit\t${SEQ}\t0\t${length}\t${kind}\t.`, tabbed(rows)].filter(
        text => text !== '',
      ),
    )
    return `#entry\t${SEQ}\t0\t${length}\t${kind}\t.\t${at.offset}\t${at.length}`
  })
  const table = write([`#unit\t${SEQ}\t0\t${length}\ttable\t.`, ...entries])
  const directory = [
    `${header[0]}\tbytes:i:${offset}`,
    `#header\t0\t${head.length}`,
    `${SEQ}\t${table.offset}\t${table.length}`,
    `#length\t${SEQ}\t${length}`,
    '',
  ].join('\n')
  return { data: new BlobFile(new Blob(parts)), directory }
}

interface Files {
  changes?: string
  lines?: string
  haplotypes?: string[]
  holes?: string[]
  length?: number
  // the events file's tags after walks:Z:
  tags?: string
  walks?: string
  revisited?: number
  options?: WalkCacheOptions
}

// A WalkFile whose events file has the two units given, with what it reads. No
// tile is in the walk file, and a stat() of either fails the test
function opened({
  changes = '',
  lines = '',
  haplotypes = ['A#1', 'B#1', 'C#1', 'D#1', 'E#1'],
  holes = [],
  length = 20_000,
  tags = 'floor:i:1000 apart:i:50 nRuns:i:1',
  walks,
  revisited = 0,
  options = {},
}: Files) {
  const walk = container(
    [
      `#walks\tformat:i:8\ttile:i:65536\trevisited:i:${revisited}`,
      '#reference\tREF',
      ...haplotypes.map(name => `#haplotype\t${name}`),
      ...holes.map(hole => `#hole\t${SEQ}\t${hole.split('-').join('\t')}`),
    ],
    [],
    length,
  )
  const hash = walks ?? fnv1a64(new TextEncoder().encode(walk.directory))
  const events = container(
    [tabbed(`#events walks:Z:${hash} ${tags}`)],
    [
      ['coarse', `${SEQ} 0 ${length} cover .`],
      ...(tags.includes('floor')
        ? ([
            ['changes', changes],
            ['lines', lines],
          ] as [string, string][])
        : []),
    ],
    length,
  )
  const handles = {
    walks: walk.data,
    idx: new BlobFile(new Blob([walk.directory])),
    events: events.data,
    eventsIdx: new BlobFile(new Blob([events.directory])),
  }
  const requests: string[] = []
  for (const [name, handle] of Object.entries(handles)) {
    const read = handle.read.bind(handle)
    const readFile = handle.readFile.bind(handle)
    handle.read = (bytes, position, opts) => {
      requests.push(name)
      return read(bytes, position, opts)
    }
    handle.readFile = ((opts?: ReadFileOptions) => {
      requests.push(name)
      return readFile(opts)
    }) as typeof readFile
    handle.stat = () => Promise.reject(new Error(`stat() of ${name}`))
  }
  const file = new WalkFile({
    walksFilehandle: handles.walks,
    idxFilehandle: handles.idx,
    eventsFilehandle: handles.events,
    eventsIdxFilehandle: handles.eventsIdx,
    ...options,
  })
  return { file, handles, requests }
}

// Each fragment as `name start-end`, its ends' kinds, and its stretches as
// `start>end` or `end<start` with the own bp before each past the first
const drawn = ({ walks, stretches, holes }: LineRuns) =>
  walks.names.flatMap((name, p) =>
    name === SEQ
      ? []
      : [
          [
            `${name} ${walks.starts[p]}-${walks.ends[p]}`,
            END_KINDS[walks.before.kinds[p]!],
            ...Array.from(
              { length: walks.offsets[p + 1]! - walks.offsets[p]! },
              (_, i) => {
                const k = walks.offsets[p]! + i
                const lo = stretches.starts[k]!
                const hi = holes.reduce(
                  (end, hole) =>
                    hole.start >= lo && hole.start < end
                      ? end + hole.end - hole.start
                      : end,
                  lo + stretches.bp[k]!,
                )
                const own = stretches.offBefore[k]!
                const read =
                  stretches.against[k] === 1 ? `${hi}<${lo}` : `${lo}>${hi}`
                return own > 0 ? `+${own} ${read}` : read
              },
            ),
            END_KINDS[walks.after.kinds[p]!],
          ].join(' '),
        ],
  )

const PAGE: Files = {
  changes: `
    10000 ++ 2000 0
    0     +- 2000 0
    0     -+ 2000 0`,
  lines: `
    A#1#a 0     0     18000 .   .   0 0 0     + 20000 0   0 1   1
    C#1#c 0     0     10000 .   .   0 0 0     + 10000 .   . .   .
    D#1#d 500   500   20800 .   .   0 0 0     + 20000 .   0 300 0
    E#1#e 0     0     20000 .   .   0 0 0     + 20000 2,2 . .   .
    C#1#c 10100 10100 18100 100 100 0 0 12000 + 20000 .   . .   .
    B#1#b 0     0     18000 .   .   0 0 20000 - 0     1   . .   .`,
}

// a call for all of a sequence of 20,000 bp
const whole = (file: WalkFile, opts: Partial<LineRunsForRangeOptions> = {}) =>
  file.getLineRunsForRange(SEQ, 0, 20_000, { threshold: 1000, ...opts })

describe("the format page's example", () => {
  test('every line is read as the page says', async () => {
    const { file } = opened(PAGE)
    const runs = await whole(file)
    expect(drawn(runs)).toEqual([
      'A#1#a 0-18000 edge 0>10000 12000>20000 edge',
      'B#1#b 0-18000 edge 20000<12000 10000<0 edge',
      'C#1#c 0-10000 edge 0>10000 elsewhere',
      'C#1#c 10100-18100 elsewhere 12000>20000 edge',
      'D#1#d 500-20800 edge 0>20000 edge',
      'E#1#e 0-20000 edge 0>10000 12000<10000 12000>20000 edge',
    ])
    expect(runs.floor).toBe(1000)
    expect(runs.foldedAway).not.toHaveProperty('sites')
    expect(runs.foldedAway).toMatchObject({
      kind: 'totals',
      threshold: 1000,
      apart: 50,
    })
    expect(runs.drawn).toEqual({ refName: SEQ, start: 0, end: 20_000 })
    expect(runs.reference).toEqual({
      names: ['0-10000', '10000-12000', '12000-20000'],
      starts: Float64Array.of(0, 10_000, 12_000),
      lengths: Int32Array.of(10_000, 2000, 8000),
    })
    // the reference, A's two, B's two, C's two, D's, E's three
    expect([...runs.stretches.hapStarts]).toEqual([
      0, 0, 10_000, 0, 8000, 0, 10_100, 500, 0, 10_000, 12_000,
    ])
    expect([...runs.foldedAway.addedBp]).toEqual([
      0, 1, 0, 0, 0, 0, 0, 300, 0, 0, 0,
    ])
    expect([...runs.foldedAway.skippedBp]).toEqual([
      0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ])
    const { before, after } = runs.walks
    expect(
      [after.pos[3], after.ownBp[3], after.missingBp[3], after.nBp?.[3]],
      'C leaves its first line for the second',
    ).toEqual([12_000, 100, 100, 100])
    expect([
      before.pos[4],
      before.ownBp[4],
      before.missingBp[4],
      before.nBp?.[4],
    ]).toEqual([10_000, 100, 100, 100])
    expect(runs.departing.names).toEqual([])
  })

  test('a window cuts lines, whose parts have a share of what was folded away', async () => {
    const { file } = opened(PAGE)
    const runs = await file.getLineRunsForRange(SEQ, 4000, 9000, {
      threshold: 1000,
      context: 0,
      haplotypes: ['A', 'D#1'],
    })
    expect(drawn(runs)).toEqual([
      'A#1#a 4000-9000 edge 4000>9000 edge',
      // 300 bp more over the line's 20,000
      'D#1#d 4560-9635 edge 4000>9000 edge',
    ])
    expect(runs.foldedAway).toEqual({
      kind: 'totals',
      threshold: 1000,
      apart: 50,
      addedBp: Float64Array.of(0, 0, 75),
      skippedBp: Float64Array.of(0, 0, 0),
    })
    expect([...runs.walks.trimmedBefore]).toEqual([4000, 4000, 4060])
    expect([...runs.walks.trimmedAfter]).toEqual([11_000, 9000, 11_165])
  })

  test('a walk that jumps the window is listed, by whichever line does', async () => {
    const { file } = opened(PAGE)
    const { departing, walks } = await file.getLineRunsForRange(
      SEQ,
      10_500,
      11_500,
      { threshold: 1000, context: 0 },
    )
    expect(walks.names).toEqual([SEQ, 'D#1#d', 'E#1#e'])
    expect(departing).toEqual({
      names: ['A#1#a', 'B#1#b', 'C#1#c'],
      hapStarts: Float64Array.of(10_000, 8000, 10_000),
      ownBp: Float64Array.of(0, 0, 100),
      missingBp: Float64Array.of(0, 0, 100),
      nBp: Float64Array.of(0, 0, 100),
      leavePos: Float64Array.of(10_000, 12_000, 10_000),
      leaveReversed: Uint8Array.of(0, 1, 0),
      rejoinPos: Float64Array.of(12_000, 10_000, 12_000),
      rejoinReversed: Uint8Array.of(0, 1, 0),
    })
  })

  test('getEvents reads the same file, and takes no notice of its lines', async () => {
    const { file, handles } = opened(PAGE)
    handles.walks.stat = () => Promise.resolve({ size: 0 })
    handles.events.stat = () => Promise.resolve({ size: 0 })
    expect(await file.getEvents(SEQ, { level: 'all' })).toEqual({
      length: 20_000,
      cover: [{ start: 0, end: 20_000, haps: [] }],
      events: [],
    })
  })
})

describe('a walk that leaves the window and comes back', () => {
  // A goes 20,000 bp off to read 2,000 and comes back, B adds 5,000 bp there,
  // and C goes off by one base
  const AWAY: Files = {
    length: 40_000,
    changes: `
      5000  ++ 0     5000
      0     ++ 25000 70
      0     -- 27000 0`,
    lines: `
      A#1#a 0 0 22070 . . 0 0 0 + 20000 2,3 . . .
      B#1#b 0 0 25000 . . 0 0 0 + 20000 0 . . .`,
  }

  test('contained, it is a fragment for each time it is there', async () => {
    const { file } = opened(AWAY)
    const runs = await file.getLineRunsForRange(SEQ, 1000, 10_000, {
      threshold: 1000,
      contained: true,
      context: 0,
    })
    expect(drawn(runs)).toEqual([
      'A#1#a 1000-5000 edge 1000>5000 beyond',
      'A#1#a 7070-12070 elsewhere 5000>10000 edge',
      'B#1#b 1000-15000 edge 1000>5000 +5000 5000>10000 edge',
    ])
    const { before, after } = runs.walks
    expect([after.pos[1], after.ownBp[1]]).toEqual([30_000, 70])
    expect([before.pos[2], before.ownBp[2]]).toEqual([32_000, 0])
  })

  test('not contained, it is one, with what it reads off the window', async () => {
    const { file } = opened(AWAY)
    const runs = await file.getLineRunsForRange(SEQ, 1000, 10_000, {
      threshold: 1000,
      context: 0,
    })
    expect(drawn(runs)).toEqual([
      'A#1#a 1000-12070 edge 1000>5000 +70 30000>32000 5000>10000 edge',
      'B#1#b 1000-15000 edge 1000>5000 +5000 5000>10000 edge',
    ])
    expect(runs.drawn).toEqual({ refName: SEQ, start: 1000, end: 10_000 })
  })

  test('the window it is read by does not change which', async () => {
    const { file } = opened(AWAY)
    for (const [start, end] of [
      [4999, 5001],
      [0, 29_000],
      [4000, 6000],
    ] as const) {
      const fragments = async (contained: boolean) => {
        const { walks } = await file.getLineRunsForRange(SEQ, start, end, {
          threshold: 1000,
          haplotypes: ['A#1'],
          contained,
          context: 0,
        })
        return walks.names.length - 1
      }
      expect([await fragments(true), await fragments(false)]).toEqual([2, 1])
    }
    const { walks } = await file.getLineRunsForRange(SEQ, 0, 40_000, {
      threshold: 1000,
      haplotypes: ['A#1'],
      contained: true,
    })
    expect(walks.names).toEqual([SEQ, 'A#1#a'])
  })

  test('own sequence past the window is kept up to the context', async () => {
    const { file } = opened({
      length: 40_000,
      changes: '5000 ++ 25000 7000',
      lines: 'A#1#a 0 100 25700 . . 90 3510 0 + 40000 0 . . .',
    })
    const read = (start: number, end: number, context: number) =>
      file.getLineRunsForRange(SEQ, start, end, {
        threshold: 1000,
        contained: true,
        context,
      })
    const left = await read(1000, 10_000, 1000)
    expect(drawn(left)).toEqual(['A#1#a 100-6190 edge 0>5000 beyond'])
    expect([left.walks.leadBp[1], left.walks.tailBp[1]]).toEqual([90, 1000])
    expect([left.walks.after.pos[1], left.walks.after.ownBp[1]]).toEqual([
      30_000, 7000,
    ])
    const right = await read(28_000, 39_500, 600)
    expect(drawn(right)).toEqual(['A#1#a 11590-22790 beyond 30000>40000 edge'])
    expect([right.walks.leadBp[1], right.walks.tailBp[1]]).toEqual([600, 600])
    const none = await read(1000, 10_000, 0)
    expect([none.walks.leadBp[1], none.walks.tailBp[1]]).toEqual([0, 0])
  })
})

describe('what lies past an end', () => {
  test('a line that ends inside the window goes nowhere, or on in the next line', async () => {
    const { file } = opened({
      lines: `
        A#1#a 0    0    3000  .   . 0  40 2000  + 4960  .  . . .
        A#1#a 3000 3000 5000  0   0 0  0  4960  + 6960  .  . . .
        A#1#a 6000 6000 7000  960 0 20 5  9000  - 8025  .  . . .`,
    })
    const runs = await whole(file, { contained: true })
    expect(drawn(runs)).toEqual([
      'A#1#a 0-3000 nowhere 2000>4960 elsewhere',
      'A#1#a 3000-5000 elsewhere 4960>6960 elsewhere',
      'A#1#a 6000-7000 elsewhere 9000<8025 nowhere',
    ])
    const { before, after } = runs.walks
    // 40 bp past the first line's last stretch, then the next line's first
    expect([after.ownBp[1], after.missingBp[1]]).toEqual([40, 0])
    expect([before.pos[3], before.ownBp[3], before.missingBp[3]]).toEqual([
      6960, 1020, 960,
    ])
    expect(before.reversed[3]).toBe(0)
    expect(after.reversed[2]).toBe(1)
    expect(before.ownBp[1]).toBe(0)
    expect(after.ownBp[3]).toBe(5)
  })

  test('lines that go on where the one before stopped have no departure', async () => {
    const { file } = opened({
      lines: `
        A#1#a 0    0    3000 . . 0 0 2000 + 5000 . . . .
        A#1#a 3000 3000 5000 0 0 0 0 5000 + 7000 . . . .`,
    })
    const runs = await whole(file)
    expect(drawn(runs)).toEqual([
      'A#1#a 0-3000 nowhere 2000>5000 nowhere',
      'A#1#a 3000-5000 nowhere 5000>7000 nowhere',
    ])
    const between = await file.getLineRunsForRange(SEQ, 4990, 5000, {
      threshold: 1000,
      context: 0,
    })
    expect(between.departing.names).toEqual([])
  })
})

describe('a hole in the reference', () => {
  const HOLED: Files = {
    holes: ['8000-9000'],
    changes: '12000 ++ 2000 0',
    lines: `
      A#1#a 0 0 17030 . . 0 0 0     + 20000 0 0 50 20
      B#1#b 0 0 17030 . . 0 0 20000 - 0     1 1 50 20`,
  }

  test('forms count its bp in a skip, and the lines leave them out, so they are not read from these', async () => {
    const { file, handles } = opened(HOLED)
    handles.walks.stat = () => Promise.resolve({ size: 0 })
    await expect(
      file.getFormsForRange(SEQ, 0, 20_000, { lines: { floorBp: 1000 } }),
    ).rejects.toThrow(NoLinesError)
  })

  test('a stretch goes on over it, and its bp are on no contig', async () => {
    const { file } = opened(HOLED)
    const runs = await whole(file)
    expect(runs.walks.names.slice(0, 2)).toEqual([SEQ, SEQ])
    expect(drawn(runs)).toEqual([
      'A#1#a 0-17030 edge 0>12000 14000>20000 edge',
      'B#1#b 0-17030 edge 20000<14000 12000<0 edge',
    ])
    expect(runs.holes).toEqual([{ start: 8000, end: 9000 }])
    // the reference's two, A's two and B's
    expect([...runs.stretches.bp]).toEqual([
      8000, 11_000, 11_000, 6000, 6000, 11_000,
    ])
    expect([...runs.foldedAway.addedBp]).toEqual([0, 0, 50, 0, 0, 50])
    expect([...runs.foldedAway.skippedBp]).toEqual([0, 0, 20, 0, 0, 20])
    expect([...runs.stretches.hapStarts].slice(2)).toEqual([0, 11_030, 0, 6000])
    expect(runs.reference.names).toEqual([
      '0-8000',
      '9000-12000',
      '12000-14000',
      '14000-20000',
    ])
  })

  test('ownRuns leaves and rejoins at the far side of it', async () => {
    const { file } = opened({
      holes: ['8000-9000'],
      changes: '12000 ++ 0 3000',
      lines: `
        A#1#a 0 0 22000 . . 0 0 0     + 20000 0 . . .
        B#1#b 0 0 22000 . . 0 0 20000 - 0     1 . . .`,
    })
    const own = ownRuns(await whole(file))
    expect([...own.leavePos]).toEqual([12_000, 12_000])
    expect([...own.rejoinPos]).toEqual([12_000, 12_000])
    expect([...own.hapStarts]).toEqual([11_000, 8000])
  })

  test('a window that ends in one is drawn to its edge', async () => {
    const { file } = opened(HOLED)
    const read = (start: number, end: number) =>
      file.getLineRunsForRange(SEQ, start, end, { threshold: 1000, context: 0 })
    expect((await read(5000, 8500)).drawn).toMatchObject({
      start: 5000,
      end: 8000,
    })
    const inside = await read(8100, 8200)
    expect(inside.walks.names).toEqual([])
    expect(inside.drawn).toMatchObject({ start: Number.NaN, end: Number.NaN })
    expect(inside.departing.names).toEqual([])
  })
})

describe('a threshold over the floor', () => {
  // each line reads 0 to 100,000 but for the changes given
  const line = (name: string, end: number, items: string, exit = 100_000) =>
    `${name}#1#x 0 0 ${end} . . 0 0 0 + ${exit} ${items} . . .`
  const FOLDS: Files = {
    length: 100_000,
    changes: `
      20000 ++ 1200 0
      0     ++ 1200 30
      1230  ++ 4000 0
      28770 ++ 0 3000
      0     ++ 1500 0`,
    lines: [
      line('A', 98_800, '0'),
      line('B', 94_830, '2,2'),
      line('C', 101_800, '0,6'),
      line('D', 98_500, '8'),
    ].join('\n'),
  }
  const stretchesAt = async (threshold: number, start = 0, end = 100_000) => {
    const { file } = opened(FOLDS)
    const runs = await file.getLineRunsForRange(SEQ, start, end, {
      threshold,
      context: 0,
    })
    return { runs, drawn: drawn(runs) }
  }

  test('folds away the changes a fold at it hides, with their bp', async () => {
    const { runs, drawn: at2000 } = await stretchesAt(2000)
    expect([runs.floor, runs.foldedAway.threshold]).toEqual([1000, 2000])
    expect(at2000).toEqual([
      'A#1#x 0-98800 edge 0>100000 edge',
      // 30 bp of reference between them: they are one change of 5,200 bp
      'B#1#x 0-94830 edge 0>20000 +30 21200>21230 25230>100000 edge',
      'C#1#x 0-101800 edge 0>50000 +3000 50000>100000 edge',
      'D#1#x 0-98500 edge 0>100000 edge',
    ])
    const { addedBp, skippedBp } = runs.foldedAway
    expect([...skippedBp]).toEqual([0, 1200, 0, 0, 0, 1200, 0, 1500])
    expect(addedBp.some(bp => bp > 0)).toBe(false)
    expect(runs.stretches.hapStarts[6]).toBe(48_800 + 3000)
    expect(runs.reference.names).toEqual([
      '0-20000',
      '20000-21200',
      '21200-21230',
      '21230-25230',
      '25230-50000',
      '50000-100000',
    ])
    expect((await stretchesAt(4000)).drawn[1]).toBe(at2000[1])
    expect((await stretchesAt(6000)).drawn[1]).toBe(
      'B#1#x 0-94830 edge 0>100000 edge',
    )
  })

  test('leaves a change that the edge of the window cuts, or is near', async () => {
    const uncut = 'A#1#x 0-98800 edge 0>20000 21200>100000 edge'
    expect((await stretchesAt(1000)).drawn[0]).toBe(uncut)
    const at = async (start: number, end: number) =>
      (await stretchesAt(2000, start, end)).drawn[0]
    expect(await at(20_500, 30_000)).toBe(
      'A#1#x 20000-28800 beyond 21200>30000 edge',
    )
    expect(await at(19_951, 30_000)).toBe(
      'A#1#x 19951-28800 edge 19951>20000 21200>30000 edge',
    )
    expect(await at(19_950, 30_000)).toBe(
      'A#1#x 19950-28800 edge 19950>30000 edge',
    )
  })
})

describe('a change inside another run of its strand', () => {
  // A reads 0 to 100,000 with 3,000 bp of its own at 50,000, and then goes back
  // to read `from` to `to` again
  const readAgain = async (from: number, to: number, apart: number) => {
    const [changes, items] =
      from < 50_000
        ? [`${from} -- ${100_000 - from} 0\n${50_000 - from} ++ 0 3000`, '2,-1']
        : [`50000 ++ 0 3000\n${from - 50_000} -- ${100_000 - from} 0`, '0,3']
    const { file } = opened({
      length: 100_000,
      tags: `floor:i:1000 apart:i:${apart}`,
      changes,
      lines: `A#1#a 0 0 ${103_000 + to - from} . . 0 0 0 + ${to} ${items} . . .`,
    })
    const runs = await file.getLineRunsForRange(SEQ, 0, 100_000, {
      threshold: 4000,
    })
    return drawn(runs)[0]!.split(' ').slice(3, -1).join(' ')
  }

  test('is kept at a threshold over it, though it skips nothing', async () => {
    expect(await readAgain(20_000, 80_000, 50)).toBe(
      '0>50000 +3000 50000>100000 20000>80000',
    )
  })

  // within `apart` of an end it is kept for that, so a file whose `apart` is 0
  // tells the two apart
  test("is not at the run's very start", async () => {
    expect(await readAgain(50_000, 80_000, 0)).toBe('0>100000 50000>80000')
    expect(await readAgain(49_999, 80_000, 0)).toBe(
      '0>50000 +3000 50000>100000 49999>80000',
    )
    expect(await readAgain(20_000, 50_000, 50)).toBe(
      '0>50000 +3000 50000>100000 20000>50000',
    )
    expect(await readAgain(50_050, 80_000, 50)).toBe('0>100000 50050>80000')
  })
})

describe('a run that reads past where another of its strand stopped', () => {
  // A reads 4,000 to 4,400, then 1,000 to the end with 900 bp of its own at
  // 2,000, 2,600 and 3,200. A fold cuts the second run at 4,400
  const read = async (row: string, threshold: number) => {
    const { file } = opened({
      length: 12_000,
      tags: 'floor:i:500 apart:i:50',
      changes: `
        1000 -- 3400 0
        1000 ++ 0    900
        600  ++ 0    900
        600  ++ 0    900`,
      lines: row,
    })
    const runs = await file.getLineRunsForRange(SEQ, 0, 12_000, { threshold })
    return drawn(runs)[0]!.split(' ').slice(3, -1).join(' ')
  }

  test('keeps the last change before that place', async () => {
    const row = 'A#1#a 0 0 14100 . . 0 0 4000 + 12000 1,2,2,2 . . .'
    expect(await read(row, 500)).toBe(
      '4000>4400 1000>2000 +900 2000>2600 +900 2600>3200 +900 3200>12000',
    )
    expect(await read(row, 1000)).toBe('4000>4400 1000>3200 +900 3200>12000')
  })

  test('also where that place is where the next change begins', async () => {
    // the first run stops at 3,200, where the last 900 bp of the second lie
    const { file } = opened({
      length: 12_000,
      tags: 'floor:i:500 apart:i:50',
      changes: `
        1000 -- 2200 0
        1000 ++ 0    900
        600  ++ 0    900
        600  ++ 0    900`,
      lines: 'A#1#a 0 0 14100 . . 0 0 2800 + 12000 1,2,2,2 . . .',
    })
    const runs = await file.getLineRunsForRange(SEQ, 0, 12_000, {
      threshold: 1000,
    })
    expect(drawn(runs)[0]).toContain(
      '2800>3200 1000>2600 +900 2600>3200 +900 3200>12000',
    )
  })

  test('and on the other strand, the first past where the later one begins', async () => {
    const row = 'A#1#a 0 0 14100 . . 0 0 12000 - 4000 7,-1,-1,-2 . . .'
    expect(await read(row, 1000)).toBe('12000<3200 +900 3200<1000 4400<4000')
  })
})

describe('a contig in two lines', () => {
  // the first line has 900 bp of its own at 5,000, and the second reads over that
  // from 2,000, `between` bp further on the contig, or from where the first stops
  const read = async (
    { missing = 100, n = 0, between = 100 },
    enter = 2000,
    exit = 8000,
  ) => {
    const start = 9900 + between
    const { file } = opened({
      length: 12_000,
      tags: 'floor:i:500 apart:i:50',
      changes: '5000 ++ 0 900',
      lines: `
        A#1#a 0        0        9900 .          .    0 0 0        + 9000 0 . . .
        A#1#a ${start} ${start} ${start + exit - enter} ${missing} ${n} 0 0 ${enter} + ${exit} . . . .`,
    })
    const runs = await file.getLineRunsForRange(SEQ, 0, 12_000, {
      threshold: 1000,
    })
    return drawn(runs)[0]!.split(' ').slice(3, -1).join(' ')
  }
  const kept = '0>5000 +900 5000>9000'
  const folded = '0>9000'

  test('keeps a change that the other line reads over, as a fold can join them', async () => {
    expect(await read({})).toBe(kept)
    expect(await read({ missing: 0, between: 0 })).toBe(kept)
    expect(await read({ between: 999 })).toBe(kept)
  })

  test('and not across a gap in the assembly, which nothing joins', async () => {
    expect(await read({ n: 100 })).toBe(folded)
  })

  test('nor across as much of the contig as the fold draws', async () => {
    expect(await read({ between: 1000 })).toBe(folded)
  })
})

describe('three lines of a contig', () => {
  // the third reads over the first's change. The second comes on to the reference
  // 1 bp past where the first stops, or where it does
  const read = async (enter: number, missing: number) => {
    const { file } = opened({
      length: 12_000,
      tags: 'floor:i:500 apart:i:50',
      changes: '5000 ++ 0 900',
      lines: `
        A#1#a 0     0     9900  .          . 0 0 0        + 9000  0 . . .
        A#1#a 10000 10000 ${20_000 - enter} ${missing} 0 0 0 ${enter} + 10000 . . . .
        A#1#a 11100 11100 17100 100        0 0 0 2000     + 8000  . . . .`,
    })
    const runs = await file.getLineRunsForRange(SEQ, 0, 12_000, {
      threshold: 1500,
    })
    return drawn(runs)[0]!.split(' ').slice(3, -1).join(' ')
  }

  test('are parted where the graph lacks some of the contig and skips reference', async () => {
    expect(await read(9000, 100)).toBe('0>5000 +900 5000>9000')
    expect(await read(9001, 0)).toBe('0>5000 +900 5000>9000')
    expect(await read(9001, 100)).toBe('0>9000')
  })
})

// Random graphs that a review of this reader found faults with, built by
// gfa-to-tabix: a hole in the reference with bp folded away on one side of it
// (60004), or a piece of 1 bp beside it (1052, 1066 and 1107), and a small change
// on the edge of a window (40139)
describe('graphs from gfa-to-tabix', () => {
  const DATA = new URL('../test_data/lines/', import.meta.url).pathname
  const read = async (seed: number, start: number, end: number) => {
    const file = new WalkFile({
      walksPath: `${DATA}seed${seed}.REF.walks.gz`,
      eventsPath: `${DATA}seed${seed}.events.gz`,
    })
    const window = { contained: true, context: 0 }
    const walk = await file.getRunsForRange(SEQ, start, end, {
      ...window,
      unabridged: 'all',
    })
    const { drawn: over } = walk
    const lines = await file.getLineRunsForRange(SEQ, over.start, over.end, {
      ...window,
      threshold: 1000,
    })
    return { walk, lines }
  }

  // Each stretch of `runs`, one a fragment's contig is on at `hap`, from where to
  // where it reads and the bp of it, of the holes in it and folded away in it
  const readsOf = (runs: WalkRuns | LineRuns, p: number) => {
    const { walks, stretches, holes } = runs
    const foldedAway = 'foldedAway' in runs ? runs.foldedAway : undefined
    let hap = walks.starts[p]! + walks.leadBp[p]!
    const count = walks.offsets[p + 1]! - walks.offsets[p]!
    return Array.from({ length: count }, (_, i) => {
      const k = walks.offsets[p]! + i
      const own = stretches.offBefore[k]!
      const lo = stretches.starts[k]!
      const bp = stretches.bp[k]!
      const hi = holes.reduce(
        (end, h) =>
          h.start >= lo && h.start < end ? end + h.end - h.start : end,
        lo + bp,
      )
      const [added, skipped] = foldedAway
        ? [foldedAway.addedBp[k]!, foldedAway.skippedBp[k]!]
        : [0, 0]
      const at = 'hapStarts' in stretches ? stretches.hapStarts[k]! : hap + own
      hap = at + bp + added - skipped
      const against = stretches.against[k] === 1
      const [from, to] = against ? [hi, lo] : [lo, hi]
      return { from, to, against, own, bp, added, skipped, at }
    })
  }

  // The walk file's stretches of a fragment joined to those of the lines, with
  // what lies between them as what was folded away
  const joinedTo = (
    lines: ReturnType<typeof readsOf>,
    walk: ReturnType<typeof readsOf>,
    holes: WalkRuns['holes'],
  ) => {
    let i = 0
    return lines.map(({ to }) => {
      const held = { ...walk[i++]! }
      while (held.to !== to && i < walk.length) {
        const next = walk[i++]!
        const low = Math.min(held.to, next.from)
        const high = Math.max(held.to, next.from)
        const skips = holes.reduce(
          (sum, h) =>
            h.start >= low && h.end <= high ? sum - (h.end - h.start) : sum,
          high - low,
        )
        held.to = next.to
        held.added += next.own
        held.skipped += skips
        held.bp += next.bp + skips
      }
      return held
    })
  }

  test.each([60_004, 40_139, 1052, 1066, 1107])(
    "seed %i: each stretch has the walk file's bp, places and folded sums",
    async seed => {
      const { walk, lines } = await read(seed, 0, 200_000)
      expect(lines.holes.length).toBeGreaterThan(0)
      expect(lines.walks.names).toEqual(walk.walks.names)
      const found = lines.walks.names.map((_, p) => readsOf(lines, p))
      expect(found).toEqual(
        found.map((f, p) => joinedTo(f, readsOf(walk, p), walk.holes)),
      )
    },
  )

  test("seed 40139: a small skip over the window's edge is read to the edge", async () => {
    const { walk, lines } = await read(40_139, 6664, 19_048)
    const p = lines.walks.names.indexOf('H4#1#c')
    expect(walk.walks.names.indexOf('H4#1#c')).toBe(p)
    expect(readsOf(walk, p)[0]).toMatchObject({ from: 6705, to: 8783 })
    expect(readsOf(lines, p)[0]).toMatchObject({ from: 6639, to: 8783 })
    expect(walk.walks.before.pos[p]).toBe(6639)
    expect(END_KINDS[lines.walks.before.kinds[p]!]).toBe('edge')
    const found = readsOf(lines, p)
    expect(found.slice(1)).toEqual(
      joinedTo(found, readsOf(walk, p), walk.holes).slice(1),
    )
  })
})

// A line as a list of stretches, and the units that say it, with nothing
// folded away under `floor` but what the page's rule folds. The rule here is
// written as the page has it, a group at a time over every run
interface Read {
  from: number
  to: number
  own: number
}

const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}

// `back` is how often it jumps back over what it has read
function randomLine(next: () => number, length: number, back: number) {
  const upTo = (n: number) => Math.floor(next() * n)
  const reads: Read[] = []
  let at = upTo(2000)
  let way = next() < 0.8 ? 1 : -1
  at = way === 1 ? at : length - at
  while (reads.length < 40) {
    const size = 1 + upTo(next() < 0.4 ? 60 : 2500)
    const to = Math.min(length, Math.max(0, at + way * size))
    if (to === at) {
      break
    }
    const own = next() < 0.5 ? 0 : upTo(next() < 0.8 ? 120 : 3000)
    reads.push({ from: at, to, own: reads.length === 0 ? 0 : own })
    const kind = next()
    if (kind < 0.12) {
      way = -way
      at = to + upTo(400) - 200
    } else if (kind < 0.12 + back) {
      at = to - way * upTo(6000)
    } else {
      at = to + way * upTo(next() < 0.8 ? 150 : 3000)
    }
    at = Math.min(length, Math.max(0, at))
  }
  // a step that goes on where the last one stopped is no change
  return reads.filter(
    (r, i) =>
      i === 0 ||
      r.own > 0 ||
      r.from !== reads[i - 1]!.to ||
      Math.sign(r.to - r.from) !==
        Math.sign(reads[i - 1]!.to - reads[i - 1]!.from),
  )
}

const wayOf = (r: Read) => Math.sign(r.to - r.from)

const joins = (reads: Read[]) =>
  reads.every(
    (r, i) =>
      i === 0 ||
      r.own > 0 ||
      r.from !== reads[i - 1]!.to ||
      wayOf(r) !== wayOf(reads[i - 1]!),
  )

// Whether the change before each read is kept
function keptBy(reads: Read[], floor: number, apart: number) {
  const runs: number[][] = []
  reads.forEach((r, i) => {
    const last = reads[i - 1]
    if (
      last &&
      wayOf(last) === wayOf(r) &&
      wayOf(r) * (r.from - last.to) >= 0
    ) {
      runs.at(-1)!.push(i)
    } else {
      runs.push([i])
    }
  })
  const spans = runs.map(run => {
    const [a, b] = [reads[run[0]!]!.from, reads[run.at(-1)!]!.to]
    return {
      lo: Math.min(a, b),
      hi: Math.max(a, b),
      way: wayOf(reads[run[0]!]!),
    }
  })
  const kept = reads.map(() => true)
  runs.forEach((run, own) => {
    const way = spans[own]!.way
    const places = (at: 'stop' | 'begin') =>
      runs.flatMap((other, j) => {
        const place =
          at === 'stop' ? reads[other.at(-1)!]!.to : reads[other[0]!]!.from
        const pairs = at === 'stop' ? j < own : j > own
        return pairs && spans[j]!.way === way ? [place] : []
      })
    const groups: number[][] = []
    run.slice(1).forEach((i, k) => {
      const before = reads[i - 1]!
      if (k > 0 && Math.abs(before.to - before.from) < apart) {
        groups.at(-1)!.push(i)
      } else {
        groups.push([i])
      }
    })
    // of each two groups, and before the first and after the last, the run's
    // reads between them: where a run stops there, the group before it is kept,
    // and where one begins there, the group after it
    const cutBeside = new Set<number[] | undefined>()
    for (let g = 0; g <= groups.length; g++) {
      const between = reads[(groups[g]?.[0] ?? run.at(-1)! + 1) - 1]!
      const past = (place: number) => way * (place - between.from)
      const short = (place: number) => way * (between.to - place)
      const last = g === groups.length
      if (places('stop').some(p => past(p) > 0 && short(p) >= (last ? 1 : 0))) {
        cutBeside.add(groups[g - 1])
      }
      if (
        places('begin').some(p => short(p) > 0 && past(p) >= (g > 0 ? 0 : 1))
      ) {
        cutBeside.add(groups[g])
      }
    }
    for (const group of groups) {
      const sorted = group
        .flatMap(i => [reads[i - 1]!.to, reads[i]!.from])
        .toSorted((a, b) => a - b)
      const [lo, hi] = [sorted[0]!, sorted.at(-1)!]
      const sum = (of: (i: number) => number) =>
        group.reduce((total, i) => total + of(i), 0)
      const keeps =
        cutBeside.has(group) ||
        sum(i => reads[i]!.own) >= floor ||
        sum(i => Math.abs(reads[i]!.from - reads[i - 1]!.to)) >= floor ||
        spans.some(s =>
          [s.lo, s.hi].some(mark => mark > lo - apart && mark < hi + apart),
        ) ||
        spans.some(
          (s, j) =>
            j !== own && s.way === spans[own]!.way && s.lo < hi && s.hi > lo,
        )
      for (const i of group) {
        kept[i] = keeps
      }
    }
  })
  return kept
}

function unitsOf(lines: Read[][], floor: number, apart: number) {
  const places = lines.map(reads => {
    const kept = keptBy(reads, floor, apart)
    return reads.flatMap((r, i) => {
      const last = reads[i - 1]
      if (!last || kept[i] !== true) {
        return []
      }
      const sign = (n: number) => (n > 0 ? '+' : '-')
      const flip = (s: string) => (s === '+' ? '-' : '+')
      const [ls, rs] = [sign(wayOf(last)), sign(wayOf(r))]
      const turned =
        last.to > r.from || (last.to === r.from && ls === '-' && rs === '-')
      return [
        {
          turned,
          leave: Math.min(last.to, r.from),
          strands: turned ? flip(rs) + flip(ls) : ls + rs,
          rejoin: Math.max(last.to, r.from),
          own: r.own,
        },
      ]
    })
  })
  const order = '+-'
  const distinct = new Map(
    places.flat().map(({ turned: _, ...c }) => [JSON.stringify(c), c]),
  )
  const sorted = [...distinct.values()].sort(
    (a, b) =>
      a.leave - b.leave ||
      order.indexOf(a.strands[0]!) - order.indexOf(b.strands[0]!) ||
      a.rejoin - b.rejoin ||
      order.indexOf(a.strands[1]!) - order.indexOf(b.strands[1]!) ||
      a.own - b.own,
  )
  const numbers = new Map(sorted.map((c, i) => [JSON.stringify(c), i]))
  const list = (items: number[]) => (items.length > 0 ? items.join(',') : '.')
  const rows = lines.map((reads, l) => {
    const kept = keptBy(reads, floor, apart)
    let held = 0
    const items = places[l]!.map(({ turned, ...c }) => {
      const number = numbers.get(JSON.stringify(c))!
      const item = 2 * (number - held) + Number(turned)
      held = number
      return item
    })
    const folded = new Map<number, [number, number]>()
    let passed = 0
    let bp = Math.abs(reads[0]!.to - reads[0]!.from)
    for (let i = 1; i < reads.length; i++) {
      const [r, last] = [reads[i]!, reads[i - 1]!]
      bp += r.own + Math.abs(r.to - r.from)
      if (kept[i] === true) {
        passed++
      } else {
        const [own, skips] = folded.get(passed) ?? [0, 0]
        folded.set(passed, [own + r.own, skips + Math.abs(r.from - last.to)])
      }
    }
    const at = [...folded.keys()]
    return [
      `H${l}#1#x`,
      0,
      7,
      7 + 11 + bp + 13,
      '.',
      '.',
      11,
      13,
      reads[0]!.from,
      wayOf(reads[0]!) > 0 ? '+' : '-',
      reads.at(-1)!.to,
      list(items),
      list(at.map((k, i) => k - (at[i - 1] ?? 0))),
      list([...folded.values()].map(([own]) => own)),
      list([...folded.values()].map(([, skips]) => skips)),
    ].join(' ')
  })
  let last = 0
  const changes = sorted.map(c => {
    const row = [c.leave - last, c.strands, c.rejoin - c.leave, c.own]
    last = c.leave
    return row.join(' ')
  })
  return { changes: changes.join('\n'), lines: rows.join('\n') }
}

test.each([
  ['some', 0.1, 5],
  ['many', 0.5, 6],
] as const)(
  'at any threshold, random lines with %s jumps back have the changes the rule keeps, at their exact places',
  async (_name, back, seed) => {
    const next = random(seed)
    const length = 60_000
    const [floor, apart] = [200, 50]
    let folds = 0
    let keeps = 0
    for (let round = 0; round < 25; round++) {
      const lines = Array.from({ length: 6 }, () =>
        randomLine(next, length, back),
      ).filter(joins)
      const { file } = opened({
        ...unitsOf(lines, floor, apart),
        haplotypes: lines.map((_, l) => `H${l}#1`),
        length,
        tags: `floor:i:${floor} apart:i:${apart}`,
      })
      for (const threshold of [200, 700, 2500]) {
        const runs = await file.getLineRunsForRange(SEQ, 0, length, {
          threshold,
        })
        lines.forEach((reads, l) => {
          const p = runs.walks.names.indexOf(`H${l}#1#x`)
          const [atFloor, atMore] = [floor, threshold].map(bp =>
            keptBy(reads, bp, apart),
          )
          // a group under 50 bp from the window's edge stays as the file has it
          const nearEdge = keptBy(
            [
              ...reads,
              { from: 0, to: 0, own: 0 },
              { from: length, to: length, own: 0 },
            ],
            threshold,
            apart,
          )
          const expected: string[] = []
          let hap = 18
          let away = [0, 0]
          reads.forEach((r, i) => {
            hap += r.own
            const kept =
              i === 0 ||
              atMore![i] === true ||
              (atFloor![i] === true && nearEdge[i] === true)
            if (kept) {
              if (i > 0) {
                expected.push(`${reads[i - 1]!.to}, folded ${away.join(' ')}`)
              }
              expected.push(`${r.own} own, at ${hap} from ${r.from}`)
              away = [0, 0]
              keeps++
            } else {
              away[0]! += r.own
              away[1]! += Math.abs(r.from - reads[i - 1]!.to)
              folds++
            }
            hap += Math.abs(r.to - r.from)
          })
          expected.push(`${reads.at(-1)!.to}, folded ${away.join(' ')}`)
          const found: string[] = []
          const { stretches, foldedAway, walks } = runs
          for (let k = walks.offsets[p]!; k < walks.offsets[p + 1]!; k++) {
            const lo = stretches.starts[k]!
            const hi = lo + stretches.bp[k]!
            const [from, to] = stretches.against[k] === 1 ? [hi, lo] : [lo, hi]
            found.push(
              `${stretches.offBefore[k]} own, at ${stretches.hapStarts[k]} from ${from}`,
              `${to}, folded ${foldedAway.addedBp[k]} ${foldedAway.skippedBp[k]}`,
            )
          }
          expect(found).toEqual(expected)
          expect([walks.starts[p], walks.ends[p]]).toEqual([18, hap])
        })
      }
    }
    expect(folds).toBeGreaterThan(200)
    expect(keeps).toBeGreaterThan(1000)
  },
)

test('ownRuns places a run on the contig past what was folded away', async () => {
  const { file } = opened({
    changes: '10000 ++ 0 5000',
    lines: 'A#1#a 0 0 25300 . . 0 0 0 + 20000 0 0 300 0',
  })
  const runs = await whole(file)
  const own = ownRuns(runs)
  expect([own.hapStarts[0], own.ownBp[0], own.leavePos[0]]).toEqual([
    10_300, 5000, 10_000,
  ])
})

describe('what is read', () => {
  test('one request for a sequence, none for what is held, and no stat()', async () => {
    const { file, requests } = opened(PAGE)
    const read = (haplotypes?: string[]) => whole(file, { haplotypes })
    await read(['A#1'])
    expect(requests.toSorted()).toEqual([
      // its header, its table, and its two units together
      'events',
      'events',
      'events',
      'eventsIdx',
      'idx',
      'walks',
    ])
    requests.length = 0
    await file.getLineRunsForRange(SEQ, 100, 200, { threshold: 5000 })
    await read()
    expect(requests).toEqual([])
    file.clearCache()
    await read()
    expect(requests).toEqual(['events'])
  })

  test('calls made together share one read', async () => {
    const { file, requests } = opened(PAGE)
    const [a, b] = await Promise.all(
      [['A#1'], undefined].map(haplotypes => whole(file, { haplotypes })),
    )
    expect(requests).toHaveLength(6)
    expect([a!.walks.names.length, b!.walks.names.length]).toEqual([2, 7])
  })

  test('only the lines asked for are decoded', async () => {
    const { file } = opened({
      ...PAGE,
      lines: `${PAGE.lines}\nE#1#broken 0 0 5 . . 0 0 0 + 20000 . . . .`,
    })
    const read = (haplotypes: string[]) => whole(file, { haplotypes })
    expect((await read(['A', 'B#1#b', 'nobody'])).walks.names).toEqual([
      SEQ,
      'A#1#a',
      'B#1#b',
    ])
    await expect(read(['E#1'])).rejects.toThrow(/come to 20000 on the contig/)
  })

  test('an abort rejects its caller and stops the read once none is left', async () => {
    const { file, handles } = opened(PAGE)
    await file.getLinesHeader()
    const read = handles.events.read.bind(handles.events)
    const signals: (AbortSignal | undefined)[] = []
    handles.events.read = (length, position, opts) => {
      signals.push(opts?.signal)
      return opts?.signal
        ? new Promise((_, reject) => {
            opts.signal!.addEventListener('abort', () => {
              reject(new Error('stopped'))
            })
          })
        : read(length, position, opts)
    }
    const [one, two] = [new AbortController(), new AbortController()]
    const calls = [one, two].map(({ signal }) => whole(file, { signal }))
    const settled = Promise.allSettled(calls)
    await vi.waitFor(() => {
      expect(signals.filter(Boolean)).toHaveLength(1)
    })
    one.abort()
    await expect(calls[0]).rejects.toThrow(/abort/i)
    expect(signals.at(-1)!.aborted).toBe(false)
    two.abort()
    await settled
    expect(signals.at(-1)!.aborted).toBe(true)
    // and nothing of it is kept
    handles.events.read = read
    const runs = await whole(file)
    expect(runs.walks.names).toHaveLength(7)
  })

  test('a call with a signal already aborted reads nothing', async () => {
    const { file, requests } = opened(PAGE)
    await file.getLinesHeader()
    requests.length = 0
    await expect(whole(file, { signal: AbortSignal.abort() })).rejects.toThrow(
      /abort/i,
    )
    expect(requests).toEqual([])
  })

  test('a read that fails is made again by the next call', async () => {
    const { file, handles } = opened(PAGE)
    for (const handle of [handles.eventsIdx, handles.events] as const) {
      const read = handle.read.bind(handle)
      const readFile = handle.readFile.bind(handle)
      const offline = () => Promise.reject(new Error('offline'))
      Object.assign(handle, { read: offline, readFile: offline })
      await expect(whole(file)).rejects.toThrow('offline')
      Object.assign(handle, { read, readFile })
    }
    const runs = await whole(file)
    expect(runs.walks.names).toHaveLength(7)
  })

  test('what is held keeps to maxCacheBytes', async () => {
    const { file, requests } = opened({
      ...PAGE,
      options: { maxCacheBytes: 1 },
    })
    const read = () => whole(file)
    const first = await read()
    requests.length = 0
    expect(await read()).toEqual(first)
    expect(requests.length).toBeGreaterThan(0)
  })
})

// The cache is bounded by what `bytesOf` counts, so what it does not count is
// memory that nothing bounds
test('a decoded haplotype holds about what it counts, and not the text it came from', async () => {
  setFlagsFromString('--expose_gc')
  const gc = runInNewContext('gc') as () => void
  // a string's bytes outside the heap go some time after the string
  const used = async () => {
    for (let i = 0; i < 5; i++) {
      gc()
      await new Promise(resolve => {
        setTimeout(resolve, 10)
      })
    }
    const { heapUsed, external } = process.memoryUsage()
    return heapUsed + external
  }
  const decoded = () => {
    const rows = Array.from({ length: 5000 }, (_, i) =>
      [`HG00000#1#contig${i}`, 0, 0, 100, '.', '.', 0, 0, 0, '+', 100]
        .concat(['.', '.', '.', '.'])
        .join('\t'),
    )
    // a unit's text is mostly of haplotypes that were not asked for
    const text = new TextDecoder().decode(
      new TextEncoder().encode(`${rows.join('\n')}\n${'x'.repeat(30_000_000)}`),
    )
    const none = new Float64Array(0)
    return parseLines(text.split('\n').slice(0, -1), {
      refName: SEQ,
      changes: {
        leave: none,
        rejoin: none,
        own: none,
        strands: new Uint8Array(),
      },
      holes: holesOn([], SEQ),
    })
  }
  decoded()
  const before = await used()
  const lines = decoded()
  const held = (await used()) - before
  expect(lines.names[0]).toBe('HG00000#1#contig0')
  expect(held / bytesOf(lines)).toBeGreaterThan(0.6)
  expect(held / bytesOf(lines)).toBeLessThan(1.6)
})

describe('what is refused', () => {
  const read = (
    files: Files,
    opts: { threshold?: number } = { threshold: 1000 },
  ) => whole(opened(files).file, { threshold: undefined, ...opts })

  test('a threshold that is missing, or under the floor', async () => {
    await expect(read(PAGE, {})).rejects.toThrow(TypeError)
    await expect(read(PAGE, { threshold: Number.NaN })).rejects.toThrow(
      TypeError,
    )
    await expect(read(PAGE, { threshold: 999 })).rejects.toThrow(RangeError)
    await expect(read(PAGE, { threshold: 999 })).rejects.toThrow(
      /threshold of 1000 or more, not 999/,
    )
  })

  test('forms of lines that were kept or left out by another rule than theirs', async () => {
    const forms = (tags: string, floorBp = 1000) => {
      const { file, handles } = opened({ ...PAGE, tags })
      handles.walks.stat = () => Promise.resolve({ size: 0 })
      return file.getFormsForRange(SEQ, 0, 20_000, { lines: { floorBp } })
    }
    expect((await forms('floor:i:1000 apart:i:50')).length).toBe(5)
    await expect(forms('floor:i:1000 apart:i:50', 999)).rejects.toThrow(
      /floorBp of 1000 or more, not 999/,
    )
    await expect(forms('floor:i:1000 apart:i:49')).rejects.toThrow(
      /under 49 bp apart, and forms join those under 50/,
    )
    await expect(forms('')).rejects.toThrow(NoLinesError)
  })

  test('an events file with no lines, or none at all', async () => {
    const files = { tags: '' }
    await expect(read(files)).rejects.toThrow(NoLinesError)
    await expect(read(files)).rejects.toThrow(/no lines/)
    expect(await opened(files).file.getLinesHeader()).toBeUndefined()
    const { handles } = opened(PAGE)
    const bare = new WalkFile({
      walksFilehandle: handles.walks,
      idxFilehandle: handles.idx,
    })
    expect(await bare.getLinesHeader()).toBeUndefined()
    await expect(whole(bare)).rejects.toThrow(/opened with no events file/)
  })

  test('an events file of another walk file', async () => {
    const files = { ...PAGE, walks: '0123456789abcdef' }
    await expect(read(files)).rejects.toThrow(EventsPairingError)
    await expect(opened(files).file.getLinesHeader()).rejects.toThrow(
      EventsPairingError,
    )
  })

  test('a header that states a floor and no apart, or no count', async () => {
    await expect(read({ ...PAGE, tags: 'floor:i:1000' })).rejects.toThrow(
      /no apart:i:/,
    )
    await expect(
      read({ ...PAGE, tags: 'floor:i:x apart:i:50' }),
    ).rejects.toThrow(/floor:i:x, which is not a count/)
  })

  test('a walk file whose reference passes a node twice', async () => {
    await expect(read({ ...PAGE, revisited: 3 })).rejects.toThrow(
      /revisited:i:3/,
    )
  })

  test.each([
    ['a change past the end', { changes: '19000 ++ 1001 0' }, /not a change/],
    ['no strands', { changes: '10000 + 2000 0' }, /not a change/],
    ['a column short', { changes: '10000 ++ 2000' }, /not a change/],
    ['a column that is no tag', { changes: '1 ++ 2 0 more' }, /not a change/],
    [
      'a change that is not there',
      { lines: 'A#1#a 0 0 20000 . . 0 0 0 + 20000 0 . . .' },
      /does not hold/,
    ],
    [
      'the other strand',
      {
        changes: '10000 -+ 2000 0',
        lines: 'A#1#a 0 0 18000 . . 0 0 0 + 20000 0 . . .',
      },
      /the strand it does not read/,
    ],
    [
      'a change behind it',
      {
        changes: '10000 ++ 2000 0',
        lines: 'A#1#a 0 0 18000 . . 0 0 11000 + 20000 0 . . .',
      },
      /ends where it starts, or before/,
    ],
    [
      'bp that do not add up',
      { lines: 'A#1#a 0 0 19999 . . 0 0 0 + 20000 . . . .' },
      /come to 20000 on the contig/,
    ],
    [
      'lists of two lengths',
      { lines: 'A#1#a 0 0 20000 . . 0 0 0 + 20000 . 0 1,1 1' },
      /not of one length/,
    ],
    [
      'folded bp past the last stretch',
      { lines: 'A#1#a 0 0 20000 . . 0 0 0 + 20000 . 1 1 1' },
      /past its last stretch/,
    ],
    [
      'a contig with two first rows',
      {
        lines: `A#1#a 0 0 100 . . 0 0 0 + 100 . . . .
                A#1#a 200 200 300 . . 0 0 200 + 300 . . . .`,
      },
      /states no missingBp/,
    ],
    [
      'more missing than there is',
      {
        lines: `A#1#a 0 0 100 . . 0 0 0 + 100 . . . .
                A#1#a 200 200 300 101 0 0 0 200 + 300 . . . .`,
      },
      /more bp missing/,
    ],
    [
      'a path of no haplotype',
      { lines: 'Z#1#a 0 0 20000 . . 0 0 0 + 20000 . . . .' },
      /no #haplotype line/,
    ],
  ] as [string, Files, RegExp][])(
    'a row with %s',
    async (_, files, message) => {
      await expect(read(files)).rejects.toThrow(WalkFormatError)
      await expect(read(files)).rejects.toThrow(message)
    },
  )
})

test('tags after the last column are read past', async () => {
  const { file } = opened({
    changes: '10000 ++ 2000 0 xy:i:3',
    lines: 'A#1#a 0 0 18000 . . 0 0 0 + 20000 0 . . . xy:Z:more zz:i:1',
  })
  const runs = await file.getLineRunsForRange('chr', 0, 20_000, {
    threshold: 1000,
  })
  expect(drawn(runs)).toEqual(['A#1#a 0-18000 edge 0>10000 12000>20000 edge'])
})

test('a sequence no line steps on has the reference alone', async () => {
  const runs = await whole(opened({}).file)
  expect(runs.walks.names).toEqual([SEQ])
  expect(runs.reference.names).toEqual(['0-20000'])
})

// An events file that gfa-to-tabix 6 wrote, before there were lines
test('a released events file has no lines, and its events are read as before', async () => {
  const DATA = new URL('../test_data/events/', import.meta.url).pathname
  const walks = `${DATA}events.GRCh38.walks.gz`
  const file = new WalkFile({
    walksPath: walks,
    eventsPath: `${walks}.events.gz`,
  })
  expect(await file.getLinesHeader()).toBeUndefined()
  await expect(
    file.getLineRunsForRange('chr', 0, 100, { threshold: 1000 }),
  ).rejects.toThrow(NoLinesError)
  const { sequences } = JSON.parse(
    readFileSync(`${walks}.events.json`, 'utf8'),
  ) as { sequences: { refName: string; all: unknown[] }[] }
  for (const { refName, all } of sequences) {
    const events = await file.getEvents(refName, { level: 'all' })
    expect(events?.events).toEqual(all)
  }
})
