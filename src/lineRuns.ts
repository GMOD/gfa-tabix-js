import { adjacentSteps, departureStretch } from './walkDeparture.ts'
import { END_KINDS } from './walkRuns.ts'

import type { HaplotypeLines, SequenceLines } from './walkLines.ts'
import type { EndKind, WalkEnds, WalkRuns } from './walkRuns.ts'

/**
 * What was folded away in each stretch of a LineRuns, a row per stretch, as
 * graph-fold's foldRuns takes it: the bp the walk adds in it and the bp of
 * reference it skips there, over all the changes left out, whose places the file
 * does not have. A stretch's `bp` hold what is skipped and not what is added
 */
export interface LineFoldedAway {
  kind: 'totals'
  // the read's `threshold`: a fold at less would miss changes and not say so
  threshold: number
  // a fold has to join changes with under this many bp of reference between
  // them, no more and no fewer, to draw what it draws of the walk file
  apart: number
  addedBp: Float64Array
  skippedBp: Float64Array
}

/**
 * A window's runs from the lines of an events file, in the shape
 * WalkFile.getRunsForRange gives them, for a caller that folds them at
 * `threshold` bp or more. They are the walk file's but for these:
 *
 * - The changes a fold at `threshold` has no use for are not there, but for some
 *   that the window's edge cuts. A stretch runs on over them, and `foldedAway`
 *   has their bp
 * - `hapStarts` is where on its contig the walk comes on to each stretch, which
 *   is exact at every change
 * - Where the window's edge cuts a stretch, the file does not say on which side of
 *   it the bp folded away in it lie. The part in the window has the share of them
 *   that it has of the stretch's length. So those bp are not exact there, and nor
 *   is where on the contig the edge is, a fragment's `starts` or `ends`
 * - A stretch goes on over a hole in the reference, since what was folded away in
 *   it can't be told apart on either side. Its `bp` leave the hole out, so it ends
 *   the bp of `holes` in it further on than `starts` and `bp` add up to
 * - `drawn` is the window and its context to the base, and `reference` has a node
 *   from each place where a stretch starts or ends to the next, named
 *   `<start>-<end>`. No node of the graph has that name
 * - `leadBp` and `tailBp` are at most `context`
 */
export interface LineRuns extends Omit<WalkRuns, 'foldedAway'> {
  // the file's: a change under this many bp may not be here at any `threshold`
  floor: number
  stretches: WalkRuns['stretches'] & { hapStarts: Float64Array }
  foldedAway: LineFoldedAway
}

const EDGE = END_KINDS.indexOf('edge')
const NOWHERE = END_KINDS.indexOf('nowhere')

const kindOf = (kind: EndKind) => END_KINDS.indexOf(kind)

const FLOATS = [
  'starts',
  'bp',
  'offBefore',
  'hapStarts',
  'addedBp',
  'skippedBp',
] as const

// Typed columns of one length that grow as rows are pushed
class Stretches {
  n = 0
  private size = 1024
  starts = new Float64Array(this.size)
  bp = new Float64Array(this.size)
  offBefore = new Float64Array(this.size)
  hapStarts = new Float64Array(this.size)
  addedBp = new Float64Array(this.size)
  skippedBp = new Float64Array(this.size)
  against = new Uint8Array(this.size)

  // a row's number, its columns 0
  push() {
    if (this.n === this.size) {
      this.resize(this.size * 2)
    }
    return this.n++
  }

  private resize(size: number) {
    for (const key of FLOATS) {
      const next = new Float64Array(size)
      next.set(this[key].subarray(0, this.n))
      this[key] = next
    }
    const next = new Uint8Array(size)
    next.set(this.against.subarray(0, this.n))
    this.against = next
    this.size = size
  }

  columns() {
    this.resize(this.n)
    const { starts, bp, against, offBefore, hapStarts } = this
    const { addedBp, skippedBp } = this
    const loaded = new Uint8Array(this.n).fill(1)
    return {
      stretches: { starts, bp, against, offBefore, loaded, hapStarts },
      foldedBp: { addedBp, skippedBp },
    }
  }
}

// The step a fragment's end departs from or to, off the fragment
interface Far {
  pos: number
  against: number
  own: number
  missing: number
  n: number
}

