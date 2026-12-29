import { panSNHaplotypeOrSample } from './util.ts'
import { departureKind, lacksContig } from './walkDeparture.ts'

import type { WalkDeparture } from './walkDeparture.ts'
import type { WalkFragment, WalkNode } from './walkRows.ts'

/**
 * Where a haplotype leaves the reference path R and rejoins it: R's bases
 * `refStart`–`refEnd` against `altLength` of its own. `invertedBp` counts the
 * steps along R against its orientation. A step back along R walks a tandem
 * copy again: the departure is then a point at the junction, `repeatedBp`
 * counts the bp walked again, and `copied` spans them on R.
 * `loaded` is false where the departure runs over contig the read did not
 * load: its sides are then sums over unread contig, which may hold any
 * number of changes and stretches on R, and `invertedBp`, `repeatedBp` and
 * `copied` count only what the read holds. Such a departure states no
 * change. Nor does one whose two sides no read can compare, which has `gap`
 * too: it crosses a run of N in the haplotype's assembly, contig the graph
 * left out, or a run of N in R (WalkDeparturesOptions), or it lies under
 * STRUCTURAL_BP of R from where its path stops at one of these. `altLength`
 * leaves the assembly's N out.
 */
export interface Departure {
  refStart: number
  refEnd: number
  altLength: number
  invertedBp: number
  repeatedBp: number
  copied?: [number, number]
  loaded?: false
  gap?: true
}

/**
 * A `sample#haplotype`'s departures, or a sample's where its paths' names
 * have no haplotype field, by refStart. `covered` spans the R
 * exactly one of its paths reaches, each span within one path.
 * `passedTwice` spans the R the haplotype passes two or more times, such as
 * a tandem copy or a stretch it walks forward and again inverted, in order;
 * absent where there is none. `gaps` lists the places on R where its walks stop
 * at a departure with `gap` or start again past one, in order; absent where
 * there are none.
 */
export interface HaplotypeDepartures {
  haplotype: string
  covered: [number, number][]
  departures: Departure[]
  passedTwice?: [number, number][]
  gaps?: number[]
}

// A cut's fragments, its departures and its nodes, as WalkFile's
// getCutForRange returns them
export interface DepartureSource {
  fragments: WalkFragment[]
  departures: WalkDeparture[]
  nodes: Map<number, WalkNode>
}

// What a path does along its contig: follows R over [lo, hi), along or
// against it, or runs `bp` of its own, `loaded` false where the read did not
// load all of it. A stretch on R whose small changes the reader left out has
// their sums: the bp it runs of its own there, `added`, and those of R that it
// leaves out, `skipped`. `at` is the `hapStart` of the departure it was read from,
// and `visit` marks one that stands for a visit to a far copy
// (withoutFarVisits). `gap` marks one that holds contig the graph left out,
// not loaded either, whose `bp` leaves any N out, since how many there are is
// often a placeholder
export type ChainEvent =
  | {
      kind: 'on'
      lo: number
      hi: number
      reversed: boolean
      added?: number
      skipped?: number
    }
  | {
      kind: 'own'
      bp: number
      loaded?: boolean
      gap?: true
      at?: number
      visit?: true
    }

type Event = ChainEvent
type On = Extract<ChainEvent, { kind: 'on' }>
type OwnEvent = Extract<ChainEvent, { kind: 'own' }>

// The bp of R a stretch walks, and those of the path's contig it takes to
const bpOnR = (e: On) => e.hi - e.lo - (e.skipped ?? 0)
const bpOfContig = (e: On) => bpOnR(e) + (e.added ?? 0)

/**
 * All that a read holds of one path, in the path's order: its chain, with the
 * contig between two of its events that the read did not load as an event of
 * its own, and the departures it was read from that a haplotype's passes and
 * its `gaps` need
 */
export interface PathChain {
  name: string
  events: ChainEvent[]
  // the R that each departure jumping forward leaves out, by its `hapStart`
  jumps: { at: number; lo: number; hi: number }[]
  // where the path leaves R for contig the graph lacks, or rejoins it after
  gaps: number[]
}

// A point on a path's contig: where it is on R until (a fragment's last step
// or a departure's leave, `order` 0) or from (a fragment's first step or a
// departure's rejoin, 1). `own` is the bp of the path's own that follow a
// leave, but for the N of a `gap`
interface Anchor {
  hap: number
  order: 0 | 1
  pos: number
  reversed: boolean
  exit?: true
  own?: number
  at?: number
  gap?: boolean
}

// A fragment or departure as the bp of its contig it holds
type Item = { hap: [number, number] } & (
  | { fragment: WalkFragment }
  | { departure: WalkDeparture }
)

const onR = (start: number) => !Number.isNaN(start)

export interface WalkDeparturesOptions {
  // the runs of N in R, as `[start, end]`: how long R is across one is not
  // known, so a departure that leaves one out states no change
  referenceGaps?: readonly (readonly [number, number])[]
}

