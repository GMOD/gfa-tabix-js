import { LocalFile } from 'generic-filehandle2'

import { formContradictions } from './formsCheck.ts'
import { AmbiguousSequenceError } from './refNames.ts'
import {
  NO_CALL_STATE,
  crossedSpan,
  describeForm,
  formStateAt,
  structuralForms,
} from './structuralForms.ts'
import { HollowWalkFile, walkFileFrom, walkFileOf } from './testing.ts'
import { RegionTooLargeError, panSNHaplotypeOrSample } from './util.ts'
import {
  calledOver,
  chainDepartures,
  walkDepartures,
} from './walkDepartures.ts'
import { DepartureReadError } from './walkFile.ts'
import { walkCut } from './walkRows.ts'

import type { WalkDeparture } from './walkDeparture.ts'
import type {
  ChainEvent,
  Departure,
  HaplotypeDepartures,
  WalkDeparturesOptions,
} from './walkDepartures.ts'
import type { FormsProgress, WholeFormsForRange } from './walkFile.ts'
import type { WalkNode, WalkRun } from './walkRows.ts'

const R = 'GRCh38#0#chr1'

// R as nodes 1-6 of 100, 500, 100, 1000, 100 and 100 bp from 0, and nodes 50
// and up off R
const refLengths = [100, 500, 100, 1000, 100, 100]
const offR: Record<number, number> = { 50: 300, 51: 20, 52: 2000 }

function graphNodes() {
  const nodes = new Map<number, WalkNode>()
  let start = 0
  refLengths.forEach((length, i) => {
    nodes.set(i + 1, {
      refName: R,
      start,
      end: start + length,
      rank: 0,
      passes: 1,
      onWindow: true,
    })
    start += length
  })
  for (const [id, length] of Object.entries(offR)) {
    nodes.set(+id, {
      refName: 'off',
      start: 0,
      end: length,
      rank: 1,
      passes: 0,
      onWindow: false,
    })
  }
  return nodes
}

const refStartOf = (nodes: Map<number, WalkNode>, id: number) => {
  const node = nodes.get(id)
  return node?.rank === 0 ? node.start : NaN
}

// A walk's run through the cut: `+3` steps forward through node 3, `-3`
// against it, from `hapStart` on its contig. R holds every node forward and
// once unless `against` or `refStarts` say otherwise
function walk(
  name: string,
  steps: string,
  more: {
    hapStart?: number
    against?: number[]
    refStarts?: number[]
  } = {},
): WalkRun {
  const nodes = graphNodes()
  const parsed = steps
    .split(' ')
    .map(s => [+s.slice(1), s.startsWith('-')] as const)
  return {
    name,
    fragStart: 0,
    hapOffset: more.hapStart ?? 0,
    firstPiece: 0,
    pieceStarts: [],
    pieceChunks: [0],
    ids: Int32Array.from(parsed, ([id]) => id),
    rev: Uint8Array.from(parsed, ([, rev]) => (rev ? 1 : 0)),
    refStarts:
      more.refStarts === undefined
        ? Float64Array.from(parsed, ([id]) => refStartOf(nodes, id))
        : Float64Array.from(more.refStarts),
    against:
      more.against === undefined
        ? Uint8Array.from(parsed, ([, rev]) => (rev ? 1 : 0))
        : Uint8Array.from(more.against),
  }
}

// A record of `name`'s departure: `ownBp` of its own from `hapStart` on its
// contig, between the leave and rejoin breakpoints, `+700` along R at 700
// and `-600` against it
function record(
  name: string,
  hapStart: number,
  ownBp: number,
  leave: string,
  rejoin: string,
  missingBp = 0,
): WalkDeparture {
  return {
    name,
    hapStart,
    ownBp,
    missingBp,
    leavePos: +leave.slice(1),
    leaveReversed: leave.startsWith('-'),
    leavePasses: 1,
    rejoinPos: +rejoin.slice(1),
    rejoinReversed: rejoin.startsWith('-'),
    rejoinPasses: 1,
    fromSteps: false,
  }
}

// The cut of these runs over the whole of R, the departures inside each run
// computed from its steps and `records` those between runs, read for forms
function departuresOf(
  runs: WalkRun[],
  records: WalkDeparture[] = [],
  options?: WalkDeparturesOptions,
) {
  const nodes = graphNodes()
  const { fragments, departures } = walkCut(runs, nodes, R, records)
  return walkDepartures({ fragments, departures, nodes }, R, options)
}

const plain = {
  invertedBp: 0,
  repeatedBp: 0,
}
// the fields of a departure across contig the graph left out
const acrossGap = { ...plain, loaded: false, gap: true }

test('a walk along R departs nowhere and covers what it reaches', () => {
  expect(departuresOf([walk('A#1#c', '+1 +2 +3')])).toEqual([
    { haplotype: 'A#1', covered: [[0, 700]], departures: [] },
  ])
})

test('a skipped stretch of R is a deletion with no ALT', () => {
  const [a] = departuresOf([walk('A#1#c', '+1 +3')])
  expect(a!.departures).toEqual([
    { refStart: 100, refEnd: 600, altLength: 0, ...plain },
  ])
})

test('steps off R between abutting R steps insert at a point', () => {
  const [a] = departuresOf([walk('A#1#c', '+1 +50 +2')])
  expect(a!.departures).toEqual([
    { refStart: 100, refEnd: 100, altLength: 300, ...plain },
  ])
})

test('steps off R in place of a stretch of R replace it', () => {
  const [a] = departuresOf([walk('A#1#c', '+1 +50 +3')])
  expect(a!.departures).toEqual([
    { refStart: 100, refEnd: 600, altLength: 300, ...plain },
  ])
})

test('a stretch of R walked against it is ALT and inverted', () => {
  const [a] = departuresOf([walk('A#1#c', '+2 -3 +4')])
  expect(a!.departures).toEqual([
    {
      refStart: 600,
      refEnd: 700,
      altLength: 100,
      invertedBp: 100,
      repeatedBp: 0,
    },
  ])
})

test('a tandem copy keeps its cover and point departure, and lists the R it walks twice in passedTwice', () => {
  const [a] = departuresOf([walk('A#1#c', '+1 +2 +3 +2 +3 +4')])
  expect(a!.departures).toEqual([
    {
      refStart: 700,
      refEnd: 700,
      altLength: 600,
      invertedBp: 0,
      repeatedBp: 600,
      copied: [100, 700],
    },
  ])
  expect(a!.covered).toEqual([[0, 1700]])
  expect(a!.passedTwice).toEqual([[100, 700]])
  expect(calledOver(a!, 600, 700)).toBe(false)
  expect(calledOver(a!, 50, 750)).toBe(true)
})

test('adjacent tandem copies of single nodes have no call over a span each end of which they cross once, erring toward no call', () => {
  const [a] = departuresOf([walk('A#1#c', '+1 +2 +2 +3 +3 +4')])
  expect(a!.passedTwice).toEqual([[100, 700]])
  expect(calledOver(a!, 100, 600)).toBe(false)
})

test('steps two fragments of a path both hold count as one pass', () => {
  const [a] = departuresOf([
    walk('A#1#c', '+1 +2 +3'),
    walk('A#1#c', '+2 +3 +4', { hapStart: 100 }),
  ])
  expect(a).toEqual({ haplotype: 'A#1', covered: [[0, 1700]], departures: [] })
})

test('a stretch walked forward and again inverted, and a jump back over R on the reverse strand, are passes too', () => {
  const [a] = departuresOf([walk('A#1#c', '+1 +2 +3 +4 -4 -2 +5 +6')])
  expect(a!.covered).toEqual([[0, 1900]])
  expect(a!.passedTwice).toEqual([[100, 1700]])
  expect(calledOver(a!, 600, 700)).toBe(false)
})

test('a deletion walked again inside an inverted copy, AMY1’s shape, keeps whole cover and is called over a site holding the R it passes twice', () => {
  const [a] = departuresOf([walk('A#1#c', '+1 +2 +4 +50 -4 -2 +5')])
  expect(a).toEqual({
    haplotype: 'A#1',
    covered: [[0, 1800]],
    passedTwice: [[100, 1700]],
    departures: [
      { refStart: 600, refEnd: 700, altLength: 0, ...plain },
      {
        refStart: 1700,
        refEnd: 1700,
        altLength: 1800,
        invertedBp: 1500,
        repeatedBp: 0,
      },
    ],
  })
  expect(calledOver(a!, 50, 1750)).toBe(true)
  expect(calledOver(a!, 600, 700)).toBe(false)
})

// A#1's state at each site its forms read, beside B#1's walk
const statesOf = (a: string, b: string, window = { start: 0, end: 1900 }) => {
  const result = structuralForms(
    departuresOf([walk('A#1#c', a), walk('B#1#c', b)]),
    { window, floorBp: 50, minCarriers: 1 },
  )
  const form = result.forms.find(f => f.members.includes('A#1'))
  return result.sites.map((site, i) => [
    site.refStart,
    site.refEnd,
    form ? formStateAt(result, form, i) : 'unplaced',
  ])
}