class Ends {
  kinds: number[] = []
  pos: number[] = []
  reversed: number[] = []
  ownBp: number[] = []
  missingBp: number[] = []
  nBp: number[] = []

  push(kind: number, own: number, far?: Far) {
    this.kinds.push(kind)
    this.pos.push(far ? far.pos : Number.NaN)
    this.reversed.push(far ? far.against : 0)
    this.ownBp.push(own)
    this.missingBp.push(far ? far.missing : 0)
    this.nBp.push(far ? far.n : 0)
  }

  columns(): WalkEnds {
    return {
      kinds: Uint8Array.from(this.kinds),
      pos: Float64Array.from(this.pos),
      reversed: Uint8Array.from(this.reversed),
      ownBp: Float64Array.from(this.ownBp),
      missingBp: Float64Array.from(this.missingBp),
      nBp: Float64Array.from(this.nBp),
    }
  }
}

// How many of `sorted` are under `value`, or no more than it with `orAt`
function countBelow(sorted: number[], value: number, orAt: boolean) {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid]! < value || (orAt && sorted[mid] === value)) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  return lo
}

const ascending = (a: number, b: number) => a - b

// Where runs of one strand start on the reference, or end, in order, and the
// number each run has in the walk
interface RunPlaces {
  at: number[]
  run: number[]
}

const noPlaces = (): RunPlaces => ({ at: [], run: [] })

function inOrder({ at, run }: RunPlaces): RunPlaces {
  const order = [...at.keys()].sort((a, b) => at[a]! - at[b]!)
  return { at: order.map(i => at[i]!), run: order.map(i => run[i]!) }
}

/**
 * Where the runs of a walk start and end on the reference with the holes left out,
 * by strand. The walk is the lines of a contig that can be joined into one: those
 * with no N between them
 */
class WalkEndsOfRuns {
  count = 0
  readonly marks: number[] = []
  readonly starts = [noPlaces(), noPlaces()]
  readonly ends = [noPlaces(), noPlaces()]

  add(strand: number, start: number, end: number) {
    const run = this.count++
    for (const [places, pos] of [
      [this.starts[strand]!, start],
      [this.ends[strand]!, end],
    ] as const) {
      this.marks.push(pos)
      places.at.push(pos)
      places.run.push(run)
    }
  }

  sorted() {
    this.marks.sort(ascending)
    for (const strand of [0, 1]) {
      this.starts[strand] = inOrder(this.starts[strand]!)
      this.ends[strand] = inOrder(this.ends[strand]!)
    }
    return this
  }
}

/**
 * One line as its stretches in its own order, the arrays reused from line to
 * line: stretch k reads [lo, hi), `own` bp after the stretch before it, which it
 * comes from by change `by`, from `hap` on the contig, and the file folded away
 * `added` and `skipped` bp in it. They are drawn as `drawn` stretches, the m-th
 * of them stretches `first[m]` up to `first[m + 1]` with the changes between
 * those folded away
 */
export class Followed {
  n = 0
  drawn = 0
  first: number[] = []
  lo: number[] = []
  hi: number[] = []
  against: number[] = []
  own: number[] = []
  by: number[] = []
  hap: number[] = []
  added: number[] = []
  skipped: number[] = []
  private readonly sequence: SequenceLines

  constructor(sequence: SequenceLines) {
    this.sequence = sequence
  }

  private add(
    from: number,
    to: number,
    against: number,
    own: number,
    by: number,
  ) {
    const k = this.n++
    this.lo[k] = against === 1 ? to : from
    this.hi[k] = against === 1 ? from : to
    this.against[k] = against
    this.own[k] = own
    this.by[k] = by
    this.added[k] = 0
    this.skipped[k] = 0
  }

  // the bp of the reference from `from` to `to`, below 0 where `to` is before it
  read(from: number, to: number) {
    const bp = this.sequence.holes.between(from, to)
    return to - from - (to < from ? -bp : bp)
  }

