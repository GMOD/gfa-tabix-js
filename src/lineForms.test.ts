import { LocalFile } from 'generic-filehandle2'

import { lineChains } from './lineForms.ts'
import {
  haplotypeMarks,
  joinDepartures,
  structuralForms,
} from './structuralForms.ts'
import { calledOver } from './walkDepartures.ts'
import { WalkFile } from './walkFile.ts'
import { holesOn } from './walkLines.ts'

import type { HaplotypeDepartures } from './walkDepartures.ts'
import type { FormsForRangeOptions } from './walkFile.ts'
import type { SequenceLines } from './walkLines.ts'

const LINES = new URL('../test_data/lines/', import.meta.url).pathname
const FLOOR = 1000
const lines = { floorBp: FLOOR }
const referenceGaps: [number, number][] = [[57_000, 57_500]]

// lines/forms.R.gfa: R of 60,000 bp, and a haplotype for each kind of change
const opened = () => {
  const requests: string[] = []
  const handle = (name: string) => {
    const file = new LocalFile(`${LINES}${name}`)
    const read = file.read.bind(file)
    file.read = (length, position, opts) => {
      requests.push(name)
      return read(length, position, opts)
    }
    return file
  }
  const file = new WalkFile({
    walksFilehandle: handle('forms.R.walks.gz'),
    idxFilehandle: handle('forms.R.walks.gz.idx'),
    eventsFilehandle: handle('forms.events.gz'),
    eventsIdxFilehandle: handle('forms.events.gz.idx'),
  })
  return { file, requests }
}

type Window = [start: number, end: number]

const WINDOWS: Window[] = [
  [0, 60_000],
  [10_000, 35_000],
  [28_000, 42_000],
  [30_500, 39_500],
  [31_000, 32_000],
  [36_000, 60_000],
  [40_500, 44_000],
]

// All that a haplotype's row on a page is made of, in a window: its marks, the
// changes that no read shows whole, those over contig the graph lacks and where
// its walks stop at them, and whether it has a call, 250 bp by 250
function readingOf(h: HaplotypeDepartures, [start, end]: Window) {
  const window = { start, end }
  const marks = haplotypeMarks(h.departures, { floorBp: FLOOR, window })
  const inWindow = (d: { refStart: number; refEnd: number }) =>
    `${Math.max(d.refStart, start)}-${Math.min(d.refEnd, end)}`
  return {
    marks: marks.map(
      m => `${m.kind} ${m.refStart}-${m.refEnd} ${m.refLength}>${m.altLength}`,
    ),
    unread: joinDepartures(h.departures, 50)
      .filter(d => !d.loaded && d.refStart < end && d.refEnd > start)
      .map(inWindow),
    lacking: h.departures
      .filter(d => d.gap === true && d.refStart <= end && d.refEnd >= start)
      .map(inWindow),
    gaps: (h.gaps ?? []).filter(at => at >= start && at <= end),
    called: Array.from({ length: (end - start) / 250 }, (_, k) =>
      calledOver(h, start + k * 250, start + (k + 1) * 250, window) ? 1 : 0,
    ).join(''),
  }
}

const byName = (haplotypes: HaplotypeDepartures[], window: Window) =>
  Object.fromEntries(
    haplotypes
      .map(h => [h.haplotype, readingOf(h, window)] as const)
      .toSorted(([a], [b]) => (a < b ? -1 : 1)),
  )

test.each(WINDOWS)(
  'over %i-%i, every haplotype reads from the lines as from the walk file',
  async (start, end) => {
    const { file } = opened()
    const fromWalks = await file.getFormsForRange('c', start, end, {
      referenceGaps,
    })
    const fromLines = await file.getFormsForRange('c', start, end, {
      lines,
      referenceGaps,
    })
    expect(byName(fromLines, [start, end])).toEqual(
      byName(fromWalks, [start, end]),
    )
    const rows = (haplotypes: HaplotypeDepartures[]) =>
      structuralForms(haplotypes, { floorBp: FLOOR, window: { start, end } })
        .forms.map(({ members, key }) => `${members.toSorted().join()} ${key}`)
        .toSorted()
    expect(rows(fromLines)).toEqual(rows(fromWalks))
  },
)