test('forms state no call for a tandem copy at a site inside the R it walks twice', () => {
  expect(statesOf('+1 +2 +3 +2 +3 +4 +6', '+1 +2 +4 +5 +6')).toEqual([
    [600, 700, NO_CALL_STATE],
    [1700, 1800, '-100'],
  ])
})

test('forms state no call for a stretch walked forward and again inverted where another haplotype deletes inside it', () => {
  expect(statesOf('+1 +2 +3 +4 -4 -2 +5 +6', '+1 +2 +4 +5 +6')[0]).toEqual([
    600,
    700,
    NO_CALL_STATE,
  ])
})

test('forms call AMY1’s shape at a site holding the whole of the R it passes twice', () => {
  const [site] = statesOf('+1 +2 +4 +50 -4 -2 +5', '+1 +6')
  expect(site!.slice(0, 2)).toEqual([100, 1800])
  expect(site![2]).not.toBe(NO_CALL_STATE)
})

test('forms state no call for a copy touching the read’s edge, and call it clear of the edge', () => {
  const tandem = '+1 +2 +3 +2 +3 +4 +6'
  expect(statesOf(tandem, '+1 +4 +5 +6', { start: 100, end: 1900 })[0]).toEqual(
    [100, 700, NO_CALL_STATE],
  )
  expect(statesOf(tandem, '+1 +4 +5 +6')[0]!.slice(0, 2)).toEqual([100, 700])
  expect(statesOf(tandem, '+1 +4 +5 +6')[0]![2]).not.toBe(NO_CALL_STATE)
})

test('calledOver needs cover, and each twice-passed span it touches held whole and clear of the read’s edges', () => {
  const h = {
    covered: [[0, 10_000]] as [number, number][],
    passedTwice: [[1000, 3000]] as [number, number][],
  }
  const window = { start: 0, end: 10_000 }
  expect(calledOver(h, 500, 4000, window)).toBe(true)
  expect(calledOver(h, 1000, 3000, window)).toBe(true)
  expect(calledOver(h, 3000, 4000, window)).toBe(true)
  expect(calledOver(h, 1500, 2500, window)).toBe(false)
  expect(calledOver(h, 2000, 4000, window)).toBe(false)
  expect(calledOver(h, 1000, 4000, { start: 1000, end: 10_000 })).toBe(false)
  expect(calledOver(h, 1000, 4000, { start: 0, end: 3000 })).toBe(false)
  expect(calledOver({ covered: [[0, 900]] }, 500, 1000, window)).toBe(false)
  expect(
    calledOver(
      {
        covered: [
          [0, 1000],
          [1000, 2000],
        ],
      },
      500,
      1500,
      window,
    ),
  ).toBe(false)
})

test('calledOver answers 300 sites over 10,000 twice-passed spans at once', () => {
  const covered = Array.from({ length: 10_000 }, (_, k): [number, number] => [
    3 * k,
    3 * k + 2,
  ])
  const passedTwice = Array.from(
    { length: 10_000 },
    (_, k): [number, number] => [3 * k + 2, 3 * k + 3],
  )
  const window = { start: -1, end: 30_001 }
  const started = performance.now()
  const called = Array.from({ length: 300 }, (_, i) =>
    calledOver({ covered, passedTwice }, i * 100, i * 100 + 200, window),
  ).concat(calledOver({ covered, passedTwice }, 0, 30_000, window))
  expect(called.filter(Boolean)).toEqual([])
  expect(performance.now() - started).toBeLessThan(2000)
})

test('a walk reading R mostly reversed is read the other way round', () => {
  const [a] = departuresOf([walk('A#1#c', '-4 -50 -2 -1')])
  expect(a!.departures).toEqual([
    { refStart: 600, refEnd: 700, altLength: 300, ...plain },
  ])
  expect(a!.covered).toEqual([[0, 1700]])
})

const inversion = {
  refStart: 100,
  refEnd: 1700,
  altLength: 1600,
  invertedBp: 1600,
  repeatedBp: 0,
}

test('a walk forward at its flanks reads an inversion over most of the window as inverted', () => {
  const haplotypes = departuresOf([
    walk('A#1#c', '+1 -4 -3 -2 +5'),
    walk('B#1#c', '+1 +2 +3 +4 +5'),
    walk('C#1#c', '-5 -4 -3 -2 -1'),
    walk('D#1#c', '-5 +2 +3 +4 -1'),
  ])
  expect(haplotypes).toEqual([
    { haplotype: 'A#1', covered: [[0, 1800]], departures: [inversion] },
    { haplotype: 'B#1', covered: [[0, 1800]], departures: [] },
    { haplotype: 'C#1', covered: [[0, 1800]], departures: [] },
    { haplotype: 'D#1', covered: [[0, 1800]], departures: [inversion] },
  ])
  const { forms } = structuralForms(haplotypes, {
    window: { start: 0, end: 1800 },
  })
  expect(forms.map(f => [describeForm(f), f.members])).toEqual([
    ['ref', ['B#1', 'C#1']],
    ['inv 1.6kb', ['A#1', 'D#1']],
  ])
})

test('one flank is enough to tell an inversion from a walk stored back to front', () => {
  const [a, b, c] = departuresOf([
    walk('A#1#c', '+1 -4 -3 -2'),
    walk('B#1#c', '+2 +3 +4 -1'),
    walk('C#1#c', '-4 -3 -2 +5'),
  ])
  expect(a).toEqual({ haplotype: 'A#1', covered: [[0, 100]], departures: [] })
  expect(b).toEqual({ haplotype: 'B#1', covered: [[0, 100]], departures: [] })
  expect(c).toEqual({
    haplotype: 'C#1',
    covered: [[1700, 1800]],
    departures: [],
  })
})

// A chain's stretches on R, forward where lo is first, each two joined by bp
// of the path's own
const chainOf = (...events: ([number, number] | number)[]) =>
  events.map(e =>
    typeof e === 'number'
      ? { kind: 'own' as const, bp: e }
      : {
          kind: 'on' as const,
          lo: Math.min(e[0], e[1]),
          hi: Math.max(e[0], e[1]),
          reversed: e[0] > e[1],
        },
  )

// A chain as the same contig stored the other way gives it: its events in the
// other order, each stretch on the other strand
const twinOf = (events: ChainEvent[]) =>
  events
    .toReversed()
    .map(e => (e.kind === 'on' ? { ...e, reversed: !e.reversed } : e))

// What a chain reads as, in an order that does not depend on the order the
// reading lists it in
function readingOf(events: ChainEvent[]) {
  const { covered, departures } = chainDepartures(events)
  return {
    covered: covered.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]),
    departures: departures.map(d => JSON.stringify(d)).toSorted(),
  }
}

describe('a contig reads the same stored either way', () => {
  // a chain 14.2.1 read as two tandem copies one way and one the other
  const threeJumps = chainOf(
    [1_000_000, 1_000_600],
    0,
    [111_000, 113_000],
    1500,
    [141_000, 143_000],
    0,
    [134_000, 134_100],
  )

  test('a chain of three jumps reads as its twin does', () => {
    expect(readingOf(threeJumps)).toEqual(readingOf(twinOf(threeJumps)))
  })

  test('a visit over a deletion longer than the visit', () => {
    const visit = chainOf(
      [1000, 5000],
      0,
      [500_000, 501_000],
      0,
      [8000, 12_000],
    )
    expect(readingOf(visit)).toEqual(readingOf(twinOf(visit)))
    expect(chainDepartures(visit).departures).toEqual([
      { refStart: 5000, refEnd: 8000, altLength: 1000, ...plain },
    ])
  })

  test('a chain with as many bp each way that ends where it began reads as its twin does', () => {
    const tied = chainOf(
      [108_127, 108_227],
      0,
      [1_010_000, 1_009_500],
      1500,
      [110_627, 111_927],
      1760,
      [109_027, 108_127],
    )
    expect(readingOf(tied)).toEqual(readingOf(twinOf(tied)))
  })

  // chains of four to seven stretches, so three or more jumps: about half
  // of the stretches within 10 kb of one place and the rest near two places
  // far off, on a 500 bp grid with lengths that often repeat, so that visits
  // nest, overlap and tie
  test('on 200,000 random chains of three or more jumps', () => {
    let state = 12_345
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0
      let t = state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
    }
    const below = (n: number) => Math.floor(next() * n)
    const differing: string[] = []
    let visits = 0
    for (let k = 0; k < 200_000; k++) {
      const far = [100_000 + below(50_000), 2_000_000 + below(50_000)]
      const events: ChainEvent[] = []
      const stretches = 4 + below(4)
      for (let n = 0; n < stretches; n++) {
        const lo =
          next() < 0.5
            ? 1_000_000 + below(20) * 500
            : far[below(2)]! + below(80) * 500
        const length = next() < 0.3 ? 100 * (1 + below(20)) : 1 + below(3000)
        if (n > 0 && next() < 0.5) {
          events.push({
            kind: 'own',
            bp: next() < 0.5 ? 500 * (1 + below(6)) : 1 + below(3000),
          })
        }
        events.push({
          kind: 'on',
          lo,
          hi: lo + length,
          reversed: next() < 0.12,
        })
      }
      const reading = JSON.stringify(readingOf(events))
      visits += chainDepartures(events).covered.length > 1 ? 1 : 0
      if (reading !== JSON.stringify(readingOf(twinOf(events)))) {
        differing.push(JSON.stringify(events))
      }
    }
    expect(visits).toBeGreaterThan(10_000)
    expect(differing).toEqual([])
  }, 120_000)
})