// A departure under this on both sides is one no mark states alone, and two
// nearer than this on R are read as one change (structuralForms' `joinBp`)
export const STRUCTURAL_BP = 50

const refOf = (d: Departure) => d.refEnd - d.refStart

// A departure that changes R's length, walks R against it or walks it again,
// or runs over contig the read did not load; one that runs as many bp of its
// own as it leaves out of R and does none of these says nothing a mark states
export const isStructural = (d: Departure) =>
  d.altLength !== refOf(d) ||
  d.invertedBp > 0 ||
  d.repeatedBp > 0 ||
  d.loaded === false

export const isSmall = (d: Departure) =>
  refOf(d) < STRUCTURAL_BP && d.altLength < STRUCTURAL_BP

// Gives `gap` to a haplotype's departures that would join one with it, or each
// other from it on, as structuralForms joins them: small ones among themselves,
// and the rest. On R, under STRUCTURAL_BP lie between them and where a walk
// stops, too little to say that what they leave out is not in the contig that
// nothing shows. A builder may match 1 to 4 bp between contig it left out and
// the next jump, which would then read as a deletion. Returns their ends
function spreadGap(departures: Departure[], gaps: number[]) {
  const beside: number[] = []
  for (const small of [true, false]) {
    const ends = departures
      .filter(d => !d.gap && isStructural(d) && isSmall(d) === small)
      .flatMap(d => [
        { at: d.refStart, d },
        { at: d.refEnd, d },
      ])
      .sort((a, b) => a.at - b.at)
    const places = [...gaps]
    // those it adds are read in turn
    for (const place of places) {
      let i = firstPast(ends, place - STRUCTURAL_BP)
      for (; i < ends.length && ends[i]!.at < place + STRUCTURAL_BP; i++) {
        const { d } = ends[i]!
        if (!d.gap) {
          d.loaded = false
          d.gap = true
          places.push(d.refStart, d.refEnd)
          beside.push(d.refStart, d.refEnd)
        }
      }
    }
  }
  return beside
}

// The first of `ends`, in order, that lies past `at`
function firstPast(ends: readonly { at: number }[], at: number) {
  let [low, high] = [0, ends.length]
  while (low < high) {
    const mid = (low + high) >> 1
    if (ends[mid]!.at > at) {
      high = mid
    } else {
      low = mid + 1
    }
  }
  return low
}

// Whether the R from `start` to `end` holds some of a run of N, which a point
// never does
export const overGap = (
  start: number,
  end: number,
  referenceGaps: WalkDeparturesOptions['referenceGaps'] = [],
) => start < end && referenceGaps.some(([a, b]) => a < end && b > start)

/**
 * Each haplotype's departures from R, `refName`, read off a cut: its
 * departures, every one over the drawn stretch, give where each path leaves
 * R and rejoins it and how much of its own it runs between, and its
 * fragments' first and last steps, and the steps where they turn round on
 * R, give where it is on R otherwise. All the cut holds of a path is one
 * chain, in the path's order, the contig the read does not hold between a
 * departure's rejoin and the next fragment or leave included, as the path's
 * own or as R it follows (pathEvents). A chain reads in its own orientation,
 * turned round where it is last on R behind where it was first, and a
 * stretch of R walked against it reads as inverted, a jump back as a tandem
 * copy, and sequence between a contig's W lines as the path's own. R that
 * two paths of a haplotype reach has no call; R the haplotype passes twice,
 * such as a contig's second visit to the window, is covered and listed in
 * `passedTwice`. A visit to a far copy is the path's own sequence where it
 * leaves for it, and the copy a pass over the R it lies on
 * (withoutFarVisits). A piece the cut did not load reads as any other, from its
 * steps on R and the bp of its own between them. The walks on R's own
 * haplotype are left out.
 */
export function walkDepartures(
  source: DepartureSource,
  refName: string,
  opts: WalkDeparturesOptions = {},
) {
  return chainsDepartures(cutChains(source), refName, opts)
}

// The paths of a cut, each as its chain
function* cutChains({
  fragments,
  departures,
  nodes,
}: DepartureSource): Generator<PathChain> {
  const length = (id: number) => {
    const node = nodes.get(id)
    return node ? node.end - node.start : 0
  }
  const byPath = new Map<string, Item[]>()
  const add = (name: string, item: Item) => {
    const items = byPath.get(name)
    if (items) {
      items.push(item)
    } else {
      byPath.set(name, [item])
    }
  }
  for (const f of fragments) {
    add(f.name, {
      hap: [f.hapStart - f.trimmedBefore, f.hapEnd + f.trimmedAfter],
      fragment: f,
    })
  }
  for (const d of departures) {
    add(d.name, { hap: [d.hapStart, d.hapStart + d.ownBp], departure: d })
  }
  for (const [name, items] of byPath) {
    const own = items.flatMap(item =>
      'departure' in item ? [item.departure] : [],
    )
    yield {
      name,
      events: pathEvents(items, length),
      jumps: own.filter(d => departureKind(d) === 'forward').map(jumpOf),
      gaps: own.filter(lacksContig).flatMap(d => [d.leavePos, d.rejoinPos]),
    }
  }
}