  follow(lines: HaplotypeLines, r: number) {
    const { leave, rejoin, own, strands } = this.sequence.changes
    const { taken, takenAt, foldedAt, foldedIn } = lines
    const last = takenAt[r + 1]!
    this.n = 0
    let pos = lines.enter[r]!
    let against = lines.against[r]!
    let before = lines.lead[r]!
    let by = -1
    for (let t = takenAt[r]!; t < last; t++) {
      const turned = (taken[t]! & 1) === 1
      const c = taken[t]! >>> 1
      this.add(pos, turned ? rejoin[c]! : leave[c]!, against, before, by)
      pos = turned ? leave[c]! : rejoin[c]!
      against = turned ? 1 - (strands[c]! & 1) : strands[c]! >> 1
      before = own[c]!
      by = c
    }
    this.add(pos, lines.exit[r]!, against, before, by)
    for (let f = foldedAt[r]!; f < foldedAt[r + 1]!; f++) {
      const k = foldedIn[f]!
      this.added[k] = lines.foldedAdded[f]!
      this.skipped[k] = lines.foldedSkipped[f]!
    }
    let hap = lines.start[r]!
    for (let k = 0; k < this.n; k++) {
      hap += this.own[k]!
      this.hap[k] = hap
      hap +=
        this.read(this.lo[k]!, this.hi[k]!) + this.added[k]! - this.skipped[k]!
    }
    for (let k = 0; k <= this.n; k++) {
      this.first[k] = k
    }
    this.drawn = this.n
  }

  // Whether stretch k reads on the way the one before it does, from where that
  // ends or further on
  private readsOn(k: number) {
    return (
      this.against[k] === this.against[k - 1] &&
      (this.against[k] === 1
        ? this.read(this.hi[k]!, this.lo[k - 1]!) >= 0
        : this.read(this.hi[k - 1]!, this.lo[k]!) >= 0)
    )
  }

  // the reference that the change before stretch k of a run skips
  skips(k: number): [number, number] {
    return this.against[k] === 1
      ? [this.hi[k]!, this.lo[k - 1]!]
      : [this.hi[k - 1]!, this.lo[k]!]
  }

  // The first stretch of each of the line's runs, and one past the last's end
  private runStarts() {
    const runAt = [0]
    for (let k = 1; k < this.n; k++) {
      if (!this.readsOn(k)) {
        runAt.push(k)
      }
    }
    runAt.push(this.n)
    return runAt
  }

  // Puts where the line's runs start and end in `walk`
  addRuns(walk: WalkEndsOfRuns) {
    const { lo, hi, against } = this
    const runAt = this.runStarts()
    for (let run = 0; run + 1 < runAt.length; run++) {
      const from = runAt[run]!
      const to = runAt[run + 1]! - 1
      const [low, high] = against[from] === 1 ? [to, from] : [from, to]
      walk.add(against[from]!, this.read(0, lo[low]!), this.read(0, hi[high]!))
    }
  }