describe('a visit to a far copy', () => {
  const visited = {
    haplotype: '',
    covered: [
      [1000, 9000],
      [500_000, 501_300],
    ],
    departures: [{ refStart: 5000, refEnd: 5000, altLength: 1400, ...plain }],
  }

  test('is sequence of the walk’s own where it leaves, not a deletion and a tandem copy of the R between', () => {
    expect(
      chainDepartures(
        chainOf([1000, 5000], 60, [500_000, 501_300], 40, [5000, 9000]),
      ),
    ).toEqual(visited)
  })

  test('reads the same on a contig stored against R', () => {
    expect(
      chainDepartures(
        chainOf([9000, 5000], 40, [501_300, 500_000], 60, [5000, 1000]),
      ),
    ).toEqual(visited)
  })

  test('replaces the R between where the walk returns further on', () => {
    expect(
      chainDepartures(
        chainOf([500_000, 600_000], 0, [1000, 2000], 0, [600_700, 700_000]),
      ),
    ).toEqual({
      haplotype: '',
      covered: [
        [500_000, 700_000],
        [1000, 2000],
      ],
      departures: [
        { refStart: 600_000, refEnd: 600_700, altLength: 1000, ...plain },
      ],
    })
  })

  test('to several copies in turn is one insertion, whichever strand it walks them on', () => {
    expect(
      chainDepartures(
        chainOf(
          [1000, 5000],
          0,
          [500_000, 501_000],
          0,
          [900_000, 900_500],
          0,
          [700_300, 700_000],
          0,
          [5000, 9000],
        ),
      ),
    ).toEqual({
      haplotype: '',
      covered: [
        [1000, 9000],
        [500_000, 501_000],
        [900_000, 900_500],
      ],
      departures: [
        {
          refStart: 5000,
          refEnd: 5000,
          altLength: 1800,
          invertedBp: 300,
          repeatedBp: 0,
        },
      ],
    })
  })

  test('keeps the departures the walk makes inside the copy', () => {
    expect(
      chainDepartures(
        chainOf(
          [1000, 5000],
          0,
          [500_000, 501_000],
          0,
          [501_200, 502_000],
          0,
          [5000, 9000],
        ),
      ).departures,
    ).toEqual([
      { refStart: 5000, refEnd: 5000, altLength: 1800, ...plain },
      { refStart: 501_000, refEnd: 501_200, altLength: 0, ...plain },
    ])
  })

  test('counts a change inside the copy once, in the length of the visit, where the walk passes that R in its place too', () => {
    const { departures } = chainDepartures(
      chainOf(
        [0, 5000],
        0,
        [500_000, 501_000],
        0,
        [501_200, 502_000],
        0,
        [5000, 600_000],
      ),
    )
    expect(departures).toEqual([
      { refStart: 5000, refEnd: 5000, altLength: 1800, ...plain },
    ])
  })

  test('is none where the stretch lies no further off than the contig there and back is long, as in a tandem copy', () => {
    expect(
      chainDepartures(chainOf([1000, 5000], 0, [2000, 5000], 0, [5000, 9000]))
        .departures,
    ).toEqual([
      {
        refStart: 5000,
        refEnd: 5000,
        altLength: 3000,
        invertedBp: 0,
        repeatedBp: 3000,
        copied: [2000, 5000],
      },
    ])
    expect(
      chainDepartures(
        chainOf([1000, 5000], 1000, [8000, 10_000], 0, [5000, 9000]),
      ).departures.map(d => [d.refStart, d.refEnd]),
    ).toEqual([
      [5000, 8000],
      [10_000, 10_000],
    ])
  })

  test('leaves what the walk does the other way round between leaving and returning as it was', () => {
    const { covered, departures } = chainDepartures([
      ...chainOf(
        [0, 2000],
        0,
        [2300, 2000],
        0,
        [2300, 10_000],
        0,
        [10_200, 30_000],
        0,
        [-90_000, -90_500],
      ),
      { kind: 'own', bp: 10, loaded: false },
      ...chainOf([31_000, 30_700]),
    ])
    expect(covered).toEqual([
      [0, 30_000],
      [-90_500, -90_000],
    ])
    expect(departures).toEqual([
      {
        refStart: 2000,
        refEnd: 2300,
        altLength: 300,
        invertedBp: 300,
        repeatedBp: 0,
      },
      { refStart: 10_000, refEnd: 10_200, altLength: 0, ...plain },
    ])
  })

  test('leaves a call over the R it jumps across, and none inside a copy the walk passes in its place too', () => {
    const [a] = departuresOf([walk('A#1#c', '+1 +2 +3 +4 +1 +5 +6')])
    expect(a).toEqual({
      haplotype: 'A#1',
      covered: [[0, 1900]],
      departures: [{ refStart: 1700, refEnd: 1700, altLength: 100, ...plain }],
      passedTwice: [[0, 100]],
    })
    expect(calledOver(a!, 700, 1700)).toBe(true)
    expect(calledOver(a!, 1700, 1700)).toBe(true)
    expect(calledOver(a!, 20, 80)).toBe(false)
  })
})

test('a point on R where a chain rejoins far ahead does not turn round the stretches it walks', () => {
  expect(
    chainDepartures([
      { kind: 'on', lo: 1000, hi: 1700, reversed: true },
      { kind: 'own', bp: 1 },
      { kind: 'on', lo: 100, hi: 999, reversed: true },
      { kind: 'own', bp: 5000 },
      { kind: 'on', lo: 9000, hi: 9000, reversed: false },
    ]),
  ).toEqual({
    haplotype: '',
    covered: [[100, 1700]],
    departures: [{ refStart: 999, refEnd: 1000, altLength: 1, ...plain }],
  })
})

test('a departure over contig the read did not load says so, and one the read holds whole does not', () => {
  expect(
    chainDepartures([
      { kind: 'on', lo: 0, hi: 100, reversed: false },
      { kind: 'own', bp: 80_000, loaded: false },
      { kind: 'on', lo: 79_000, hi: 80_000, reversed: false },
      { kind: 'own', bp: 300 },
      { kind: 'on', lo: 80_000, hi: 90_000, reversed: false },
    ]).departures,
  ).toEqual([
    {
      refStart: 100,
      refEnd: 79_000,
      altLength: 80_000,
      ...plain,
      loaded: false,
    },
    { refStart: 80_000, refEnd: 80_000, altLength: 300, ...plain },
  ])
})

test('a walk against R that departs and rejoins outside the cut covers what it walks', () => {
  expect(
    departuresOf(
      [walk('A#1#c', '-4 -3 -2')],
      [record('A#1#c', 1600, 50_000, '-100', '+90000')],
    ),
  ).toEqual([{ haplotype: 'A#1', covered: [[100, 1700]], departures: [] }])
})

test('a walk wholly inside an inversion reads as one stored back to front', () => {
  expect(departuresOf([walk('A#1#c', '-4 -3 -2')])).toEqual([
    { haplotype: 'A#1', covered: [[100, 1700]], departures: [] },
  ])
})

test('a walk forward throughout that ends before where it began is not turned around', () => {
  const [a] = departuresOf([walk('A#1#c', '+3 +4 +1 +2')])
  expect(a).toEqual({
    haplotype: 'A#1',
    covered: [[0, 1700]],
    departures: [
      {
        refStart: 1700,
        refEnd: 1700,
        altLength: 1700,
        invertedBp: 0,
        repeatedBp: 1700,
        copied: [0, 1700],
      },
    ],
  })
})

test('steps off R past either end of a walk are no departure', () => {
  expect(departuresOf([walk('A#1#c', '+51 +1 +2 +52')])).toEqual([
    { haplotype: 'A#1', covered: [[0, 600]], departures: [] },
  ])
  expect(departuresOf([walk('B#1#c', '+50 +52')])).toEqual([])
})

