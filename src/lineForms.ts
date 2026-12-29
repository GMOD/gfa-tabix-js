import { Followed, brokenFrom, byPath } from './lineRuns.ts'
import {
  departureKind,
  departureStretch,
  lacksContig,
} from './walkDeparture.ts'
import {
  STRUCTURAL_BP,
  isOnReference,
  jumpOf,
  overGap,
} from './walkDepartures.ts'

import type { DepartureEnds } from './walkDeparture.ts'
import type {
  ChainEvent,
  PathChain,
  WalkDeparturesOptions,
} from './walkDepartures.ts'
import type { HaplotypeLines, SequenceLines } from './walkLines.ts'

interface Span {
  start: number
  end: number
}

// A change that a line takes, or a break between two lines of its contig
interface Change extends DepartureEnds {
  hapStart: number
  missingBp: number
  nBp?: number
}

// A stretch that a line reads one way, from where it comes on to it, at `hapStart`
// on the contig, with the bp the file folded away in it
interface Stretch {
  from: number
  to: number
  reversed: boolean
  hapStart: number
  hapEnd: number
  added: number
  skipped: number
}

type Item = { change: Change } | { stretch: Stretch }

type On = Extract<ChainEvent, { kind: 'on' }>

type ReferenceGaps = readonly (readonly [number, number])[]

/**
 * A path's chain, put together from the changes and the stretches that a window
 * holds of it, in the path's order, as walkDepartures puts one together from a
 * cut's departures and fragments. Contig between two of them is not loaded, and
 * neither on the window nor jumping over it, unless the path comes back as far
 * along the reference as along its contig
 */
class ChainOfPath {
  readonly events: ChainEvent[] = []
  readonly jumps: PathChain['jumps'] = []
  readonly gaps: number[] = []
  // the stretch being followed, the last of `events`, and the place it has come
  // to on the reference and on the contig
  private on: On | undefined
  private pos = Number.NaN
  private hap = Number.NaN
  private readonly referenceGaps: ReferenceGaps

  constructor(referenceGaps: ReferenceGaps) {
    this.referenceGaps = referenceGaps
  }

  private start(pos: number, reversed: boolean) {
    this.on = { kind: 'on', lo: pos, hi: pos, reversed }
    this.events.push(this.on)
    this.pos = pos
  }

  // Reads on to `pos`, with `added` and `skipped` bp left out on the way
  private readTo(pos: number, added = 0, skipped = 0) {
    const { on } = this
    if (on) {
      on.lo = Math.min(on.lo, pos)
      on.hi = Math.max(on.hi, pos)
      if (added > 0 || skipped > 0) {
        on.added = (on.added ?? 0) + added
        on.skipped = (on.skipped ?? 0) + skipped
      }
    }
    this.pos = pos
  }

  private comeTo(pos: number, reversed: boolean, hap: number) {
    const { on } = this
    const bp = hap - this.hap
    if (on && bp > 0) {
      const onward = reversed ? this.pos - pos : pos - this.pos
      if (on.reversed === reversed && onward === bp) {
        this.readTo(pos)
      } else {
        this.events.push({ kind: 'own', bp, loaded: false })
        this.start(pos, reversed)
      }
    } else if (on?.reversed !== reversed) {
      this.start(pos, reversed)
    }
    this.hap = hap
  }

  // A run of N in the reference that a stretch reads over is a change that the file
  // folded away in it, since no other path steps N. It is a jump over the N here,
  // of which walkDepartures makes no call. What else was folded away is shared
  // among the parts of the stretch by their length
  stretch({ from, to, reversed, hapStart, hapEnd, added, skipped }: Stretch) {
    this.comeTo(from, reversed, hapStart)
    const inside = this.referenceGaps.filter(
      ([lo, hi]) => lo > Math.min(from, to) && hi < Math.max(from, to),
    )
    const gapBp = inside.reduce((bp, [lo, hi]) => bp + hi - lo, 0)
    const whole = Math.abs(to - from) - gapBp
    const skippedElse = Math.max(0, skipped - gapBp)
    let read = 0
    const readPart = (pos: number) => {
      const before = read
      read += Math.abs(pos - this.pos)
      const share = (all: number) =>
        Math.round((all * read) / whole) - Math.round((all * before) / whole)
      this.readTo(pos, share(added), share(skippedElse))
    }
    for (const [lo, hi] of reversed ? inside.toReversed() : inside) {
      const [near, far] = reversed ? [hi, lo] : [lo, hi]
      readPart(near)
      this.events.push({ kind: 'own', bp: 0 })
      this.jumps.push({ at: hapStart + Math.abs(near - from), lo, hi })
      this.start(far, reversed)
    }
    readPart(to)
    this.hap = hapEnd
  }