  /**
   * Folds away what a fold at `threshold` has no use for, by the rule the file's
   * writer keeps changes by at its floor ("What is folded away" in the format's
   * page). That rule asks of a group of changes how much it adds and skips, and
   * where the runs lie of the walk the line is in, which no folding moves. So doing
   * it again at more bp leaves what doing it once would. A group not wholly on
   * `window`, or near its edge, stays, for the window cuts it. The line's first run is
   * number `base` of `walk`.
   */
  fold(
    threshold: number,
    window: { start: number; end: number },
    { marks, starts, ends }: WalkEndsOfRuns,
    base: number,
  ) {
    const { apart } = this.sequence.header
    const { n, lo, hi, against, own } = this
    const flat = (pos: number) => this.read(0, pos)
    const runAt = this.runStarts()
    // Whether an earlier run than `run`, of its strand, stops in its stretch k,
    // or where that ends; or a later one begins there, or where k starts. An end
    // of `run` is no such place, and one inside a group is near that group, which
    // stays for it
    const cutIn = (k: number, run: number, earlier: boolean) => {
      const strand = against[k]!
      const places = ((strand === 1) === earlier ? starts : ends)[strand]!
      const [low, high] = [flat(lo[k]!), flat(hi[k]!)]
      const withHigh = (strand === 0) === earlier
      const isEnd = k === (earlier ? runAt[run + 1]! - 1 : runAt[run]!)
      const from = countBelow(places.at, low, withHigh || isEnd)
      const to = countBelow(places.at, high, withHigh && !isEnd)
      for (let i = from; i < to; i++) {
        const other = places.run[i]! - base
        if (earlier ? other < run : other > run) {
          return true
        }
      }
      return false
    }
    const foldable = (first: number, next: number, run: number) => {
      let adds = 0
      let skips = 0
      let from = Infinity
      let to = -Infinity
      for (let k = first; k < next; k++) {
        const [a, b] = this.skips(k)
        adds += own[k]!
        skips += this.read(a, b)
        from = Math.min(from, a)
        to = Math.max(to, b)
      }
      if (
        adds >= threshold ||
        skips >= threshold ||
        from < window.start + apart ||
        to > window.end - apart
      ) {
        return false
      }
      const [left, right] = [flat(from), flat(to)]
      const near = marks[countBelow(marks, left - apart, true)]
      const strand = against[first]!
      return (
        !(near !== undefined && near < right + apart) &&
        // the run it is in starts below it and stops above it, and so does one
        // that reads that reference again
        countBelow(starts[strand]!.at, right, false) -
          countBelow(ends[strand]!.at, left, true) ===
          1 &&
        // a fold cuts a run back to where an earlier one stopped, or where a
        // later one begins, and what is folded away in the stretch it cuts can't
        // be told apart
        !cutIn(next - 1, run, true) &&
        !cutIn(first - 1, run, false)
      )
    }
    this.drawn = 0
    for (let run = 0; run + 1 < runAt.length; run++) {
      const end = runAt[run + 1]!
      let first = runAt[run]! + 1
      this.first[this.drawn++] = first - 1
      for (let k = first; k < end; k++) {
        if (k + 1 === end || this.read(lo[k]!, hi[k]!) >= apart) {
          for (
            const stays = !foldable(first, k + 1, run);
            first <= k;
            first++
          ) {
            if (stays) {
              this.first[this.drawn++] = first
            }
          }
        }
      }
    }
    this.first[this.drawn] = n
  }

  /**
   * The part of stretch k over [from, to): its share by length of the bp the file
   * folded away in the stretch, and where on the contig it starts and ends. That
   * is exact at an end the stretch has too
   */
  part(k: number, from: number, to: number) {
    const [lo, hi] = [this.lo[k]!, this.hi[k]!]
    const [allAdded, allSkipped, hap] = [
      this.added[k]!,
      this.skipped[k]!,
      this.hap[k]!,
    ]
    const bp = this.read(from, to)
    if (from === lo && to === hi) {
      return {
        added: allAdded,
        skipped: allSkipped,
        start: hap,
        end: hap + bp + allAdded - allSkipped,
      }
    }
    const whole = this.read(lo, hi)
    const before =
      this.against[k] === 1 ? this.read(to, hi) : this.read(lo, from)
    const share = (all: number, at: number) => Math.floor((all * at) / whole)
    const shareOf = (all: number) =>
      share(all, before + bp) - share(all, before)
    const added = shareOf(allAdded)
    // a walk reads some of a stretch
    const skipped = Math.min(bp - 1, shareOf(allSkipped))
    const start =
      before + bp === whole
        ? hap + before + allAdded - allSkipped - added + skipped
        : hap + before + share(allAdded, before) - share(allSkipped, before)
    return { added, skipped, start, end: start + bp + added - skipped }
  }
}

/**
 * The runs of [start, end) and `context` past each end of it.
 *
 * Which fragments a line is in follows from the line and the window alone:
 *
 * - With `contained`, a fragment for each time the line is on the window: it ends
 *   where the line steps on to reference off it. Own sequence between two steps
 *   on the window splits nothing, whatever its length
 * - Without it, one fragment, from the line's first base on the window to its last,
 *   with all it reads between them, off the window too
 */