test("a haplotype's paths join into one list, the reference's are left out", () => {
  const result = departuresOf([
    walk(R, '+1 +2 +3 +4 +5 +6'),
    walk('A#1#c1', '+4 +6'),
    walk('A#1#c2', '+1 +50 +2'),
    walk('A#2#c1', '+1 +2'),
  ])
  expect(
    result.map(h => [h.haplotype, h.covered, h.departures.length]),
  ).toEqual([
    [
      'A#1',
      [
        [0, 600],
        [700, 1900],
      ],
      2,
    ],
    ['A#2', [[0, 600]], 0],
  ])
  expect(result[0]!.departures.map(d => [d.refStart, d.refEnd])).toEqual([
    [100, 100],
    [1700, 1800],
  ])
})

test('R that two paths of a haplotype cover, or a junction between them, has no call', () => {
  const [overlapping, abutting] = departuresOf([
    walk('A#1#c1', '+1 +2 +3 +4'),
    walk('A#1#c2', '+3 +4 +5'),
    walk('A#2#c1', '+1 +2'),
    walk('A#2#c2', '+3 +4'),
  ])
  expect(overlapping!.covered).toEqual([
    [0, 600],
    [1700, 1800],
  ])
  expect(abutting!.covered).toEqual([
    [0, 600],
    [600, 1700],
  ])
})

test('a departure with no step on the window is read from its record alone', () => {
  expect(departuresOf([], [record('A#1#c', 500, 0, '+100', '+1700')])).toEqual([
    {
      haplotype: 'A#1',
      covered: [[100, 1700]],
      departures: [{ refStart: 100, refEnd: 1700, altLength: 0, ...plain }],
    },
  ])
  expect(departuresOf([], [record('B#1#c', 500, 0, '-700', '-100')])).toEqual([
    {
      haplotype: 'B#1',
      covered: [[100, 700]],
      departures: [{ refStart: 100, refEnd: 700, altLength: 0, ...plain }],
    },
  ])
})

test("a departure across a contig's W lines states no change, since the graph lacks the sequence there", () => {
  const [a] = departuresOf(
    [walk('A#1#c', '+1 +2'), walk('A#1#c', '+3 +4', { hapStart: 5600 })],
    [record('A#1#c', 600, 5000, '+600', '+600', 5000)],
  )
  expect(a).toEqual({
    haplotype: 'A#1',
    covered: [[0, 1700]],
    departures: [{ refStart: 600, refEnd: 600, altLength: 5000, ...acrossGap }],
    gaps: [600, 600],
  })
})

test("a contig's second visit to the window is passed twice over the R both reach, a jump back over the contig the read does not hold between", () => {
  const [a] = departuresOf([
    walk('A#1#c', '+1 +2 +3'),
    walk('A#1#c', '+2 +3 +4', { hapStart: 5000 }),
  ])
  expect(a).toEqual({
    haplotype: 'A#1',
    covered: [[0, 1700]],
    departures: [
      {
        refStart: 700,
        refEnd: 700,
        altLength: 4900,
        invertedBp: 0,
        repeatedBp: 600,
        copied: [100, 700],
        loaded: false,
      },
    ],
    passedTwice: [[100, 700]],
  })
  expect(calledOver(a!, 200, 300)).toBe(false)
})

test('an inversion whose far end the read does not hold has no call on the R it walks against, where its one departure is not loaded', () => {
  const [a] = departuresOf(
    [
      walk('A#1#c', '-4', { hapStart: 110 }),
      walk('A#1#c', '+5 +6', { hapStart: 50_020 }),
    ],
    [
      record('A#1#c', 100, 10, '+100', '-1700'),
      record('A#1#c', 50_000, 20, '-200', '+1700'),
    ],
  )
  expect(a).toEqual({
    haplotype: 'A#1',
    covered: [[100, 1900]],
    departures: [
      {
        refStart: 100,
        refEnd: 1700,
        altLength: 49_920,
        invertedBp: 1000,
        repeatedBp: 0,
        loaded: false,
      },
    ],
  })
  expect(calledOver(a!, 800, 900)).toBe(false)
  expect(calledOver(a!, 1650, 1750)).toBe(false)
  expect(calledOver(a!, 1750, 1850)).toBe(true)
  expect(calledOver({ covered: a!.covered }, 800, 900)).toBe(true)
})

test("a contig's second visit that begins with a jump back from past the cut is passed twice over the R both reach", () => {
  const [a] = departuresOf(
    [
      walk('A#1#c', '+1 +2 +51 +4'),
      walk('A#1#c', '+2 +51 +4', { hapStart: 50_000 }),
    ],
    [record('A#1#c', 50_000, 0, '+90000', '+100')],
  )
  expect(a).toEqual({
    haplotype: 'A#1',
    covered: [[0, 90_000]],
    departures: [
      { refStart: 600, refEnd: 700, altLength: 20, ...plain },
      { refStart: 600, refEnd: 700, altLength: 20, ...plain },
      {
        refStart: 1700,
        refEnd: 90_000,
        altLength: 48_380,
        ...plain,
        loaded: false,
      },
      {
        refStart: 90_000,
        refEnd: 90_000,
        altLength: 89_900,
        invertedBp: 0,
        repeatedBp: 89_900,
        copied: [100, 90_000],
      },
    ],
    passedTwice: [[100, 1700]],
  })
})

test('a jump back covers none of the R between its ends, alone or chained to the walk after it', () => {
  const [alone, chained] = departuresOf(
    [
      walk('A#1#c', '+1 +2 +3', { hapStart: 5000 }),
      walk('B#1#c', '+1', { hapStart: 5000 }),
    ],
    [
      record('A#1#c', 100, 0, '+90000', '+50'),
      record('B#1#c', 5000, 0, '+90000', '+0'),
    ],
  )
  expect(alone).toEqual({
    haplotype: 'A#1',
    covered: [[0, 700]],
    departures: [
      {
        refStart: 50,
        refEnd: 50,
        altLength: 4950,
        invertedBp: 0,
        repeatedBp: 50,
        copied: [0, 50],
        loaded: false,
      },
      {
        refStart: 90_000,
        refEnd: 90_000,
        altLength: 89_950,
        invertedBp: 0,
        repeatedBp: 89_950,
        copied: [50, 90_000],
      },
    ],
  })
  expect(chained).toEqual({
    haplotype: 'B#1',
    covered: [[0, 100]],
    departures: [
      {
        refStart: 90_000,
        refEnd: 90_000,
        altLength: 90_000,
        invertedBp: 0,
        repeatedBp: 90_000,
        copied: [0, 90_000],
      },
    ],
  })
})

test('a walk that jumps back covers the R it walks on either side of the jump, not the R it never walks between', () => {
  const [a] = departuresOf([walk('A#1#c', '+3 +4 +1')])
  expect(a!.covered).toEqual([
    [0, 100],
    [600, 1700],
  ])
})

test('a walk against R throughout that jumps back covers what it walks, not the node it skips', () => {
  const [a] = departuresOf([walk('A#1#c', '-2 -1 -4')])
  expect(a!.covered).toEqual([
    [0, 600],
    [700, 1700],
  ])
})

test('a walk along R through a node R holds reversed stays on R', () => {
  expect(
    departuresOf([walk('A#1#c', '-2 +3 +4', { against: [0, 0, 0] })]),
  ).toEqual([{ haplotype: 'A#1', covered: [[100, 1700]], departures: [] }])
  const [a] = departuresOf([walk('A#1#c', '+1 +50 -3', { against: [0, 0, 0] })])
  expect(a).toEqual({
    haplotype: 'A#1',
    covered: [[0, 700]],
    departures: [{ refStart: 100, refEnd: 600, altLength: 300, ...plain }],
  })
})

test("a fragment's ends lie where their pass does, where R passes a node again", () => {
  const [a] = departuresOf(
    [walk('A#1#c', '+2 +4', { hapStart: 400, refStarts: [700, 1200] })],
    [record('A#1#c', 100, 300, '+100', '+700')],
  )
  expect(a).toEqual({
    haplotype: 'A#1',
    covered: [[100, 2200]],
    departures: [{ refStart: 100, refEnd: 700, altLength: 300, ...plain }],
  })
})

// A graph of P lines named `sample#contig`, with no haplotype field: the
// header lists H#c and H#d under H, and R#chr2 is the reference's
test('paths named with no haplotype field are their sample’s, so a forms cut lists the header’s haplotypes and no other', async () => {
  const walks = walkFileFrom(
    walkFileOf([
      '#walks format:i:8 tile:i:100',
      '#reference R',
      '#haplotype H',
      'R#chr1 0 ref R#chr1 0 0 0 3 2,2,2 6,6,6 .',
      'R#chr1 0 walk H#c 0 0 0 3 2 .',
      'R#chr1 0 walk H#d 0 0 0 1 6 .',
      'R#chr1 0 walk R#chr2 0 0 0 2 2 .',
    ]),
  )
  expect((await walks.getHeader()).haplotypes).toEqual(['H'])
  const forms = await walks.getFormsForRange('chr1', 0, 18)
  expect(forms.map(h => [h.haplotype, h.covered])).toEqual([['H', [[0, 12]]]])
  expect(panSNHaplotypeOrSample('H#c')).toBe('H')
  expect(panSNHaplotypeOrSample('H#1#c')).toBe('H#1')
  expect(panSNHaplotypeOrSample('H#1#c#0')).toBe('H#1')
  expect(panSNHaplotypeOrSample('chr1')).toBe('chr1')
})