  // Bases for as many others, which the stretch being followed reads on over
  swap(d: Change) {
    this.comeTo(d.leavePos, d.leaveReversed, d.hapStart)
    this.readTo(d.rejoinPos, d.ownBp, d.ownBp)
    this.hap += d.ownBp
  }

  change(d: Change) {
    this.comeTo(d.leavePos, d.leaveReversed, d.hapStart)
    const gap = lacksContig(d)
    this.events.push({
      kind: 'own',
      bp: d.ownBp - (d.nBp ?? 0),
      at: d.hapStart,
      ...(gap ? { loaded: false, gap: true } : {}),
    })
    if (gap) {
      this.gaps.push(d.leavePos, d.rejoinPos)
    }
    if (departureKind(d) === 'forward') {
      this.jumps.push(jumpOf(d))
    }
    this.start(d.rejoinPos, d.rejoinReversed)
    this.hap += d.ownBp
  }
}

// Whether a change is a few bases for as many others, which no mark states: most
// of what a line holds where its changes lie too near each other to leave any out
const isSwap = (d: Change) =>
  d.ownBp < STRUCTURAL_BP &&
  !lacksContig(d) &&
  departureKind(d) === 'forward' &&
  Math.abs(d.rejoinPos - d.leavePos) === d.ownBp

// The break before line r of a path whose first is `first`, where there is one
function changeOfBreak(
  sequence: SequenceLines,
  lines: HaplotypeLines,
  r: number,
  first: number,
): Change | undefined {
  const broken = brokenFrom(sequence, lines, r, first)
  return (
    broken && {
      hapStart: broken.hapStart,
      ownBp: broken.leaves.own,
      missingBp: broken.leaves.missing,
      nBp: broken.leaves.n,
      leavePos: broken.leaves.pos,
      leaveReversed: broken.leaves.against === 1,
      rejoinPos: broken.rejoins.pos,
      rejoinReversed: broken.rejoins.against === 1,
    }
  )
}

// The stretches of a path's lines `first` up to `last` and the changes between
// them, in the path's order, and undefined for a line neither it nor the one after
// it reaches `span`
function* itemsOf(
  sequence: SequenceLines,
  line: Followed,
  [lines, first, last]: [HaplotypeLines, number, number],
  span: Span,
): Generator<Item | undefined> {
  const near = (r: number) =>
    r < last && lines.low[r]! - 1 < span.end && lines.high[r]! + 1 > span.start
  for (let r = first; r < last; r++) {
    if (!near(r) && !near(r + 1)) {
      yield undefined
    } else {
      const broken = changeOfBreak(sequence, lines, r, first)
      if (broken) {
        yield { change: broken }
      }
      line.follow(lines, r)
      const { n, lo, hi, own } = line
      let before: Stretch | undefined
      for (let k = 0; k < n; k++) {
        const reversed = line.against[k] === 1
        const { start, end, added, skipped } = line.part(k, lo[k]!, hi[k]!)
        const stretch: Stretch = {
          from: reversed ? hi[k]! : lo[k]!,
          to: reversed ? lo[k]! : hi[k]!,
          reversed,
          hapStart: start,
          hapEnd: end,
          added,
          skipped,
        }
        if (before) {
          yield {
            change: {
              hapStart: before.hapEnd,
              ownBp: own[k]!,
              missingBp: 0,
              leavePos: before.to,
              leaveReversed: before.reversed,
              rejoinPos: stretch.from,
              rejoinReversed: reversed,
            },
          }
        }
        yield { stretch }
        before = stretch
      }
    }
  }
}

// The reference that a stretch reads, or that a change is over
function spanOf(item: Item): [number, number] {
  if ('change' in item) {
    return departureStretch(item.change)
  }
  const { from, to } = item.stretch
  return from < to ? [from, to] : [to, from]
}

// The stretch from `pos` on, or up to it, with its share by length of what was
// folded away in it, whose places the file does not have
function cutAt(stretch: Stretch, pos: number, keeps: 'after' | 'before') {
  const { from, to, hapStart, hapEnd, added, skipped } = stretch
  const share = (pos - from) / (to - from)
  const of = (all: number) => Math.round(all * share)
  const hap = hapStart + of(hapEnd - hapStart)
  return keeps === 'after'
    ? {
        ...stretch,
        from: pos,
        hapStart: hap,
        added: added - of(added),
        skipped: skipped - of(skipped),
      }
    : {
        ...stretch,
        to: pos,
        hapEnd: hap,
        added: of(added),
        skipped: of(skipped),
      }
}

const within = (pos: number, { start, end }: Span) =>
  Math.min(end, Math.max(start, pos))

