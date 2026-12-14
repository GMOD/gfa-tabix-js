import { panSNHaplotypeOrSample } from './util.ts'
import { departureKind } from './walkDeparture.ts'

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
 * change.
 */
export interface Departure {
  refStart: number
  refEnd: number
  altLength: number
  invertedBp: number
  repeatedBp: number
  copied?: [number, number]
  loaded?: false
}

/**
 * A `sample#haplotype`'s departures, or a sample's where its paths' names
 * have no haplotype field, by refStart. `covered` spans the R
 * exactly one of its paths reaches, each span within one path.
 * `passedTwice` spans the R the haplotype passes two or more times, such as
 * a tandem copy or a stretch it walks forward and again inverted, in order;
 * absent where there is none.
 */
export interface HaplotypeDepartures {
  haplotype: string
  covered: [number, number][]
  departures: Departure[]
  passedTwice?: [number, number][]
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
// load all of it
export type ChainEvent =
  | { kind: 'on'; lo: number; hi: number; reversed: boolean }
  | { kind: 'own'; bp: number; loaded?: boolean }

type Event = ChainEvent

// A point on a path's contig: where it is on R until (a fragment's last step
// or a departure's leave, `order` 0) or from (a fragment's first step or a
// departure's rejoin, 1). `own` is the bp of the path's own that follow a
// leave
interface Anchor {
  hap: number
  order: 0 | 1
  pos: number
  reversed: boolean
  exit?: true
  own?: number
}

// A fragment or departure as the bp of its contig it holds
type Item = { hap: [number, number] } & (
  | { fragment: WalkFragment }
  | { departure: WalkDeparture }
)

const onR = (start: number) => !Number.isNaN(start)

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
 * `passedTwice`. A piece the cut did not load reads as any other, from its
 * steps on R and the bp of its own between them. The walks on R's own
 * haplotype are left out.
 */
export function walkDepartures(
  { fragments, departures, nodes }: DepartureSource,
  refName: string,
) {
  const length = (id: number) => {
    const node = nodes.get(id)
    return node ? node.end - node.start : 0
  }
  const reference = panSNHaplotypeOrSample(refName)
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
  const byHaplotype = new Map<
    string,
    { h: HaplotypeDepartures; chains: ChainEvent[][]; jumps: WalkDeparture[][] }
  >()
  for (const [name, items] of byPath) {
    const haplotype = panSNHaplotypeOrSample(name)
    if (haplotype === reference || name === refName) {
      continue
    }
    let read = byHaplotype.get(haplotype)
    if (!read) {
      read = {
        h: { haplotype, covered: [], departures: [] },
        chains: [],
        jumps: [],
      }
      byHaplotype.set(haplotype, read)
    }
    const chain = pathEvents(items, length)
    readPath(chain, read.h)
    read.chains.push(chain)
    read.jumps.push(
      items.flatMap(item => ('departure' in item ? [item.departure] : [])),
    )
  }
  return [...byHaplotype.values()].map(({ h, chains, jumps }) => {
    h.departures.sort((a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd)
    h.covered = coveredOnce(h.covered)
    const twice = passesTwice(chains, jumps)
    if (twice.length > 0) {
      h.passedTwice = twice
    }
    return h
  })
}

/**
 * The spans of R a haplotype passes two or more times, in order, from its
 * paths' chains and departures, one list per path: a pass is a stretch a
 * chain walks on R, either strand, or a departure jumping over the R between
 * its ends forward on one strand, either strand, counted once however many
 * records list it. A chain walks the steps its fragments hold once however many
 * fragments hold them, so in a file with `revisited:i:0`, where every read
 * holding a base holds each of its passes, the spans agree at every zoom.
 */
function passesTwice(chains: ChainEvent[][], departures: WalkDeparture[][]) {
  const starts: number[] = []
  const ends: number[] = []
  for (const chain of chains) {
    for (const e of chain) {
      if (e.kind === 'on' && e.hi > e.lo) {
        starts.push(e.lo)
        ends.push(e.hi)
      }
    }
  }
  for (const path of departures) {
    const seen = new Set<number>()
    for (const d of path) {
      if (!seen.has(d.hapStart) && departureKind(d) === 'forward') {
        seen.add(d.hapStart)
        starts.push(Math.min(d.leavePos, d.rejoinPos))
        ends.push(Math.max(d.leavePos, d.rejoinPos))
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
 * the path walks the other way.
 */
export function calledOver(
  h: Pick<HaplotypeDepartures, 'covered' | 'passedTwice'> &
    Partial<Pick<HaplotypeDepartures, 'departures'>>,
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
    !(h.departures ?? []).some(unloadedOver)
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
          own: d.ownBp,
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
      events.push({ kind: 'own', bp: a.own ?? 0 })
    }
  }
  close()
  return events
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
 * first.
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
      .reduce((sum, e) => sum + (e.hi - e.lo || 1), 0)
  const along = bp(false)
  const against = bp(true)
  const progress =
    first && last
      ? (last.reversed ? last.lo : last.hi) -
        (first.reversed ? first.hi : first.lo)
      : 0
  return along === 0 || against === 0 || progress === 0
    ? against > along
    : progress < 0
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
  const crossings: {
    from: number
    to: number
    ownBp: number
    invertedBp: number
    loaded: boolean
  }[] = []
  const spans: [number, number][] = []
  let prevEnd = Number.NaN
  let own = 0
  let inverted = 0
  let loaded = true
  for (const e of flip ? events.toReversed() : events) {
    if (e.kind === 'own') {
      own += e.bp
      loaded &&= e.loaded !== false
    } else if (e.reversed !== flip) {
      inverted += e.hi - e.lo
    } else {
      if (!Number.isNaN(prevEnd) && (e.lo !== prevEnd || own + inverted > 0)) {
        crossings.push({
          from: prevEnd,
          to: e.lo,
          ownBp: own,
          invertedBp: inverted,
          loaded,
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
 * A path's departures in the forward view: its chain's crossings, each a
 * departure from where it leaves R to where it rejoins, a jump back a point
 * at the junction with the bp walked again as `repeatedBp`, and the R it
 * covers, in spans that neither overlap nor touch, so that no two of them
 * read as two paths over the same R.
 */
function readPath(events: Event[], h: HaplotypeDepartures) {
  const { crossings, covered } = chainCrossings(events)
  for (const c of crossings) {
    const repeated = c.to < c.from ? c.from - c.to : 0
    h.departures.push({
      refStart: c.from,
      refEnd: repeated > 0 ? c.from : c.to,
      altLength: c.ownBp + c.invertedBp + repeated,
      invertedBp: c.invertedBp,
      repeatedBp: repeated,
      ...(repeated > 0 ? { copied: [c.to, c.from] } : {}),
      ...(c.loaded ? {} : { loaded: false }),
    })
  }
  for (const span of covered) {
    h.covered.push(span)
  }
}

// One chain's departures and the R it covers, as walkDepartures reads them
export function chainDepartures(events: ChainEvent[]) {
  const h: HaplotypeDepartures = { haplotype: '', covered: [], departures: [] }
  readPath(events, h)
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