describe('a forms cut', () => {
  const DATA = new URL('../test_data/', import.meta.url).pathname
  const reader = (name: string) => {
    const path = `${DATA}${name}.walks.gz`
    return new HollowWalkFile({
      walksFilehandle: new LocalFile(path),
      idxFilehandle: new LocalFile(`${path}.idx`),
    })
  }
  const region = { refName: 'chr', start: 0, end: 30 }
  const byHaplotype = (hs: HaplotypeDepartures[]) =>
    Object.fromEntries(
      hs
        .filter(h => h.covered.length > 0 || h.departures.length > 0)
        .map(h => [h.haplotype, h]),
    )
  const net = (h: HaplotypeDepartures) =>
    h.departures.reduce(
      (sum, d) => sum + d.altLength - (d.refEnd - d.refStart),
      0,
    )
  // the departures of a cut that reads every abridged walk in full
  const loaded = async (
    name: string,
    window: { refName: string; start: number; end: number },
  ) => {
    const walks = reader(name)
    const { references } = await walks.getHeader()
    const refName = await walks.getSequenceName(references[0]!, window.refName)
    const cut = await walks.getCutForRange(refName!, window.start, window.end, {
      links: 'none',
      unabridged: 'all',
    })
    return byHaplotype(
      walkDepartures(
        {
          fragments: cut.fragments,
          departures: cut.departures,
          nodes: cut.graph.nodes,
        },
        refName!,
      ),
    )
  }
  const unloaded = async (
    name: string,
    window: { refName: string; start: number; end: number },
  ) =>
    byHaplotype(
      await reader(name).getFormsForRange(
        window.refName,
        window.start,
        window.end,
      ),
    )

  test('reads unloaded pieces as the unabridged file gives them', async () => {
    const whole = await unloaded('unabridged.R', region)
    expect(await unloaded('abridged.R', region)).toEqual(whole)
    expect(Object.keys(whole).sort()).toEqual(['D#1', 'H#1', 'I#1', 'Q#0'])
  })

  test('reads no detail unit', async () => {
    const path = `${DATA}abridged.R.walks.gz`
    const data = new LocalFile(path)
    const details = new Set(
      (await reader('abridged.R').getUnits('R#0#chr'))
        .filter(u => u.kind === 'detail')
        .map(u => u.offset),
    )
    const read = data.read.bind(data)
    let detailReads = 0
    data.read = (length, position = 0, opts = {}) => {
      detailReads += details.has(position) ? 1 : 0
      return read(length, position, opts)
    }
    await new HollowWalkFile({
      walksFilehandle: data,
      idxFilehandle: new LocalFile(`${path}.idx`),
    }).getFormsForRange(region.refName, region.start, region.end)
    expect(details.size).toBeGreaterThan(0)
    expect(detailReads).toBe(0)
  })

  test('keeps to FORMS_STEP_BUDGET steps at least, whatever smaller budget its caller gives', async () => {
    expect(
      await reader('abridged.R').getFormsForRange(
        region.refName,
        region.start,
        region.end,
        { stepBudget: 3 },
      ),
    ).toEqual(
      await reader('abridged.R').getFormsForRange(
        region.refName,
        region.start,
        region.end,
      ),
    )
  })

  test('reads an unloaded walk as its loaded one when a piece of it lies in another tile', async () => {
    // X#1's pieces 0 and 2 are abridged in tile 0, and piece 1 between them
    // walks R in tile 10
    const window = { refName: 'c', start: 0, end: 36 }
    const whole = await loaded('interleaved.R', window)
    expect(net(whole['X#1']!)).toBe(84)
    expect(await unloaded('interleaved.R', window)).toEqual(whole)
  })

  // X#1 and Z#1 leave R from an abridged piece whose last steps are their
  // own, V#1 and T#1 rejoin across W lines into one whose first steps are
  // their own, Q#1 through a W line no piece holds, P#1 through a step on
  // another reference sequence, and S#1 rejoins reversed into a piece
  // against R
  test('reads each haplotype as its walks loaded when a departure covers own steps of an unloaded piece, or a piece runs against R', async () => {
    const window = { refName: 'c', start: 0, end: 36 }
    const whole = await loaded('ownends.R', window)
    expect(await unloaded('ownends.R', window)).toEqual(whole)
    expect(
      Object.keys(whole)
        .sort()
        .map(haplotype => [haplotype, net(whole[haplotype]!)]),
    ).toEqual([
      ['P#1', 70_110],
      ['Q#1', 70_028],
      ['S#1', 0],
      ['T#1', 70_008],
      ['V#1', 28],
      ['X#1', 18],
      ['Y#1', 40],
      ['Z#1', 10],
    ])
  })

  // L#1 starts with 30 bp of its own before R's 3 and M#1 ends with them
  // after it, at their contigs' ends, where no departure record covers them;
  // their pieces there are abridged
  test("reads each haplotype as its walks loaded when an unloaded piece holds its contig's first or last steps", async () => {
    const window = { refName: 'c', start: 0, end: 36 }
    const whole = await loaded('contigends.R', window)
    expect(whole).toEqual({
      'L#1': { haplotype: 'L#1', covered: [[12, 36]], departures: [] },
      'M#1': { haplotype: 'M#1', covered: [[0, 18]], departures: [] },
    })
    expect(await unloaded('contigends.R', window)).toEqual(whole)
    const fragments = async (unabridged: 'all' | 'none' = 'none') => {
      const cut = await reader('contigends.R').getCutForRange(
        'R#0#c',
        window.start,
        window.end,
        { unabridged },
      )
      return cut.fragments.map(f => [
        f.name,
        f.hapStart,
        f.hapEnd,
        f.trimmedBefore,
        f.trimmedAfter,
        [...f.refStarts].join(','),
      ])
    }
    expect(await fragments()).toEqual(await fragments('all'))
    expect(await fragments()).toEqual([
      ['R#0#c', 0, 36, 0, 0, '0,6,12,18,24,30'],
      ['M#1#c', 0, 18, 0, 30, '0,6,12'],
      ['L#1#c', 30, 54, 30, 0, '12,18,24,30'],
    ])
  })

  // R over five 2000 bp nodes in tile 0 and 1000 bp nodes from 10000
  // (drawnedge.R.gfa). H#1 walks R to 13000, runs 600 bp of its own, rejoins
  // R at 4000 and walks it again to 14000; its pieces in tile 10000 are
  // abridged. Over 10500-13500 the drawn stretch is 8000-15000, so the
  // piece after the rejoin starts outside it and the cut trims its first
  // steps. G#1's one abridged piece walks R from 10000 to 20000 and drops
  // 1000 bp of it for 300 of its own at 16000, past the drawn stretch
  test("chains a departure record's rejoin to an unloaded piece whose first steps lie outside the drawn stretch, and trims a piece reaching past it, as the loaded read does", async () => {
    const window = { refName: 'chr', start: 10_500, end: 13_500 }
    const whole = await loaded('drawnedge.R', window)
    expect(whole['H#1']).toEqual({
      haplotype: 'H#1',
      covered: [[4000, 14_000]],
      departures: [
        {
          refStart: 13_000,
          refEnd: 13_000,
          altLength: 9600,
          invertedBp: 0,
          repeatedBp: 9000,
          copied: [4000, 13_000],
        },
      ],
      passedTwice: [[8000, 13_000]],
    })
    expect(whole['G#1']).toEqual({
      haplotype: 'G#1',
      covered: [[8000, 15_000]],
      departures: [],
    })
    expect(await unloaded('drawnedge.R', window)).toEqual(whole)
  })

  // drawnedge.R's H#1 walks R over 4000-13000 twice, the copy crossing the
  // 10 kb tile edge, in pieces the file abridges
  const grid = Array.from({ length: 29 }, (_, i) => i * 1000).flatMap(start =>
    [500, 2500, 7000].map(width => ({
      refName: 'chr',
      start,
      end: Math.min(start + width, 30_000),
    })),
  )
  // the R of `h` covered once and not passed twice, inside start-end
  const onceInside = (
    h: HaplotypeDepartures | undefined,
    start: number,
    end: number,
  ) => {
    const out: [number, number][] = []
    for (const [lo, hi] of h?.covered ?? []) {
      let at = Math.max(lo, start)
      const stop = Math.min(hi, end)
      for (const [a, b] of h?.passedTwice ?? []) {
        if (a < stop && b > at) {
          if (a > at) {
            out.push([at, a])
          }
          at = Math.max(at, b)
        }
      }
      if (stop > at) {
        const last = out.at(-1)
        if (last?.[1] === at) {
          last[1] = stop
        } else {
          out.push([at, stop])
        }
      }
    }
    return out
  }

  test('in a file with revisited:i:0 every read holding a base sees its passes, so two windows give a haplotype the same R covered once on the range they share', async () => {
    const reads = await Promise.all(
      grid.map(async window => ({
        window,
        haplotypes: await unloaded('drawnedge.R', window),
      })),
    )
    const differing: string[] = []
    for (const a of reads) {
      for (const b of reads) {
        const start = Math.max(a.window.start, b.window.start)
        const end = Math.min(a.window.end, b.window.end)
        for (const haplotype of ['G#1', 'H#1']) {
          const ca = onceInside(a.haplotypes[haplotype], start, end)
          const cb = onceInside(b.haplotypes[haplotype], start, end)
          if (start < end && JSON.stringify(ca) !== JSON.stringify(cb)) {
            differing.push(
              `${haplotype} ${a.window.start}-${a.window.end} ${JSON.stringify(ca)} ${b.window.start}-${b.window.end} ${JSON.stringify(cb)}`,
            )
          }
        }
      }
    }
    expect(differing).toEqual([])
    expect(
      reads
        .filter(r => r.window.start >= 4000 && r.window.end <= 13_000)
        .flatMap(r =>
          onceInside(r.haplotypes['H#1'], r.window.start, r.window.end),
        ),
    ).toEqual([])
  })

  // turn.R.gfa: R over twenty 1000 bp nodes. H#1 walks R against it from
  // 15000 down to 2000, with 50 bp of its own for 8000-9000, runs 700 bp of
  // its own and walks R along it back up to 15000. Over 8500-11000 the turn
  // at 2000 lies outside the drawn stretch, so the cut lists no departure
  // there
  test('a walk that turns round outside the drawn stretch is passed twice and covered as a wider read sees it', async () => {
    const clip = (spans: [number, number][] = [], start = 8500, end = 11_000) =>
      spans.flatMap(([lo, hi]) =>
        lo < end && hi > start
          ? [[Math.max(lo, start), Math.min(hi, end)] as const]
          : [],
      )
    const narrow = await unloaded('turn.R', {
      refName: 'chr',
      start: 8500,
      end: 11_000,
    })
    const wide = await unloaded('turn.R', {
      refName: 'chr',
      start: 0,
      end: 20_000,
    })
    expect(wide['H#1']!.passedTwice).toEqual([[2000, 15_000]])
    expect(clip(narrow['H#1']!.passedTwice)).toEqual(
      clip(wide['H#1']!.passedTwice),
    )
    expect(clip(narrow['H#1']!.covered)).toEqual(clip(wide['H#1']!.covered))
  })

  const within = (spans: [number, number][] = [], start: number, end: number) =>
    spans.flatMap(([lo, hi]) =>
      lo < end && hi > start
        ? [[Math.max(lo, start), Math.min(hi, end)] as const]
        : [],
    )

  // turnrecord.R.gfa: R over twenty 1000 bp nodes, a tile each. H#1 walks R
  // to 2000, runs 300 bp of its own, walks R against it from 18000 down to
  // 13000, runs 700 bp of its own, walks R along it from 11000 to 14000 and
  // jumps to 17000. Over 12500-14500 the cut holds the pass against R from
  // 16000 and the pass along it to 14000, and the records of all three
  // departures
  test('a walk whose two passes end near each other in the read is covered as a wider read sees it', async () => {
    const narrow = await unloaded('turnrecord.R', {
      refName: 'chr',
      start: 12_500,
      end: 14_500,
    })
    const wide = await unloaded('turnrecord.R', {
      refName: 'chr',
      start: 0,
      end: 20_000,
    })
    expect(within(wide['H#1']!.covered, 12_500, 14_500)).toEqual([
      [12_500, 14_500],
    ])
    expect(within(narrow['H#1']!.covered, 12_500, 14_500)).toEqual([
      [12_500, 14_500],
    ])
    expect(within(wide['H#1']!.passedTwice, 12_500, 14_500)).toEqual([
      [13_000, 14_500],
    ])
    expect(within(narrow['H#1']!.passedTwice, 12_500, 14_500)).toEqual([
      [13_000, 14_500],
    ])
  })

  // unread.R.gfa: R over twenty 1000 bp nodes, a tile each. H#1 walks R from
  // 10000 to 16000, runs 700 bp of its own, walks 2000-3000 again, runs 50 bp
  // of its own and walks R from 12000 on. G#1 does the same with 70 bp of its
  // own at 3000 and R to 4000 before it leaves. Over 12500-15500 the cut
  // holds no piece of either between the rejoin at 2000 and the next leave
  test("a walk the read does not hold between one departure's rejoin and the next one's leave is covered as a wider read sees it", async () => {
    const narrow = await unloaded('unread.R', {
      refName: 'chr',
      start: 12_500,
      end: 15_500,
    })
    const wide = await unloaded('unread.R', {
      refName: 'chr',
      start: 0,
      end: 20_000,
    })
    for (const haplotype of ['H#1', 'G#1']) {
      expect(within(wide[haplotype]!.covered, 12_500, 15_500)).toEqual([
        [12_500, 15_500],
      ])
      expect(within(narrow[haplotype]!.covered, 12_500, 15_500)).toEqual([
        [12_500, 15_500],
      ])
      expect(within(wide[haplotype]!.passedTwice, 12_500, 15_500)).toEqual([
        [12_500, 15_500],
      ])
      expect(within(narrow[haplotype]!.passedTwice, 12_500, 15_500)).toEqual([
        [12_500, 15_500],
      ])
    }
  })

  test('an abridged read gives what the full read does, at every window of the grid', async () => {
    for (const window of grid) {
      expect(await unloaded('drawnedge.R', window)).toEqual(
        await loaded('drawnedge.R', window),
      )
    }
  })

  test('throws RegionTooLargeError past its byte budget', async () => {
    await expect(
      reader('abridged.R').getFormsForRange(
        region.refName,
        region.start,
        region.end,
        { byteBudget: 1 },
      ),
    ).rejects.toBeInstanceOf(RegionTooLargeError)
    expect(
      await reader('abridged.R').getFormsForRange(
        region.refName,
        region.start,
        region.end,
        { byteBudget: 1e9 },
      ),
    ).toEqual(
      await reader('abridged.R').getFormsForRange(
        region.refName,
        region.start,
        region.end,
      ),
    )
  })

  test('throws on a contig both haplotypes of a diploid reference sample hold', async () => {
    const window = { refName: 'chr1', start: 0, end: 40 }
    await expect(
      reader('dip.HG002').getFormsForRange(
        window.refName,
        window.start,
        window.end,
      ),
    ).rejects.toThrow(AmbiguousSequenceError)
    const named = await reader('dip.HG002').getFormsForRange(
      'HG002#1#chr1',
      window.start,
      window.end,
    )
    expect(named.map(h => h.haplotype)).toEqual(['HG00097#1'])
  })

  test('throws DepartureReadError past its departure byte budget', async () => {
    const window = { refName: 'chr1', start: 50, end: 55 }
    await expect(
      reader('span.GRCh38').getFormsForRange(
        window.refName,
        window.start,
        window.end,
        { departureByteBudget: 1 },
      ),
    ).rejects.toBeInstanceOf(DepartureReadError)
    expect(
      await reader('span.GRCh38').getFormsForRange(
        window.refName,
        window.start,
        window.end,
        {
          departureByteBudget: 1e9,
        },
      ),
    ).toEqual(
      await reader('span.GRCh38').getFormsForRange(
        window.refName,
        window.start,
        window.end,
      ),
    )
  })
})