/**
 * Each path's chain over a window from the lines of an events file, for
 * chainsDepartures: every stretch of its lines on the window, every change over the
 * window, of whichever part of the contig, and what the path does between two of
 * these within `followBp` of the window. A longer way round is contig not loaded,
 * as it is in a cut, which holds the walk file's tiles over the window.
 *
 * A stretch is cut at the window's edge, as a cut's fragment is, but where it ends
 * at a change over the window. How far it goes on past the edge would decide which
 * way round the path is read (readsBackToFront), and an assembly can have 3 Mb
 * turned round between two runs of N: a skip in there is a skip all the same.
 *
 * What the file folded away in a stretch is in its event's `added` and `skipped`,
 * and so are the changes that swap a few bases for as many (isSwap), but for one
 * over a run of N in the reference
 */
export function* lineChains(
  sequence: SequenceLines,
  window: Span,
  {
    followBp,
    referenceGaps = [],
  }: WalkDeparturesOptions & { followBp: number },
): Generator<PathChain> {
  const followed = {
    start: window.start - followBp,
    end: window.end + followBp,
  }
  const gapsNear = referenceGaps.filter(
    ([start, end]) => start < followed.end && end > followed.start,
  )
  const line = new Followed(sequence)
  for (const path of byPath(sequence.lines, sequence.keep)) {
    const name = path[0].names[path[1]]!
    if (!isOnReference(name, sequence.refName)) {
      const chain = new ChainOfPath(gapsNear)
      const add = (item: Item) => {
        if ('stretch' in item) {
          chain.stretch(item.stretch)
        } else if (isSwap(item.change) && !isOverGap(item.change, gapsNear)) {
          chain.swap(item.change)
        } else {
          chain.change(item.change)
        }
      }
      // the last stretch on the window, which is whole if the path is followed to
      // the window again, and what the path does after it, or after the last
      // change there, while it is followed
      let last: Stretch | undefined
      let since: Item[] | undefined
      const lose = () => {
        if (last) {
          chain.stretch(cutAt(last, within(last.to, window), 'before'))
        }
        last = undefined
        since = undefined
      }
      for (const item of itemsOf(sequence, line, path, followed)) {
        const [lo, hi] = item ? spanOf(item) : [0, 0]
        if (item && lo < window.end && hi > window.start) {
          if (last) {
            chain.stretch(last)
          }
          since?.forEach(add)
          if ('change' in item) {
            last = undefined
            add(item)
          } else {
            const { stretch } = item
            last = since
              ? stretch
              : cutAt(stretch, within(stretch.from, window), 'after')
          }
          since = []
        } else if (item && lo >= followed.start && hi <= followed.end) {
          since?.push(item)
        } else {
          lose()
        }
      }
      lose()
      const { events, jumps, gaps } = chain
      if (events.length > 0) {
        yield { name, events, jumps, gaps }
      }
    }
  }
}

/**
 * The changes that run past an edge of the window from inside it, of the paths
 * `keeps` names, by which a read learns how far to widen
 */
export function changesAcross(
  sequence: SequenceLines,
  window: Span,
  keeps: (name: string) => boolean,
) {
  const { leave, rejoin, own, strands } = sequence.changes
  const across = new Map<number, Change>()
  const breaks: Change[] = []
  const crosses = (a: number, b: number) => {
    const [lo, hi] = a < b ? [a, b] : [b, a]
    return (
      (lo < window.start && hi >= window.start) ||
      (lo <= window.end && hi > window.end)
    )
  }
  for (const [lines, first, last] of byPath(sequence.lines, sequence.keep)) {
    if (keeps(lines.names[first]!)) {
      for (let r = first; r < last; r++) {
        const broken = changeOfBreak(sequence, lines, r, first)
        if (broken && crosses(broken.leavePos, broken.rejoinPos)) {
          breaks.push(broken)
        }
        for (let t = lines.takenAt[r]!; t < lines.takenAt[r + 1]!; t++) {
          const c = lines.taken[t]! >>> 1
          if (crosses(leave[c]!, rejoin[c]!) && !across.has(c)) {
            across.set(c, {
              hapStart: 0,
              ownBp: own[c]!,
              missingBp: 0,
              leavePos: leave[c]!,
              leaveReversed: (strands[c]! & 1) === 1,
              rejoinPos: rejoin[c]!,
              rejoinReversed: strands[c]! >> 1 === 1,
            })
          }
        }
      }
    }
  }
  return breaks.concat([...across.values()])
}

const isOverGap = (
  { leavePos, rejoinPos }: Change,
  referenceGaps: ReferenceGaps,
) =>
  overGap(
    Math.min(leavePos, rejoinPos),
    Math.max(leavePos, rejoinPos),
    referenceGaps,
  )