export function lineRuns(
  sequence: SequenceLines,
  {
    start,
    end,
    context,
    contained,
    threshold,
  }: {
    start: number
    end: number
    context: number
    contained: boolean
    threshold: number
  },
): LineRuns {
  const { refName, holes, changes, header, keep } = sequence
  const window = {
    start: Math.max(0, start - context),
    end: Math.min(sequence.length, end + context),
  }
  const segments = betweenHoles(
    holes,
    window.start,
    window.end,
    sequence.length,
  )
  const drawn = {
    refName,
    start: segments[0]?.start ?? Number.NaN,
    end: segments.at(-1)?.end ?? Number.NaN,
  }
  const names: string[] = []
  const starts: number[] = []
  const ends: number[] = []
  const trimmedBefore: number[] = []
  const trimmedAfter: number[] = []
  const offsets = [0]
  const leadBp: number[] = []
  const tailBp: number[] = []
  const before = new Ends()
  const after = new Ends()
  const out = new Stretches()
  const departing = new Departing(sequence, window)
  // the places where a stretch in the window starts or ends, as which changes
  // bound one and the ends of lines
  const bounding = new Uint8Array(changes.leave.length)
  const places: number[] = []
  const line = new Followed(sequence)
  // where on the contig the last stretch pushed ends
  let hapEnd = 0

  // the line over [from, to), one way from its stretch `head` to its stretch
  // `foot` with what lies between those folded away
  const pushStretch = (
    [head, foot]: [number, number],
    [from, to]: [number, number],
    own: number,
  ) => {
    const row = out.push()
    out.starts[row] = from
    out.bp[row] = line.read(from, to)
    out.against[row] = line.against[head]!
    out.offBefore[row] = own
    for (let k = head; k <= foot; k++) {
      const part = line.part(
        k,
        Math.max(line.lo[k]!, from),
        Math.min(line.hi[k]!, to),
      )
      out.addedBp[row]! += part.added
      out.skippedBp[row]! += part.skipped
      if (k > head) {
        const [left, right] = line.skips(k)
        out.addedBp[row]! += line.own[k]!
        out.skippedBp[row]! += line.read(left, right)
      } else {
        out.hapStarts[row] = part.start
      }
      hapEnd = part.end
    }
  }

  // an end at `at`, on a stretch read `against`, of a fragment that has `readBp`
  // of its line off the reference past it
  const pushEnd = (
    table: Ends,
    leading: boolean,
    at: number,
    against: number,
    readBp: number,
    far: Far | undefined,
  ) => {
    const pastDrawn = (pos: number) =>
      (against === 1) === leading ? pos >= drawn.end : pos <= drawn.start
    if (far) {
      const beyond = far.against === against && pastDrawn(far.pos)
      table.push(kindOf(beyond ? 'beyond' : 'elsewhere'), far.own, far)
    } else if (pastDrawn(at)) {
      table.push(EDGE, Number.NaN)
    } else {
      table.push(NOWHERE, readBp)
    }
  }

  for (const segment of segments) {
    const { start: low, end: high, from, to } = segment
    names.push(refName)
    starts.push(low)
    ends.push(high)
    trimmedBefore.push(low - from)
    trimmedAfter.push(to - high)
    leadBp.push(0)
    tailBp.push(0)
    const row = out.push()
    out.starts[row] = low
    out.bp[row] = high - low
    out.hapStarts[row] = low
    offsets.push(out.n)
    pushEnd(before, true, low, 0, 0, undefined)
    pushEnd(after, false, high, 0, 0, undefined)
  }
  for (const [lines, first, last] of byPath(sequence.lines, keep)) {
    const fragments = names.length
    const onDrawn = (r: number) =>
      lines.low[r]! < drawn.end && lines.high[r]! > drawn.start
    // the runs of the lines before `past` that a caller can join, with the number of
    // each line's first. A line off the window has no run over a change on it
    let walk: WalkEndsOfRuns | undefined
    let bases: number[] = []
    let past = first
    // whether a fold at `threshold` can join line r to the one before it: not across N, nor
    // across as much of the contig as it draws, nor where the graph lacks some of the
    // contig and reads on further along the reference
    const joins = (r: number) => {
      const own =
        lines.start[r]! +
        lines.lead[r]! -
        (lines.end[r - 1]! - lines.tail[r - 1]!)
      const against = lines.against[r]!
      const further =
        lines.lastAgainst[r - 1] === against &&
        (against === 1
          ? lines.exit[r - 1]! > lines.enter[r]!
          : lines.enter[r]! > lines.exit[r - 1]!)
      return (
        !(lines.n[r]! > 0) &&
        own < threshold &&
        !(lines.missing[r]! > 0 && further)
      )
    }
    const foldLine = (r: number) => {
      if (!walk || r >= past) {
        past = r + 1
        while (past < last && joins(past)) {
          past++
        }
        walk = new WalkEndsOfRuns()
        bases = []
        for (let other = r; other < past; other++) {
          if (onDrawn(other)) {
            bases[other] = walk.count
            line.follow(lines, other)
            line.addRuns(walk)
          }
        }
        walk.sorted()
      }
      line.follow(lines, r)
      line.fold(threshold, drawn, walk, bases[r]!)
    }
    for (let r = first; r < last; r++) {
      if (!onDrawn(r)) {
        continue
      }
      if (threshold > header.floor) {
        foldLine(r)
      } else {
        line.follow(lines, r)
      }
      const { n, lo, hi, against, own } = line
      // the drawn stretch that the next fragment starts with, or one before it
      let m = 0
      const on = (k: number) => lo[k]! < drawn.end && hi[k]! > drawn.start
      // where stretch k is come on to, or left
      const entry = (k: number) => (against[k] === 1 ? hi[k]! : lo[k]!)
      const exit = (k: number) => (against[k] === 1 ? lo[k]! : hi[k]!)
      const inDrawn = (pos: number) => pos >= drawn.start && pos <= drawn.end
      // the step before stretch k of the line, or after it, off the line where
      // it is its first or last
      const farBefore = (k: number): Far | undefined =>
        k > 0
          ? {
              pos: exit(k - 1),
              against: against[k - 1]!,
              own: own[k]!,
              missing: 0,
              n: 0,
            }
          : brokenFrom(sequence, lines, r, first)?.leaves
      const farAfter = (k: number): Far | undefined =>
        k < n - 1
          ? {
              pos: entry(k + 1),
              against: against[k + 1]!,
              own: own[k + 1]!,
              missing: 0,
              n: 0,
            }
          : r + 1 < last
            ? brokenFrom(sequence, lines, r + 1, first)?.rejoins
            : undefined
      // a fragment of stretches `from` to `to`, the first from its base on the
      // window and the last to its base there
      const fragment = (from: number, to: number) => {
        const enters =
          against[from] === 1
            ? Math.min(hi[from]!, drawn.end)
            : Math.max(lo[from]!, drawn.start)
        const leaves =
          against[to] === 1
            ? Math.max(lo[to]!, drawn.start)
            : Math.min(hi[to]!, drawn.end)
        const cutIn = enters !== entry(from)
        const cutOut = leaves !== exit(to)
        while (line.first[m]! < from) {
          m++
        }
        for (; m < line.drawn && line.first[m]! <= to; m++) {
          const k = line.first[m]!
          const foot = line.first[m + 1]! - 1
          const a = k === from ? enters : entry(k)
          const b = foot === to ? leaves : exit(foot)
          pushStretch(
            [k, foot],
            [Math.min(a, b), Math.max(a, b)],
            k === from ? 0 : own[k]!,
          )
          if (k > 0) {
            bounding[line.by[k]!] = 1
          }
          if (foot < n - 1) {
            bounding[line.by[foot + 1]!] = 1
          }
        }
        places.push(enters, leaves)
        const hapFrom = out.hapStarts[offsets.at(-1)!]!
        const hapTo = hapEnd
        const lead = contained && !cutIn ? Math.min(own[from]!, context) : 0
        const tailOwn = to < n - 1 ? own[to + 1]! : lines.tail[r]!
        const tail = contained && !cutOut ? Math.min(tailOwn, context) : 0
        names.push(lines.names[r]!)
        starts.push(hapFrom - lead)
        ends.push(hapTo + tail)
        trimmedBefore.push(hapFrom - lead - lines.start[r]!)
        trimmedAfter.push(lines.end[r]! - hapTo - tail)
        leadBp.push(lead)
        tailBp.push(tail)
        offsets.push(out.n)
        pushEnd(
          before,
          true,
          enters,
          against[from]!,
          hapFrom - lines.start[r]!,
          cutIn ? undefined : farBefore(from),
        )
        pushEnd(
          after,
          false,
          leaves,
          against[to]!,
          lines.end[r]! - hapTo,
          cutOut ? undefined : farAfter(to),
        )
      }
      let from = -1
      let to = -1
      for (let k = 0; k < n; k++) {
        if (on(k)) {
          if (contained && from >= 0 && !inDrawn(entry(k))) {
            fragment(from, to)
            from = -1
          }
          from = from < 0 ? k : from
          to = k
          if (contained && !inDrawn(exit(k))) {
            fragment(from, to)
            from = -1
          }
        } else if (contained && from >= 0) {
          fragment(from, to)
          from = -1
        }
      }
      if (from >= 0) {
        fragment(from, to)
      }
    }
    if (names.length === fragments) {
      departing.jumps(lines, first, last, line)
    }
  }
  for (let c = 0; c < bounding.length; c++) {
    if (bounding[c] === 1) {
      places.push(changes.leave[c]!, changes.rejoin[c]!)
    }
  }
  const loaded = new Uint8Array(names.length).fill(1)
  const { stretches, foldedBp } = out.columns()
  return {
    refName,
    floor: header.floor,
    drawn,
    revisited: 0,
    holes: holes.spans.map(hole => ({ ...hole })),
    reference: referenceNodes(segments, places),
    walks: {
      names,
      starts: Float64Array.from(starts),
      ends: Float64Array.from(ends),
      trimmedBefore: Float64Array.from(trimmedBefore),
      trimmedAfter: Float64Array.from(trimmedAfter),
      offsets: Int32Array.from(offsets),
      leadBp: Float64Array.from(leadBp),
      leadLoaded: loaded,
      tailBp: Float64Array.from(tailBp),
      tailLoaded: loaded.slice(),
      before: before.columns(),
      after: after.columns(),
    },
    stretches,
    foldedAway: {
      kind: 'totals',
      threshold,
      apart: header.apart,
      ...foldedBp,
    },
    departing: departing.table(),
  }
}