test('each kind of change is there', async () => {
  const { file } = opened()
  const read = await file.getFormsForRange('c', 0, 60_000, {
    lines,
    referenceGaps,
  })
  const marks = Object.entries(byName(read, [0, 60_000])).map(
    ([name, h]) => [name, h.marks] as const,
  )
  expect(Object.fromEntries(marks)).toMatchInlineSnapshot(`
    {
      "AGAIN#1": [
        "deletion 28000-45000 17000>0",
        "duplication 50000-50000 0>45000",
      ],
      "BESIDE#1": [
        "deletion 58000-59500 1500>0",
      ],
      "BROKEN#1": [],
      "EQUAL#1": [],
      "GAIN#1": [
        "insertion 40000-40000 0>2500",
      ],
      "GROWN#1": [
        "replacement 20030-21240 40>1240",
      ],
      "LOSS#1": [
        "deletion 30000-33000 3000>0",
      ],
      "NEAR#1": [
        "replacement 48000-49500 1500>2900",
      ],
      "SAME#1": [],
      "SCAFFOLD#1": [],
      "SWAPS#1": [],
      "TURN#1": [
        "inversion 40000-45000 5000>5200",
      ],
      "VISIT#1": [
        "insertion 35000-35000 0>2000",
      ],
    }
  `)
})

test('a haplotype that passes the window and jumps over it elsewhere has no call there', async () => {
  const { file } = opened()
  const read = await file.getFormsForRange('c', 30_500, 39_500, { lines })
  const again = read.find(h => h.haplotype === 'AGAIN#1')!
  // it reads 5,000-28,000 again and jumps on to 45,000. The read has it from a
  // context before the window on
  expect(again.passedTwice).toEqual([[29_450, 45_000]])
  expect(calledOver(again, 34_000, 35_000)).toBe(false)
  const same = read.find(h => h.haplotype === 'SAME#1')!
  expect(calledOver(same, 34_000, 35_000)).toBe(true)
})

test('a skip in a contig that an assembly has turned round between two gaps is a skip', async () => {
  const { file } = opened()
  for (const opts of [{}, { lines }]) {
    const read = await file.getFormsForRange('c', 25_000, 38_000, opts)
    const { marks } = byName(read, [25_000, 38_000])['SCAFFOLD#1']!
    expect(marks).toEqual(['deletion 30000-33000 3000>0'])
  }
})

test('a change within a context of the window is listed, as from the walk file', async () => {
  const { file } = opened()
  // LOSS leaves out 30,000-33,000
  const lost = async (start: number, opts: FormsForRangeOptions) => {
    const read = await file.getFormsForRange('c', start, 40_000, opts)
    const { departures } = read.find(h => h.haplotype === 'LOSS#1')!
    return departures.map(d => d.refEnd - d.refStart)
  }
  for (const opts of [{}, { lines }]) {
    expect(await lost(33_900, opts)).toEqual([3000])
    expect(await lost(34_600, opts)).toEqual([])
  }
})

test('off the window, the lines have the bp that a cut lacks', async () => {
  const { file } = opened()
  const near = async (opts: FormsForRangeOptions) => {
    const read = await file.getFormsForRange('c', 47_000, 53_000, opts)
    const [mark] = haplotypeMarks(
      read.find(h => h.haplotype === 'NEAR#1')!.departures,
      { floorBp: FLOOR },
    )
    return [mark?.refStart, mark?.refEnd, mark?.altLength]
  }
  // the 200 bp that NEAR gains at 55,500 are in no departure over the window
  expect(await near({})).toEqual([48_000, 49_500, 2700])
  expect(await near({ lines })).toEqual([48_000, 49_500, 2900])
})