// The R a departure forward leaves out, as a PathChain lists it
export const jumpOf = ({
  hapStart,
  leavePos,
  rejoinPos,
}: Pick<WalkDeparture, 'hapStart' | 'leavePos' | 'rejoinPos'>) => ({
  at: hapStart,
  lo: Math.min(leavePos, rejoinPos),
  hi: Math.max(leavePos, rejoinPos),
})

// Whether a path is the reference `refName` or on its own haplotype, whose
// walks have no departures from it
export function isOnReference(name: string, refName: string) {
  return (
    name === refName ||
    panSNHaplotypeOrSample(name) === panSNHaplotypeOrSample(refName)
  )
}

/**
 * Each haplotype's departures from R, `refName`, by the chains of its paths,
 * as walkDepartures reads them off a cut's
 */
export function chainsDepartures(
  paths: Iterable<PathChain>,
  refName: string,
  { referenceGaps }: WalkDeparturesOptions = {},
) {
  const byHaplotype = new Map<
    string,
    { h: HaplotypeDepartures; passes: PathPasses[] }
  >()
  for (const { name, events, jumps, gaps } of paths) {
    if (isOnReference(name, refName)) {
      continue
    }
    const haplotype = panSNHaplotypeOrSample(name)
    let read = byHaplotype.get(haplotype)
    if (!read) {
      read = { h: { haplotype, covered: [], departures: [] }, passes: [] }
      byHaplotype.set(haplotype, read)
    }
    const visits = withoutFarVisits(events)
    readPath(visits, read.h)
    if (gaps.length > 0) {
      read.h.gaps = (read.h.gaps ?? []).concat(gaps)
    }
    read.passes.push({ events, jumps, visits })
  }
  return [...byHaplotype.values()].map(({ h, passes }) => {
    for (const d of h.departures) {
      if (overGap(d.refStart, d.refEnd, referenceGaps)) {
        d.loaded = false
        d.gap = true
        h.gaps = (h.gaps ?? []).concat(d.refStart, d.refEnd)
      }
    }
    if (h.gaps) {
      h.gaps = h.gaps
        .concat(spreadGap(h.departures, h.gaps))
        .sort((a, b) => a - b)
    }
    h.departures.sort((a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd)
    h.covered = coveredOnce(h.covered)
    const twice = passesTwice(passes)
    if (twice.length > 0) {
      h.passedTwice = twice
    }
    return h
  })
}

// A path's chain with its jumps, and the chain's visits to far copies
type PathPasses = Pick<PathChain, 'events' | 'jumps'> & { visits: FarVisits }

/**
 * The spans of R a haplotype passes two or more times, in order, from its
 * paths' chains and departures: a pass is a stretch a
 * chain walks on R, either strand, or a departure jumping over the R between
 * its ends forward on one strand, either strand, counted once however many
 * records list it. A jump to a far copy or back passes nothing: the path goes
 * from where it left for the copy to where it returns. A chain walks the steps its fragments hold once however many
 * fragments hold them, so in a file with `revisited:i:0`, where every read
 * holding a base holds each of its passes, the spans agree at every zoom.
 */
function passesTwice(paths: PathPasses[]) {
  const starts: number[] = []
  const ends: number[] = []
  const pass = (lo: number, hi: number) => {
    starts.push(lo)
    ends.push(hi)
  }
  for (const { events, jumps, visits } of paths) {
    for (const e of events) {
      if (e.kind === 'on' && e.hi > e.lo) {
        pass(e.lo, e.hi)
      }
    }
    for (const [lo, hi] of visits.passed) {
      pass(lo, hi)
    }
    const seen = new Set(visits.jumps)
    for (const { at, lo, hi } of jumps) {
      if (!seen.has(at)) {
        seen.add(at)
        pass(lo, hi)
      }
    }
  }
  return deeperThanOnce(starts, ends)
}

/**
 * Whether a haplotype has a call over R's `start`-`end`: one of its
 * `covered` spans holds it, each span of `passedTwice` touching it lies
 * wholly inside it, clear of the read's `window` edges where one is given,
 * and none of its `departures` over contig the read did not load touches
 * it, a point at either end included. A site holding a whole copy is entered
 * and left once, as vg deconstruct calls it; a site inside a copy, or
 * straddling its end, is passed twice. Under a departure not loaded, the R
 * may be walked in the contig the read lacks, or in a piece it holds that
 * the path walks the other way. Nor is there a call at a point where a walk
 * stops at a departure with `gap`: what others have inserted there may be in it.
 */
export function calledOver(
  h: Pick<HaplotypeDepartures, 'covered' | 'passedTwice'> &
    Partial<Pick<HaplotypeDepartures, 'departures' | 'gaps'>>,
  start: number,
  end: number,
  window?: { start: number; end: number },
) {
  const touches = ([lo, hi]: [number, number]) => lo < end && hi > start
  const heldWhole = ([lo, hi]: [number, number]) =>
    lo >= start &&
    hi <= end &&
    (!window || (lo > window.start && hi < window.end))
  const unloadedOver = (d: Departure) =>
    d.loaded === false &&
    (d.refStart === d.refEnd
      ? d.refStart >= start && d.refStart <= end
      : d.refStart < end && d.refEnd > start)
  return (
    h.covered.some(([a, b]) => a <= start && b >= end) &&
    (h.passedTwice ?? []).every(span => !touches(span) || heldWhole(span)) &&
    !(h.departures ?? []).some(unloadedOver) &&
    !(start === end && (h.gaps ?? []).includes(start))
  )
}

// The R two or more of the spans from `starts` to `ends` reach, as the fewest
// spans in order
function deeperThanOnce(startList: number[], endList: number[]) {
  const starts = Float64Array.from(startList).sort()
  const ends = Float64Array.from(endList).sort()
  const out: [number, number][] = []
  let depth = 0
  let open = 0
  let j = 0
  for (const start of starts) {
    while (ends[j]! <= start) {
      if (depth === 2) {
        closeSpan(out, open, ends[j]!)
      }
      depth--
      j++
    }
    depth++
    if (depth === 2) {
      open = start
    }
  }
  for (; j < ends.length; j++) {
    if (depth === 2) {
      closeSpan(out, open, ends[j]!)
    }
    depth--
  }
  return out
}

function closeSpan(out: [number, number][], lo: number, hi: number) {
  const last = out.at(-1)
  if (last && last[1] >= lo) {
    last[1] = Math.max(last[1], hi)
  } else if (hi > lo) {
    out.push([lo, hi])
  }
}

/**
 * Where a path's items stop touching: the place on its contig of each item
 * that starts past every item before it. Items touch where one's contig
 * stretch reaches another's: a departure's leave at a fragment's last step or
 * inside it, its rejoin at the first, or two fragments abutting. A fragment's
 * stretch holds the steps the cut trimmed, so a record's rejoin touches a
 * piece whose first steps lie outside the drawn stretch.
 */
function unreadEnds(items: Item[]) {
  const ends: number[] = []
  let reach = -Infinity
  for (const { hap } of items.toSorted((a, b) => a.hap[0] - b.hap[0])) {
    if (hap[0] > reach && reach > -Infinity) {
      ends.push(hap[0])
    }
    reach = Math.max(reach, hap[1])
  }
  return ends
}

const on = (from: number, to: number, reversed: boolean): Event => ({
  kind: 'on',
  lo: Math.min(from, to),
  hi: Math.max(from, to),
  reversed,
})

/**
 * Where a fragment turns round on R: the end of each step on R that the next
 * step on R takes the other way, and that next step's start, both at their
 * place on the path's contig. A cut lists departures over its drawn stretch
 * only, so a turn beyond it shows in the fragment's steps alone.
 */
function turns(f: WalkFragment, length: (id: number) => number) {
  const out: Anchor[] = []
  let hap = f.hapStart
  let last: { pos: number; reversed: boolean; hap: number } | undefined
  for (let i = 0; i < f.ids.length; i++) {
    const bp = length(f.ids[i]!)
    const start = f.refStarts[i]!
    if (onR(start)) {
      const reversed = f.against[i] === 1
      if (last && last.reversed !== reversed) {
        out.push(
          {
            hap: last.hap,
            order: 0,
            pos: last.pos,
            reversed: last.reversed,
            exit: true,
          },
          { hap, order: 1, pos: reversed ? start + bp : start, reversed },
        )
      }
      last = { pos: reversed ? start : start + bp, reversed, hap: hap + bp }
    }
    hap += bp
  }
  return out
}

/**
 * A path's events in its own order, one chain for all the cut holds of it.
 * Between two items that do not touch lies contig the read did not see, and
 * a cut holds every piece and lists every departure over its drawn stretch,
 * so there the path is neither on the drawn stretch nor jumping over it. It
 * follows R through such a gap where it comes back the same way round as
 * far along R as along its contig, and runs the gap's bp as its own
 * otherwise, not loaded.
 */
function pathEvents(items: Item[], length: (id: number) => number) {
  const unread = unreadEnds(items)
  const anchors: Anchor[] = []
  for (const item of items) {
    if ('fragment' in item) {
      const f = item.fragment
      const n = f.ids.length
      const sa = f.refStarts[0]!
      const sb = f.refStarts[n - 1]!
      const ra = f.against[0] === 1
      const rb = f.against[n - 1] === 1
      if (onR(sa)) {
        const pos = ra ? sa + length(f.ids[0]!) : sa
        anchors.push({ hap: f.hapStart, order: 1, pos, reversed: ra })
      }
      for (const turn of turns(f, length)) {
        anchors.push(turn)
      }
      if (onR(sb)) {
        const pos = rb ? sb : sb + length(f.ids[n - 1]!)
        anchors.push({ hap: f.hapEnd, order: 0, pos, reversed: rb, exit: true })
      }
    } else {
      const d = item.departure
      anchors.push(
        {
          hap: d.hapStart,
          order: 0,
          pos: d.leavePos,
          reversed: d.leaveReversed,
          own: d.ownBp - (d.nBp ?? 0),
          at: d.hapStart,
          gap: lacksContig(d),
        },
        {
          hap: d.hapStart + d.ownBp,
          order: 1,
          pos: d.rejoinPos,
          reversed: d.rejoinReversed,
        },
      )
    }
  }
  anchors.sort((a, b) => a.hap - b.hap || a.order - b.order)
  const events: Event[] = []
  // the open stretch on R: where it began, and the furthest fragment end seen
  // along it
  let cur: { pos: number; reversed: boolean } | undefined
  let end: number | undefined
  const close = () => {
    if (cur) {
      events.push(on(cur.pos, end ?? cur.pos, cur.reversed))
    }
    cur = undefined
    end = undefined
  }
  let gap = 0
  let before: Anchor | undefined
  for (const a of anchors) {
    const resumes = gap < unread.length && a.hap >= unread[gap]!
    while (gap < unread.length && a.hap >= unread[gap]!) {
      gap++
    }
    if (resumes && before) {
      const bp = a.hap - before.hap
      const from = end ?? cur?.pos ?? Number.NaN
      const followsR =
        cur?.reversed === a.reversed &&
        (a.reversed ? from - a.pos : a.pos - from) === bp
      if (!followsR) {
        close()
        events.push({ kind: 'own', bp, loaded: false })
      }
    }
    before = a
    if (cur && cur.reversed !== a.reversed) {
      close()
    }
    if (a.order === 1) {
      cur ??= { pos: a.pos, reversed: a.reversed }
    } else if (a.exit) {
      if (cur) {
        end = a.pos
      }
    } else {
      cur ??= { pos: a.pos, reversed: a.reversed }
      end = a.pos
      close()
      events.push({
        kind: 'own',
        bp: a.own ?? 0,
        at: a.at,
        ...(a.gap === true ? { loaded: false, gap: true } : {}),
      })
    }
  }
  close()
  return events
}

interface FarVisits {
  // the chain with each visit as the path's own sequence
  trunk: ChainEvent[]
  // the stretches the visits walk, each run of them on one copy a chain
  copies: ChainEvent[][]
  // the `hapStart` of each departure that jumps to a copy or back
  jumps: Set<number>
  // the R the trunk leaves out between leaving for a copy and returning
  passed: [number, number][]
}

// Where a stretch begins and ends on R, the way the path walks it
const entry = (e: On) => (e.reversed ? e.hi : e.lo)
const exit = (e: On) => (e.reversed ? e.lo : e.hi)

// A stretch, its index in its chain and where it starts on the path's contig,
// counted from the chain's start
interface Place {
  e: On
  index: number
  hap: number
}

// The bp of R between two stretches, or a stretch and the span p-q
const apart = (e: { lo: number; hi: number }, p: number, q: number) =>
  Math.max(e.lo - Math.max(p, q), Math.min(p, q) - e.hi)

// A visit to a far copy: the stretches it leaves R on and returns on, and the
// bp of the path's contig between them
interface FarVisit {
  from: Place
  to: Place
  bp: number
}

// What tells two visits of the same bp apart, the same whichever way the
// contig is stored: the lower and the higher of where on R the path leaves and
// returns, and the events between
const visitOrder = ({ from, to }: FarVisit) => {
  const p = exit(from.e)
  const q = entry(to.e)
  return [Math.min(p, q), Math.max(p, q), to.index - from.index]
}

// Whether visit `a` is taken out before `b`: the shorter, and of two as long
// the one that sorts first by visitOrder
function visitsFirst(a: FarVisit, b: FarVisit) {
  const x = visitOrder(a)
  const y = visitOrder(b)
  const k = x.findIndex((value, n) => value !== y[n])
  return a.bp !== b.bp ? a.bp < b.bp : k >= 0 && x[k]! < y[k]!
}

/**
 * The visit to a far copy that runs the fewest bp of the path's contig: a
 * path leaves R at p and takes it up again at q, the same way round, and
 * every stretch it walks that way between them lies further from p-q on R
 * than the contig is long between them. A tandem copy starts at its
 * junction, so it is no visit; nor is a deletion, which does not come back.
 * The distances are between departures' ends, and the contig's length holds
 * what the read did not load, so every read listing the departures there and
 * back finds it. Contig not loaded on the way there or back is no visit's
 * where it may follow R instead (mayFollowR). `from` and `to` are the
 * stretches it leaves and returns on. Every test reads the same on the chain
 * turned round, where `from` and `to` change places, and so does the choice
 * between two visits as long (visitsFirst), so a contig reads the same stored
 * either way.
 */
function shortestFarVisit(events: ChainEvent[]) {
  const ons: Place[] = []
  let hap = 0
  events.forEach((e, index) => {
    if (e.kind === 'on') {
      ons.push({ e, index, hap })
      hap += bpOfContig(e)
    } else {
      hap += e.bp
    }
  })
  let best: FarVisit | undefined
  for (let i = 0; i + 2 < ons.length; i++) {
    const from = ons[i]!
    const left = exit(from.e)
    const leftHap = from.hap + bpOfContig(from.e)
    // how far the first stretch of the visit lies: no visit runs longer
    let limit = Infinity
    let last: On | undefined
    for (let j = i + 1; j < ons.length; j++) {
      const to = ons[j]!
      const bp = to.hap - leftHap
      if (bp >= limit || (best && bp > best.bp)) {
        break
      }
      if (to.e.reversed === from.e.reversed) {
        const back = entry(to.e)
        if (!last) {
          limit = apart(to.e, left, left)
        } else if (
          apart(last, back, back) > bp &&
          ons
            .slice(i + 1, j)
            .every(
              ({ e }) =>
                e.reversed !== from.e.reversed || apart(e, left, back) > bp,
            ) &&
          !mayFollowR(events, from.index) &&
          !mayFollowR(events, ons[j - 1]!.index)
        ) {
          const visit = { from, to, bp }
          if (!best || visitsFirst(visit, best)) {
            best = visit
          }
        }
        last = to.e
      }
    }
  }
  return best
}

/**
 * Whether the contig after the stretch at `index` may hold R up to the next
 * stretch, where the read did not load it: both run the same way on, and a
 * walk along R that leaves some of it out explains the contig's length in
 * fewer bp than one of sequence of its own does
 */
function mayFollowR(events: ChainEvent[], index: number) {
  const from = events[index]
  const gap = events[index + 1]
  const to = events[index + 2]
  if (
    from?.kind !== 'on' ||
    to?.kind !== 'on' ||
    gap?.kind !== 'own' ||
    gap.loaded !== false ||
    from.reversed !== to.reversed
  ) {
    return false
  }
  const onward = from.reversed ? exit(from) - entry(to) : entry(to) - exit(from)
  return onward > 0 && Math.abs(onward - gap.bp) <= gap.bp
}

/**
 * A path's chain without its visits to far copies, as where a short stretch
 * of a contig aligns to a copy elsewhere on the chromosome. Read as jumps,
 * the way there and the way back state a deletion and a tandem copy of all
 * the R between. A visit is the path's own sequence instead, where it leaves
 * for the copy, and the stretches it walks there are chains of their own, so
 * that their R is covered, and passed twice where the path walks it in its
 * place too. Visits are taken out from the shortest, so that one inside
 * another, or inside a long stretch of R, does not hide it. What a visit
 * walks of the copy the other way stays in the chain as inverted.
 */
function withoutFarVisits(events: ChainEvent[]): FarVisits {
  const copies: ChainEvent[][] = []
  const jumps = new Set<number>()
  let trunk = events
  for (;;) {
    const visit = shortestFarVisit(trunk)
    if (!visit) {
      break
    }
    const { from, to, bp } = visit
    const inside = trunk.slice(from.index + 1, to.index)
    const own: ChainEvent[] = []
    // the copy being walked, and the events since the last stretch either way
    let copy: ChainEvent[] = []
    let since: OwnEvent[] = []
    let last = from.e
    // the bp walked since the last stretch the other way, where they hold a
    // stretch of the visit, whether the read loaded the way there, and whether
    // any of it crosses contig the graph left out
    let visiting: { bp: number; loaded: boolean; gap: boolean } | undefined
    const endCopy = () => {
      if (copy.length > 0) {
        copies.push(copy)
      }
      copy = []
    }
    for (const e of [...inside, to.e]) {
      if (e.kind === 'own') {
        since.push(e)
      } else {
        const visits = e !== to.e && e.reversed === from.e.reversed
        const gap = since.reduce((sum, o) => sum + o.bp, 0)
        const loaded = since.every(o => o.loaded !== false)
        const acrossGap = visiting?.gap === true || since.some(o => o.gap)
        // further on R from where the path left the stretch before than
        // the visit is long, measured between the two ends so that it is
        // the same read from either
        const far = Math.abs(entry(e) - exit(last)) > bp
        if (far && last.reversed === e.reversed) {
          for (const { at } of since) {
            if (at !== undefined) {
              jumps.add(at)
            }
          }
        }
        if (visits) {
          const follows = copy.length > 0 && !far
          if (!follows) {
            endCopy()
          }
          copy = follows ? [...copy, ...since, e] : [e]
          // a gap inside a copy not loaded is off the window, as a cut holds
          // or lists all a path does over it; one on the way there leaves
          // open where the path leaves R
          visiting = {
            bp: (visiting?.bp ?? 0) + gap + bpOfContig(e),
            loaded: visiting?.loaded ?? loaded,
            gap: acrossGap,
          }
        } else {
          endCopy()
          if (visiting) {
            own.push({
              kind: 'own',
              bp: visiting.bp + gap,
              visit: true,
              ...(visiting.loaded && loaded ? {} : { loaded: false }),
              ...(acrossGap ? { loaded: false, gap: true } : {}),
            })
          } else {
            for (const o of since) {
              own.push(o)
            }
          }
          visiting = undefined
          if (e !== to.e) {
            own.push(e)
          }
        }
        since = []
        last = e
      }
    }
    trunk = [
      ...trunk.slice(0, from.index + 1),
      ...own,
      ...trunk.slice(to.index),
    ]
  }
  const passed = [trunk, ...copies].flatMap(chain =>
    chain.flatMap((e, i): [number, number][] => {
      const a = chain[i - 1]
      const b = chain[i + 1]
      if (
        e.kind !== 'own' ||
        !e.visit ||
        e.loaded === false ||
        a?.kind !== 'on' ||
        b?.kind !== 'on' ||
        a.reversed !== b.reversed
      ) {
        return []
      }
      const [lo, hi] = a.reversed ? [b.hi, a.lo] : [a.hi, b.lo]
      return hi > lo ? [[lo, hi]] : []
    }),
  )
  return { trunk, copies, jumps, passed }
}

/**
 * Whether a chain reads R back to front. Its stretches with length say which
 * ways it walks R: a point, such as a departure's end whose fragment the cut
 * lacks, has no say there unless the chain has nothing else. One that walks
 * R only along it, or only against it, reads that way. One that does both is
 * forward where it is last on R further along than it was first, so an
 * inversion filling most of the window does not turn round a walk whose
 * flanks run forward. First and last are the chain's own ends, a departure
 * record's far end included: where its first and last stretches with length
 * end is where the read's edge falls, which differs from read to read. The
 * bp walked each way decide only for a chain that is last on R where it was
 * first, and the order of its events where those are equal too
 * (twinSortsFirst).
 */
function readsBackToFront(events: Event[]) {
  const all = events.filter(e => e.kind === 'on')
  const walked = all.filter(e => e.hi > e.lo)
  const stretches = walked.length > 0 ? walked : all
  const first = all[0]
  const last = all.at(-1)
  const bp = (reversed: boolean) =>
    stretches
      .filter(e => e.reversed === reversed)
      .reduce((sum, e) => sum + (bpOnR(e) || 1), 0)
  const along = bp(false)
  const against = bp(true)
  const progress =
    first && last
      ? (last.reversed ? last.lo : last.hi) -
        (first.reversed ? first.hi : first.lo)
      : 0
  return along === 0 || against === 0 || (progress === 0 && along !== against)
    ? against > along
    : progress === 0
      ? twinSortsFirst(events)
      : progress < 0
}

// Whether a chain turned round sorts before the chain as it stands, by its
// events in order: what decides for one that walks as many bp of R each way
// and ends where it began, so that it and its twin still read as one
function twinSortsFirst(events: Event[]) {
  const key = (e: Event, turned: boolean) =>
    e.kind === 'on'
      ? [e.lo, e.hi, Number(e.reversed !== turned)]
      : [-1, e.bp, 0]
  const own = events.flatMap(e => key(e, false))
  const twin = events.toReversed().flatMap(e => key(e, true))
  const k = own.findIndex((value, n) => value !== twin[n])
  return k >= 0 && twin[k]! < own[k]!
}

interface Crossing {
  from: number
  to: number
  ownBp: number
  invertedBp: number
  loaded: boolean
  gap: boolean
}

/**
 * A chain's crossings in the forward view: its stretches along R in order,
 * turned round where it reads R back to front, and between each two, from
 * where the one leaves R to where the next takes it, a crossing wherever
 * they do not follow on or the path runs bp between them: those of its own
 * and those of the stretches it takes against its way. `covered` is the R
 * the chain accounts for, merged: its stretches with length along R and the
 * R each crossing forward spans. A point on R and a crossing back, such as
 * a jump back to walk a stretch again, cover nothing of their own, so a
 * chain that jumps back covers what it walks after the jump and none of the
 * R it jumps over.
 */
export function chainCrossings(events: ChainEvent[]) {
  const flip = readsBackToFront(events)
  const crossings: Crossing[] = []
  const spans: [number, number][] = []
  let prevEnd = Number.NaN
  let own = 0
  let inverted = 0
  let loaded = true
  let gap = false
  for (const e of flip ? events.toReversed() : events) {
    if (e.kind === 'own') {
      own += e.bp
      loaded &&= e.loaded !== false
      gap ||= e.gap === true
    } else if (e.reversed !== flip) {
      inverted += bpOnR(e)
      own += e.added ?? 0
    } else {
      if (
        !Number.isNaN(prevEnd) &&
        (e.lo !== prevEnd || own + inverted > 0 || gap)
      ) {
        crossings.push({
          from: prevEnd,
          to: e.lo,
          ownBp: own,
          invertedBp: inverted,
          loaded,
          gap,
        })
        if (e.lo > prevEnd) {
          spans.push([prevEnd, e.lo])
        }
      }
      if (e.hi > e.lo) {
        spans.push([e.lo, e.hi])
      }
      prevEnd = e.hi
      own = 0
      inverted = 0
      loaded = true
      gap = false
    }
  }
  return { flip, crossings, covered: merged(spans) }
}

// Spans on R as the fewest spans covering the same R, in order
function merged(spans: [number, number][]) {
  const out: [number, number][] = []
  for (const [lo, hi] of spans.toSorted((a, b) => a[0] - b[0])) {
    const last = out.at(-1)
    if (last && lo <= last[1]) {
      last[1] = Math.max(last[1], hi)
    } else {
      out.push([lo, hi])
    }
  }
  return out
}

/**
 * A path's departures in the forward view: its chain's crossings, and those
 * of the stretches its visits to far copies walk there, each a
 * departure from where it leaves R to where it rejoins, a jump back a point
 * at the junction with the bp walked again as `repeatedBp`, and the R it
 * covers, in spans that neither overlap nor touch, so that no two of them
 * read as two paths over the same R.
 */
function readPath({ trunk, copies }: FarVisits, h: HaplotypeDepartures) {
  const own = chainCrossings(trunk)
  let reached = own.covered
  for (const c of own.crossings) {
    h.departures.push(departureOf(c))
  }
  for (const span of reached) {
    h.covered.push(span)
  }
  // a copy covers the R the path reaches nowhere else, in spans of its own,
  // as no walk crosses from it to R that another stretch covers. Its changes
  // count there alone: elsewhere the visit's own length holds them already
  // in their order on R, which is the same whichever way the contig is
  // stored, so that of two copies over the same R the same one has it
  const read = copies.map(chainCrossings).toSorted(byPlaceOnR)
  for (const { crossings, covered } of read) {
    for (const c of crossings) {
      const [lo, hi] = [Math.min(c.from, c.to), Math.max(c.from, c.to)]
      if (!reached.some(([a, b]) => a <= hi && b >= lo)) {
        h.departures.push(departureOf(c))
      }
    }
    for (const span of covered.flatMap(c => outside(c, reached))) {
      h.covered.push(span)
    }
    reached = merged([...reached, ...covered])
  }
}

type CopyRead = ReturnType<typeof chainCrossings>

// Two copies by where the R they cover starts and then where it ends, and
// two over the same R by all else read of them, which no storage order changes
function byPlaceOnR(a: CopyRead, b: CopyRead) {
  const rest = () => {
    const x = JSON.stringify([a.covered, a.crossings])
    const y = JSON.stringify([b.covered, b.crossings])
    return x < y ? -1 : Number(x > y)
  }
  return (
    (a.covered[0]?.[0] ?? 0) - (b.covered[0]?.[0] ?? 0) ||
    (a.covered.at(-1)?.[1] ?? 0) - (b.covered.at(-1)?.[1] ?? 0) ||
    rest()
  )
}

function departureOf(c: Crossing): Departure {
  const repeated = c.to < c.from ? c.from - c.to : 0
  return {
    refStart: c.from,
    refEnd: repeated > 0 ? c.from : c.to,
    altLength: c.ownBp + c.invertedBp + repeated,
    invertedBp: c.invertedBp,
    repeatedBp: repeated,
    ...(repeated > 0 ? { copied: [c.to, c.from] } : {}),
    ...(c.loaded ? {} : { loaded: false }),
    ...(c.gap ? { gap: true } : {}),
  }
}

// The parts of a span outside `spans`, which are in order and apart
function outside([lo, hi]: [number, number], spans: [number, number][]) {
  const out: [number, number][] = []
  let from = lo
  for (const [a, b] of spans) {
    if (b > from && a < hi) {
      if (a > from) {
        out.push([from, a])
      }
      from = b
    }
  }
  if (from < hi) {
    out.push([from, hi])
  }
  return out
}

// One chain's departures and the R it covers, as walkDepartures reads them
export function chainDepartures(events: ChainEvent[]) {
  const h: HaplotypeDepartures = { haplotype: '', covered: [], departures: [] }
  readPath(withoutFarVisits(events), h)
  return h
}

/**
 * The stretches of R that exactly one of a haplotype's paths covers, each
 * within one path. Where two paths overlap, such as a second contig over the
 * same locus, the haplotype holds two copies of that stretch and no call;
 * where one path ends and the next starts, no call crosses the junction.
 */
function coveredOnce(spans: [number, number][]) {
  const points = [...new Set(spans.flat())].sort((a, b) => a - b)
  const out: [number, number][] = []
  let lastPath = -1
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k]!
    const b = points[k + 1]!
    const paths = spans.flatMap(([s, e], i) => (s <= a && e >= b ? [i] : []))
    const last = out.at(-1)
    if (paths.length !== 1) {
      lastPath = -1
    } else if (last && paths[0] === lastPath && last[1] === a) {
      last[1] = b
    } else {
      out.push([a, b])
      lastPath = paths[0]!
    }
  }
  return out
}

// The most steps a forms cut keeps
export const FORMS_STEP_BUDGET = 16_000_000