interface Segment {
  start: number
  end: number
  // the reference between two holes that it is part of
  from: number
  to: number
}

// The reference over [from, to) but for its holes, each part with the ends of
// the reference between two holes that it is of
function betweenHoles(
  { spans }: Pick<SequenceLines['holes'], 'spans'>,
  from: number,
  to: number,
  length = to,
) {
  const segments: Segment[] = []
  let open = 0
  for (const hole of [...spans, { start: length, end: length }]) {
    const start = Math.max(open, from)
    const end = Math.min(hole.start, to)
    if (start < end) {
      segments.push({ start, end, from: open, to: hole.start })
    }
    open = hole.end
  }
  return segments
}

// The reference in nodes that no stretch starts or ends inside
function referenceNodes(segments: Segment[], places: number[]) {
  const sorted = Float64Array.from(places).sort()
  const names: string[] = []
  const starts: number[] = []
  const lengths: number[] = []
  let at = 0
  for (const { start, end } of segments) {
    let from = start
    const node = (to: number) => {
      names.push(`${from}-${to}`)
      starts.push(from)
      lengths.push(to - from)
      from = to
    }
    while (at < sorted.length && sorted[at]! < end) {
      if (sorted[at]! > from) {
        node(sorted[at]!)
      }
      at++
    }
    node(end)
  }
  return {
    names,
    starts: Float64Array.from(starts),
    lengths: Int32Array.from(lengths),
  }
}