test('a few bases swapped for as many are no departure, but over a run of N in the reference', async () => {
  const { file } = opened()
  const departures = async (name: string, gaps?: [number, number][]) => {
    const opts = { lines, referenceGaps: gaps }
    const read = await file.getFormsForRange('c', 19_000, 40_000, opts)
    return read.find(h => h.haplotype === name)!.departures
  }
  expect(await departures('SWAPS#1')).toEqual([])
  expect(await departures('SWAPS#1', [[20_030, 20_031]])).toMatchObject([
    { refStart: 20_030, refEnd: 20_031, gap: true },
  ])
  // 2,000 bp of its own for 2,000 of the reference: no mark, and not aligned
  expect(await departures('EQUAL#1')).toMatchObject([
    { refStart: 36_000, refEnd: 38_000, altLength: 2000 },
  ])
  // 9,000 bp of its contig are not in the graph, 1,000 of them N
  expect(await departures('BROKEN#1')).toMatchObject([
    { refStart: 26_000, refEnd: 36_000, altLength: 8000, gap: true },
  ])
})

test('a read of whole changes widens as far from the lines, with no request', async () => {
  const { file, requests } = opened()
  const exclude = ['AGAIN', 'TURN', 'VISIT']
  const fromLines = await file.getWholeFormsForRange('c', 32_000, 34_000, {
    lines,
    exclude,
  })
  const { start, end, whole } = await opened().file.getWholeFormsForRange(
    'c',
    32_000,
    34_000,
    { exclude },
  )
  expect([start, end, whole]).toEqual([29_000, 34_000, true])
  expect(fromLines).toMatchObject({ start, end, whole })
  const before = requests.length
  await file.getWholeFormsForRange('c', 41_000, 44_000, { lines })
  expect(requests.length).toBe(before)
})

test('a read inside an inversion widens to hold it, and one of a jump to a far copy to hold both', async () => {
  const { file } = opened()
  const widened = async (
    [start, end]: Window,
    but: string,
    opts: FormsForRangeOptions,
  ) => {
    const names = ['AGAIN', 'TURN', 'VISIT', 'LOSS']
    const read = await file.getWholeFormsForRange('c', start, end, {
      ...opts,
      exclude: names.filter(name => name !== but),
    })
    return [read.start, read.end]
  }
  for (const opts of [{}, { lines }]) {
    // TURN has 40,000-45,000 the other way round
    expect(await widened([41_500, 43_000], 'TURN', opts)).toEqual([
      39_000, 46_000,
    ])
    // VISIT leaves for 5,000 at 35,000
    expect(await widened([32_000, 34_000], 'VISIT', opts)).toEqual([
      4000, 36_000,
    ])
  }
})

test('a change too wide to be read whole does not keep the others from it', async () => {
  const { file } = opened()
  // AGAIN jumps from 28,000 to 45,000, and LOSS leaves out 30,000-33,000
  const read = await file.getWholeFormsForRange('c', 32_000, 36_000, {
    lines,
    maxBp: 10_000,
    exclude: ['TURN', 'VISIT'],
  })
  expect(read).toMatchObject({ start: 29_000, end: 36_000, whole: true })
})

test('a floor under the lines of the file is refused', async () => {
  const { file } = opened()
  await expect(
    file.getFormsForRange('c', 0, 60_000, { lines: { floorBp: 50 } }),
  ).rejects.toThrow(RangeError)
  await expect(
    file.getFormsForRange('c', 0, 60_000, {
      lines: {} as { floorBp: number },
    }),
  ).rejects.toThrow(RangeError)
})

// A path that reads `reads` in turn, each from one place on the reference to the
// other, with `own` bp of its own before it, as the lines of a file have it
interface Read {
  from: number
  to: number
  own?: number
}

const on = (from: number, to: number, own = 0): Read => ({ from, to, own })