// reach.R.gfa: R over 24 nodes of 500 bp. DEL#1 skips R's 2000-5000, and
// SWAP#1 skips it too and runs 3000 bp of its own at 5500, so its length is
// R's; REF#1 follows R
describe('a whole forms read', () => {
  const DATA = new URL('../test_data/', import.meta.url).pathname
  const reader = () =>
    new HollowWalkFile({
      walksFilehandle: new LocalFile(`${DATA}reach.R.walks.gz`),
      idxFilehandle: new LocalFile(`${DATA}reach.R.walks.gz.idx`),
    })
  const formsOf = (read: WholeFormsForRange) => {
    const result = structuralForms(read.haplotypes, { window: read })
    return {
      forms: result.forms.map(f => [f.members, describeForm(f)]),
      unplaced: result.unplaced,
      pastEdge: result.pastEdge,
    }
  }

  test('widens past a change crossing an edge until each change is read whole', async () => {
    const read = await reader().getWholeFormsForRange('c', 3000, 4000)
    expect([read.start, read.end, read.whole]).toEqual([1000, 6000, true])
    expect(formsOf(read)).toEqual({
      forms: [
        [['SWAP#1'], 'del 3kb, ins 3kb'],
        [['REF#1'], 'ref'],
        [['DEL#1'], 'del 3kb'],
      ],
      unplaced: [],
      pastEdge: [],
    })
  })

  test('past maxBp reads the range alone, where a change crossing its edge states nothing', async () => {
    const read = await reader().getWholeFormsForRange('c', 3000, 4000, {
      maxBp: 4000,
    })
    expect([read.start, read.end, read.whole]).toEqual([3000, 4000, false])
    expect(formsOf(read)).toEqual({
      forms: [[['REF#1'], 'ref']],
      unplaced: ['DEL#1', 'SWAP#1'],
      pastEdge: ['DEL#1', 'SWAP#1'],
    })
  })

  // unreadlong.R.gfa, unread.R.gfa with 9000 bp of its own on the way back, over 11500-12600: G#1's 8000 bp deletion crossing the start
  // lies beside a departure the read did not load, whose far end is 2000 bp
  // further off
  test('a departure not loaded that would widen the read past maxBp widens nothing, and the changes beside it are still read whole', async () => {
    const read = await new HollowWalkFile({
      walksFilehandle: new LocalFile(`${DATA}unreadlong.R.walks.gz`),
      idxFilehandle: new LocalFile(`${DATA}unreadlong.R.walks.gz.idx`),
    }).getWholeFormsForRange('chr', 11_500, 12_600, { maxBp: 11_000 })
    expect([read.start, read.end, read.whole]).toEqual([2000, 12_600, true])
  })

  // there G#1 leaves 4000 bp before its tandem copy for nodes 3 and 4, 8000 bp
  // off, with 2820 bp of contig between
  test('a visit to a far copy over the range crosses neither edge', async () => {
    const read = await new HollowWalkFile({
      walksFilehandle: new LocalFile(`${DATA}unread.R.walks.gz`),
      idxFilehandle: new LocalFile(`${DATA}unread.R.walks.gz.idx`),
    }).getWholeFormsForRange('chr', 11_500, 11_900, { maxBp: 4000 })
    expect([read.start, read.end, read.whole]).toEqual([11_500, 11_900, true])
    const g = read.haplotypes.find(h => h.haplotype === 'G#1')!
    expect(calledOver(g, 11_600, 11_800, read)).toBe(true)
  })

  test('reads a range no change crosses as getFormsForRange does', async () => {
    const read = await reader().getWholeFormsForRange('c', 6000, 9000)
    expect([read.start, read.end, read.whole]).toEqual([6000, 9000, true])
    expect(read.haplotypes).toEqual(
      await reader().getFormsForRange('c', 6000, 9000),
    )
  })

  test('reports each phase as it starts: records per widening, then fetching, cutting and departures per read', async () => {
    const heard: FormsProgress[] = []
    await reader().getWholeFormsForRange('c', 3000, 4000, {
      onProgress: p => heard.push(p),
    })
    expect(heard).toEqual([
      { phase: 'records', start: 3000, end: 4000 },
      { phase: 'records', start: 1000, end: 6000 },
      { phase: 'fetching', read: 1, start: 1000, end: 6000 },
      { phase: 'cutting', read: 1, start: 1000, end: 6000 },
      { phase: 'departures', read: 1, start: 1000, end: 6000 },
    ])
  })

  test('past maxBp reports the read of the range alone', async () => {
    const heard: FormsProgress[] = []
    await reader().getWholeFormsForRange('c', 3000, 4000, {
      maxBp: 4000,
      onProgress: p => heard.push(p),
    })
    expect(heard).toEqual([
      { phase: 'records', start: 3000, end: 4000 },
      { phase: 'records', start: 1000, end: 6000 },
      { phase: 'fetching', read: 1, start: 3000, end: 4000 },
      { phase: 'cutting', read: 1, start: 3000, end: 4000 },
      { phase: 'departures', read: 1, start: 3000, end: 4000 },
    ])
  })

  test('getFormsForRange reports its one read', async () => {
    const heard: FormsProgress[] = []
    await reader().getFormsForRange('c', 6000, 9000, {
      onProgress: p => heard.push(p),
    })
    expect(heard).toEqual([
      { phase: 'fetching', read: 1, start: 6000, end: 9000 },
      { phase: 'cutting', read: 1, start: 6000, end: 9000 },
      { phase: 'departures', read: 1, start: 6000, end: 9000 },
    ])
  })

  test('takes no widening from a deletion ending where the range starts or starting where it ends', async () => {
    const after = await reader().getWholeFormsForRange('c', 5000, 7000)
    expect([after.start, after.end, after.whole]).toEqual([5000, 7000, true])
    const before = await reader().getWholeFormsForRange('c', 1000, 2000)
    expect([before.start, before.end, before.whole]).toEqual([1000, 2000, true])
  })

  test('takes no widening from a haplotype it excludes', async () => {
    const read = await reader().getWholeFormsForRange('c', 3000, 4000, {
      exclude: ['DEL', 'SWAP'],
    })
    expect([read.start, read.end, read.whole]).toEqual([3000, 4000, true])
  })
})