// Each path's lines, as the range of rows they are, by the path's name
export function byPath(
  haplotypes: HaplotypeLines[],
  keep: ((name: string) => boolean) | undefined,
) {
  const paths: [HaplotypeLines, number, number][] = []
  for (const lines of haplotypes) {
    let first = 0
    for (let r = 1; r <= lines.names.length; r++) {
      if (lines.names[r] !== lines.names[first]) {
        if (keep === undefined || keep(lines.names[first]!)) {
          paths.push([lines, first, r])
        }
        first = r
      }
    }
  }
  const nameOf = ([lines, first]: (typeof paths)[number]) => lines.names[first]!
  return paths.sort((a, b) =>
    nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : 0,
  )
}

/**
 * The step from the contig's line before `r` to its first, or undefined where r
 * is the first of the path's lines, `first`, or goes on where the one before
 * stopped: it `leaves` that one's last stretch and `rejoins` on r's first
 */
export function brokenFrom(
  { holes }: SequenceLines,
  lines: HaplotypeLines,
  r: number,
  first: number,
) {
  if (r === first) {
    return undefined
  }
  const { start, end, lead, tail, enter, exit, against } = lines
  const hapStart = end[r - 1]! - tail[r - 1]!
  const own = start[r]! + lead[r]! - hapStart
  const leaveOn = lines.lastAgainst[r - 1]!
  const missing = lines.missing[r]!
  const n = lines.n[r]!
  const goesOn =
    own === 0 &&
    leaveOn === against[r] &&
    Math.abs(enter[r]! - exit[r - 1]!) -
      holes.between(enter[r]!, exit[r - 1]!) ===
      0
  return goesOn
    ? undefined
    : {
        hapStart,
        leaves: { pos: exit[r - 1]!, against: leaveOn, own, missing, n },
        rejoins: { pos: enter[r]!, against: against[r]!, own, missing, n },
      }
}