function linesOf(reads: Read[]): SequenceLines {
  const against = reads.map(r => Number(r.to < r.from))
  const steps = reads.slice(1).map((r, i) => ({ before: reads[i]!, r, i }))
  const bp = reads.reduce((sum, r) => sum + Math.abs(r.to - r.from) + r.own!, 0)
  const places = reads.flatMap(r => [r.from, r.to]).sort((a, b) => a - b)
  const one = (value: number) => Float64Array.of(value)
  return {
    header: { floor: 1000, apart: 50 },
    refName: 'R#0#c',
    length: 1_000_000,
    holes: holesOn([], 'R#0#c'),
    keep: undefined,
    changes: {
      leave: Float64Array.from(steps, s => s.before.to),
      rejoin: Float64Array.from(steps, s => s.r.from),
      own: Float64Array.from(steps, s => s.r.own!),
      strands: Uint8Array.from(
        steps,
        s => against[s.i]! + 2 * against[s.i + 1]!,
      ),
    },
    lines: [
      {
        names: ['A#1#a'],
        start: one(0),
        end: one(bp),
        missing: one(Number.NaN),
        n: one(Number.NaN),
        lead: one(0),
        tail: one(0),
        enter: one(reads[0]!.from),
        against: Uint8Array.of(against[0]!),
        exit: one(reads.at(-1)!.to),
        lastAgainst: Uint8Array.of(against.at(-1)!),
        low: one(places[0]!),
        high: one(places.at(-1)!),
        takenAt: Uint32Array.of(0, steps.length),
        taken: Uint32Array.from(steps, s => 2 * s.i),
        foldedAt: Uint32Array.of(0, 0),
        foldedIn: new Uint32Array(),
        foldedAdded: new Float64Array(),
        foldedSkipped: new Float64Array(),
      },
    ],
  }
}

// Its chain over [10,000, 20,000), followed 5,000 bp from there: `from>to` or
// `to<from` for reference with the bp left out in it, `+bp` for its own and `?bp`
// for contig not loaded
function chainOf(reads: Read[], gaps?: [number, number][]) {
  const [chain] = lineChains(
    linesOf(reads),
    { start: 10_000, end: 20_000 },
    { followBp: 5000, referenceGaps: gaps },
  )
  return {
    events: chain?.events.map(e =>
      e.kind === 'own'
        ? `${e.loaded === false ? '?' : '+'}${e.bp}`
        : [
            e.reversed ? `${e.hi}<${e.lo}` : `${e.lo}>${e.hi}`,
            ...(e.added === undefined ? [] : [`+${e.added}-${e.skipped}`]),
          ].join(' '),
    ),
    jumps: chain?.jumps.map(j => `${j.at}: ${j.lo}-${j.hi}`),
  }
}

describe('what a path does off the window', () => {
  const back = [on(0, 15_000), on(22_000, 23_000)]

  test('is there while it is near by', () => {
    const reads = [...back, on(23_500, 24_000), on(16_000, 40_000)]
    expect(chainOf(reads).events).toEqual([
      '10000>15000',
      '+0',
      '22000>23000',
      '+0',
      '23500>24000',
      '+0',
      '16000>20000',
    ])
  })

  test('is not loaded further off, but for where each change over the window ends', () => {
    const reads = [
      on(0, 15_000),
      on(50_000, 51_000),
      on(60_000, 62_000, 700),
      on(70_000, 71_000),
      on(16_000, 40_000),
    ]
    expect(chainOf(reads).events).toEqual([
      '10000>15000',
      '+0',
      '50000>50000',
      '?4700',
      '71000>71000',
      '+0',
      '16000>20000',
    ])
  })

  test('is read on over where it comes back as far along the reference', () => {
    // 1,000 bp left out and 1,000 more of its own
    const reads = [
      on(0, 15_000),
      on(50_000, 51_000),
      on(52_000, 53_000),
      on(53_000, 54_000, 1000),
      on(16_000, 40_000),
    ]
    expect(chainOf(reads).events).toEqual([
      '10000>15000',
      '+0',
      '50000>54000',
      '+0',
      '16000>20000',
    ])
  })

  test('is left out before it comes to the window and after it is gone', () => {
    const reads = [
      on(21_000, 22_000),
      on(23_000, 24_000),
      on(1000, 15_000),
      on(2000, 4000),
      on(6000, 8000),
    ]
    expect(chainOf(reads).events).toEqual([
      '24000>24000',
      '+0',
      '1000>15000',
      '+0',
      '2000>2000',
    ])
  })
})