// A#1#c leaves R at the end of node 1 and takes it up at `rejoin`, `ownBp` further
// along its contig, across a break the graph lacks the contig of, `nBp` of it N
const broken = (ownBp: number, rejoin: string, nBp?: number) => ({
  ...record('A#1#c', 100, ownBp, '+100', rejoin, ownBp),
  ...(nBp === undefined ? {} : { nBp }),
})

describe('contig the graph left out, a gap in its assembly or not', () => {
  test('makes the departure across it state no change, its N left out, with no call there', () => {
    const read = (d: WalkDeparture) => {
      const [a] = departuresOf(
        [walk('A#1#c', '+1'), walk('A#1#c', '+4 +5', { hapStart: 222 })],
        [d],
      )
      return [a!.departures, calledOver(a!, 200, 600), calledOver(a!, 800, 900)]
    }
    const skip = { refStart: 100, refEnd: 700 }
    expect(read({ ...broken(122, '+700'), missingBp: 0 })).toEqual([
      [{ ...skip, altLength: 122, ...plain }],
      true,
      true,
    ])
    for (const [d, altLength] of [
      [broken(122, '+700'), 122],
      [{ ...broken(122, '+700'), missingBp: 1 }, 122],
      [broken(122, '+700', 100), 22],
    ] as const) {
      expect(read(d)).toEqual([
        [{ ...skip, altLength, ...acrossGap }],
        false,
        true,
      ])
    }
  })

  test('is no call where its two sides meet at one point, though all of it is N, beside a haplotype with an insertion there', () => {
    const [a, i, p] = departuresOf(
      [
        walk('A#1#c', '+1'),
        walk('A#1#c', '+2 +3', { hapStart: 200 }),
        walk('I#1#c', '+1 +50 +2 +3'),
        walk('P#1#c', '+1 +2 +3'),
      ],
      [broken(100, '+100', 100)],
    )
    expect(a!.departures).toEqual([
      { refStart: 100, refEnd: 100, altLength: 0, ...acrossGap },
    ])
    expect([a, i, p].map(h => calledOver(h!, 100, 100))).toEqual([
      false,
      true,
      true,
    ])
    const { forms } = structuralForms([a!, i!, p!], {
      window: { start: 0, end: 700 },
      floorBp: 50,
      minCarriers: 1,
    })
    const together = forms.map(f => f.members)
    expect(together).toContainEqual(['P#1'])
    expect(together).toContainEqual(['I#1'])
  })

  // Minigraph-Cactus matches 1 to 4 bp between contig it left out and the next
  // jump: Rabacal-1 at TAIR10 Chr2:3,557,248 has 2 bp there after 482 kb
  test('takes a jump with it that lies under 50 bp of R from where the walk stops, on either side, and the next', () => {
    const read = (...ds: WalkDeparture[]) => departuresOf([], ds)[0]!
    const lacking = broken(5000, '+700')
    const changes = (h: HaplotypeDepartures) =>
      structuralForms(
        [h, { haplotype: 'B#1', covered: [[0, 1900]], departures: [] }],
        {
          window: { start: 0, end: 1900 },
          floorBp: 50,
          minCarriers: 1,
        },
      ).forms.flatMap(f => f.marks)
    const jumpAt = (hapStart: number, leave: number, rejoin: number) =>
      record('A#1#c', hapStart, 0, `+${leave}`, `+${rejoin}`)
    // 2 bp past it, and 49, but not 50
    for (const [matched, taken] of [
      [2, true],
      [49, true],
      [50, false],
    ] as const) {
      const at = 700 + matched
      const past = read(lacking, jumpAt(5100 + matched, at, 1700))
      expect(past.departures).toEqual([
        { refStart: 100, refEnd: 700, altLength: 5000, ...acrossGap },
        {
          refStart: at,
          refEnd: 1700,
          altLength: 0,
          ...(taken ? acrossGap : plain),
        },
      ])
      expect(past.gaps).toEqual(taken ? [100, 700, at, 1700] : [100, 700])
      expect(calledOver(past, 1000, 1100)).toBe(!taken)
      expect(changes(past)).toHaveLength(taken ? 0 : 1)
    }
    // before it, and one more on from there
    const before = read(jumpAt(20, 20, 40), jumpAt(40, 60, 98), {
      ...lacking,
      hapStart: 42,
    })
    expect(before.departures.map(d => d.gap)).toEqual([true, true, true])
    // without it both are as they were
    const alone = read(jumpAt(20, 20, 40), jumpAt(40, 60, 98))
    expect(alone.departures.map(d => d.gap)).toEqual([undefined, undefined])
    expect(alone.gaps).toBeUndefined()
  })

  test("takes one of the haplotype's other contigs too, as a point there has no call, but none past a small one", () => {
    const jump = record('A#1#d', 40, 0, '+702', '+1700')
    const [a, other] = departuresOf(
      [],
      [broken(5000, '+700'), jump, { ...jump, name: 'A#2#d' }],
    )
    expect(a!.departures.map(d => d.gap)).toEqual([true, true])
    expect(other!.departures.map(d => d.gap)).toEqual([undefined])
    const [b] = departuresOf(
      [],
      [
        broken(5000, '+700'),
        record('A#1#c', 5140, 0, '+740', '+760'),
        record('A#1#c', 5160, 0, '+780', '+1700'),
      ],
    )
    expect(b!.departures.map(d => d.gap)).toEqual([true, true, undefined])
  })

  test('is no call for an insertion where the walk stops at it or starts again past it, whichever way it goes on', () => {
    for (const [rejoin, steps] of [
      ['+700', '+4 +5'],
      ['-1700', '-4 -3'],
    ] as const) {
      const read = (d: WalkDeparture) => {
        const [a] = departuresOf(
          [walk('A#1#c', '+1'), walk('A#1#c', steps, { hapStart: 222 })],
          [d],
        )
        return a!
      }
      const lacking = broken(122, rejoin)
      expect(read({ ...lacking, missingBp: 0 }).gaps).toBeUndefined()
      expect(read(lacking).gaps).toEqual(read(broken(122, rejoin, 100)).gaps)
      const a = read(broken(122, rejoin, 100))
      expect(a.gaps).toEqual([100, Number(rejoin.slice(1))])
      expect([50, 100].map(at => calledOver(a, at, at))).toEqual([true, false])
      const [, i] = departuresOf([
        walk('B#1#c', '+1 +2'),
        walk('I#1#c', '+1 +50 +2'),
      ])
      const { sites, forms } = structuralForms([a, i!], {
        window: { start: 0, end: 600 },
        floorBp: 50,
        minCarriers: 1,
      })
      expect(sites.map(s => [s.refStart, s.refEnd])).toEqual([[100, 100]])
      expect(forms.map(f => f.members)).toEqual([['I#1']])
    }
  })

  // from node 1 to nodes 5 and 6, 1.6 kb off, and back to node 2: a visit to a far copy
  test('on the way to a far copy or inside it leaves the visit one, of no known length', () => {
    const steps = (gapAt: 'there' | 'inside') => {
      const [there, inside] = gapAt === 'there' ? [50, 0] : [0, 50]
      const gap = { missingBp: 50, nBp: 50 }
      const [a] = departuresOf(
        [
          walk('A#1#c', '+1'),
          walk('A#1#c', '+5', { hapStart: 100 + there }),
          walk('A#1#c', '+6', { hapStart: 200 + there + inside }),
          walk('A#1#c', '+2 +3', { hapStart: 350 }),
        ],
        [
          {
            ...record('A#1#c', 100, there, '+100', '+1700'),
            ...(there > 0 ? gap : {}),
          },
          {
            ...record('A#1#c', 200 + there, inside, '+1800', '+1800'),
            ...(inside > 0 ? gap : {}),
          },
          record('A#1#c', 350, 0, '+1900', '+100'),
        ],
      )
      return a!
    }
    for (const gapAt of ['there', 'inside'] as const) {
      const a = steps(gapAt)
      expect(a.departures).toContainEqual({
        refStart: 100,
        refEnd: 100,
        altLength: 200,
        ...acrossGap,
      })
      expect(a.departures.every(d => d.gap)).toBe(true)
      expect(calledOver(a, 300, 500)).toBe(true)
    }
  })

  test('of any length reads alike, since how many N there are is a placeholder', () => {
    const read = (nBp: number) =>
      ['+700', '+1700', '+100', '-1800'].map(rejoin =>
        departuresOf(
          [
            walk('A#1#c', '+1'),
            walk('A#1#c', rejoin === '-1800' ? '-5' : '+5', {
              hapStart: 122 + nBp,
            }),
            walk('A#1#c', '+2 +3', { hapStart: 222 + nBp }),
          ],
          [
            broken(22 + nBp, rejoin, nBp),
            record(
              'A#1#c',
              222 + nBp,
              0,
              rejoin === '-1800' ? '-1700' : '+1800',
              '+100',
            ),
          ],
        ),
      )
    expect(read(100_000)).toEqual(read(10))
  })

  test('joins no change beside it, nor two either side of it', () => {
    const insertion = (at: number) => ({
      refStart: at,
      refEnd: at,
      altLength: 300,
      ...plain,
    })
    const haplotype = (name: string, departures: Departure[], gaps = {}) => ({
      haplotype: name,
      covered: [[0, 1800]] as [number, number][],
      departures,
      ...gaps,
    })
    const read = [
      haplotype('P#1', []),
      haplotype('I#1', [insertion(100)]),
      haplotype(
        'A#1',
        [
          insertion(100),
          { refStart: 120, refEnd: 700, altLength: 0, ...acrossGap },
        ],
        { gaps: [120, 700] },
      ),
      haplotype(
        'B#1',
        [
          insertion(100),
          { refStart: 120, refEnd: 120, altLength: 0, ...acrossGap },
          insertion(140),
        ],
        { gaps: [120, 120] },
      ),
    ]
    const options = {
      window: { start: 0, end: 1800 },
      floorBp: 50,
      minCarriers: 1,
    }
    const result = structuralForms(read, options)
    expect(
      Object.fromEntries(
        result.forms.map(f => [
          f.members.join(),
          f.marks.map(m => m.altLength),
        ]),
      ),
    ).toEqual({
      'P#1': [],
      'I#1': [300],
      'A#1': [300],
      'B#1': [300, 300],
    })
    expect(formContradictions(read, result, options)).toEqual([])
  })

  test('widens no window to its far end', () => {
    const window = { start: 0, end: 500 }
    const past = { refStart: 400, refEnd: 9000, altLength: 0, ...plain }
    const reach = (d: Departure) =>
      crossedSpan(
        [{ haplotype: 'A#1', covered: [[0, 9000]], departures: [d] }],
        window,
      )
    expect(reach(past)).toEqual({ start: 0, end: 9000 })
    expect(reach({ ...past, loaded: false })).toEqual({ start: 0, end: 9000 })
    expect(reach({ ...past, ...acrossGap, loaded: false, gap: true })).toEqual(
      window,
    )
  })
})