// The departures over the window of walks with no fragment there
class Departing {
  private readonly rows: {
    name: string
    hapStart: number
    from: Far
    to: Far
  }[] = []
  private readonly sequence: SequenceLines
  private readonly window: { start: number; end: number }

  constructor(sequence: SequenceLines, window: { start: number; end: number }) {
    this.sequence = sequence
    this.window = window
  }

  private add(name: string, hapStart: number, from: Far, to: Far) {
    const { holes } = this.sequence
    const ends = {
      ownBp: from.own,
      leavePos: from.pos,
      leaveReversed: from.against === 1,
      rejoinPos: to.pos,
      rejoinReversed: to.against === 1,
    }
    const [lo, hi] = departureStretch(ends)
    if (
      lo < this.window.end &&
      hi > this.window.start &&
      !adjacentSteps(ends, pos => pos - holes.between(0, pos))
    ) {
      this.rows.push({ name, hapStart, from, to })
    }
  }

  // the jumps over the window of a path's lines `first` to `last`
  jumps(lines: HaplotypeLines, first: number, last: number, line: Followed) {
    for (let r = first; r < last; r++) {
      if (
        lines.low[r]! - 1 < this.window.end &&
        lines.high[r]! + 1 > this.window.start
      ) {
        const name = lines.names[r]!
        const broken = brokenFrom(this.sequence, lines, r, first)
        if (broken) {
          this.add(name, broken.hapStart, broken.leaves, broken.rejoins)
        }
        line.follow(lines, r)
        const { lo, hi, against, own, hap } = line
        for (let k = 1; k < line.n; k++) {
          const none = { own: own[k]!, missing: 0, n: 0 }
          this.add(
            name,
            hap[k]! - own[k]!,
            {
              pos: against[k - 1] === 1 ? lo[k - 1]! : hi[k - 1]!,
              against: against[k - 1]!,
              ...none,
            },
            {
              pos: against[k] === 1 ? hi[k]! : lo[k]!,
              against: against[k]!,
              ...none,
            },
          )
        }
      }
    }
  }

  table(): WalkRuns['departing'] {
    // the paths come in order of their names
    const rows = this.rows.toSorted(
      (a, b) =>
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
        a.hapStart - b.hapStart ||
        a.from.pos - b.from.pos,
    )
    return {
      names: rows.map(row => row.name),
      hapStarts: Float64Array.from(rows, row => row.hapStart),
      ownBp: Float64Array.from(rows, row => row.from.own),
      missingBp: Float64Array.from(rows, row => row.from.missing),
      nBp: Float64Array.from(rows, row => row.from.n),
      leavePos: Float64Array.from(rows, row => row.from.pos),
      leaveReversed: Uint8Array.from(rows, row => row.from.against),
      rejoinPos: Float64Array.from(rows, row => row.to.pos),
      rejoinReversed: Uint8Array.from(rows, row => row.to.against),
    }
  }
}