describe('a few bases swapped for as many', () => {
  const reads = [on(0, 12_000), on(12_003, 12_020, 3), on(12_021, 30_000, 1)]

  test('are in the stretch they are on, both ways round', () => {
    expect(chainOf(reads)).toEqual({ events: ['10000>20000 +4-4'], jumps: [] })
    const back = reads
      .map((r, i) => on(r.to, r.from, reads[i + 1]?.own))
      .toReversed()
    expect(chainOf(back)).toEqual({ events: ['20000<10000 +4-4'], jumps: [] })
  })

  test('are a change where one is a run of N in the reference', () => {
    expect(chainOf(reads, [[12_000, 12_003]])).toEqual({
      events: ['10000>12000', '+3', '12003>20000 +1-1'],
      jumps: ['12000: 12000-12003'],
    })
  })
})

test('a stretch is in two at each run of N in the reference inside it', () => {
  const gaps: [number, number][] = [
    [12_000, 12_500],
    [14_000, 14_100],
    [90_000, 90_100],
  ]
  expect(chainOf([on(0, 30_000)], gaps)).toEqual({
    events: ['10000>12000', '+0', '12500>14000', '+0', '14100>20000'],
    jumps: ['12000: 12000-12500', '14000: 14000-14100'],
  })
  expect(chainOf([on(30_000, 0)], gaps)).toEqual({
    events: ['20000<14100', '+0', '14000<12500', '+0', '12000<10000'],
    jumps: ['15900: 14000-14100', '17500: 12000-12500'],
  })
})

// The same path with `added` and `skipped` bp folded away in its first stretch
function foldedIn(reads: Read[], added: number, skipped: number) {
  const held = linesOf(reads)
  const [path] = held.lines
  Object.assign(path!, {
    foldedAt: Uint32Array.of(0, 1),
    foldedIn: Uint32Array.of(0),
    foldedAdded: Float64Array.of(added),
    foldedSkipped: Float64Array.of(skipped),
    end: Float64Array.of(path!.end[0]! + added - skipped),
  })
  return held
}

test('what else was folded away with a run of N is shared by the length of the parts', () => {
  // 900 bp skipped, 500 of them N, 100 bp before the stretch ends
  const reads = [on(12_000, 16_600), on(18_000, 30_000)]
  const [chain] = lineChains(
    foldedIn(reads, 0, 900),
    { start: 10_000, end: 20_000 },
    { followBp: 5000, referenceGaps: [[16_000, 16_500]] },
  )
  const parts = chain!.events.map(e =>
    e.kind === 'on' ? [e.lo, e.hi, e.skipped ?? 0] : e.bp,
  )
  expect(parts).toEqual([
    [12_000, 16_000, 390],
    0,
    [16_500, 16_600, 10],
    0,
    [18_000, 20_000, 0],
  ])
})

test('a stretch cut at both edges has its share of what was folded away in it', () => {
  const held = foldedIn([on(0, 40_000)], 800, 400)
  const window = { start: 10_000, end: 20_000 }
  const [chain] = lineChains(held, window, { followBp: 5000 })
  expect(chain!.events).toEqual([
    {
      kind: 'on',
      lo: 10_000,
      hi: 20_000,
      reversed: false,
      added: 200,
      skipped: 100,
    },
  ])
})