describe('a run of N in the reference', () => {
  // N at 250-300, in node 2
  const referenceGaps: [number, number][] = [
    [20, 30],
    [250, 300],
  ]
  const read = (rejoin: string, options?: WalkDeparturesOptions) => {
    const [a] = departuresOf(
      [
        walk('A#1#c', '+1'),
        walk('A#1#c', rejoin === '+600' ? '+3 +4' : '+4', { hapStart: 122 }),
      ],
      [record('A#1#c', 100, 22, '+100', rejoin)],
      options,
    )
    return a!
  }

  test('makes the departure that leaves it out state no change, with no call there', () => {
    const skip = { refStart: 100, refEnd: 600, altLength: 22 }
    const known = read('+600')
    expect(known.departures).toEqual([{ ...skip, ...plain }])
    expect(calledOver(known, 100, 600)).toBe(true)
    const a = read('+600', { referenceGaps })
    expect(a.departures).toEqual([{ ...skip, ...acrossGap }])
    expect(a.gaps).toEqual([100, 600])
    expect(
      [
        [100, 200],
        [100, 100],
        [600, 700],
        [40, 90],
      ].map(([start, end]) => calledOver(a, start!, end!)),
    ).toEqual([false, false, true, true])
  })

  test('changes no departure beside it, and no walk along it', () => {
    for (const gap of [
      [90, 100],
      [700, 800],
      [30, 60],
    ] as [number, number][]) {
      expect(read('+700', { referenceGaps: [gap] })).toEqual(read('+700'))
    }
    // an insertion is a point, and leaves none of the reference out
    const insertion = () =>
      departuresOf([walk('I#1#c', '+1 +50 +2')], [], {
        referenceGaps: [[50, 150]],
      })
    expect(insertion()[0]!.departures).toEqual([
      { refStart: 100, refEnd: 100, altLength: 300, ...plain },
    ])
  })
})
