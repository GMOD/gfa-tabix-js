import { panSNMatchesPrefix } from './util.ts'
import { calledOver } from './walkDepartures.ts'

import type { Departure, HaplotypeDepartures } from './walkDepartures.ts'

/**
 * What a haplotype's change states against R. A `deletion` runs no bp of the
 * haplotype's own where it leaves R's out, an `insertion` leaves none of R's
 * out where it runs its own, and a `replacement` does both, at any size on
 * either side. An `inversion` walks R against it, and a `duplication` walks a
 * stretch of R again.
 */
export type MarkKind =
  | 'insertion'
  | 'deletion'
  | 'replacement'
  | 'inversion'
  | 'duplication'

// A mark's two sides: `refLength`, the bp of R its departures leave out, and
// `altLength`, the bp they run, so `delta` is `altLength - refLength`. A
// duplication states the bp it walks again and their span on R.
export interface Mark {
  kind: MarkKind
  refStart: number
  refEnd: number
  refLength: number
  altLength: number
  delta: number
  repeatedBp?: number
  copied?: [number, number]
}

// A mark in a structuralForms result: `site` indexes its `sites`, and `state`
// is the key of the haplotype's state there
export interface SiteMark extends Mark {
  site: number
  state: string
}

/**
 * One state of a site: its key, the median net change of its carriers, and
 * the marks of the carrier with that change, the first by name where several
 * have it. `carriers` are the haplotypes
 * whose own marks give the state, before any folding, and `members` those of
 * the forms in it, folded ones included: the count to print beside a form's
 * row. `0` is R's structure.
 * At a site wider than SUMMED_SITE_BP each change keys on its size and its
 * place, `-20000@1000`: the first span of the common spans it joins, every
 * two of them one place (samePlace), or its own span where it is rarer
 * (commonMarks), written as its start, or as `1000-21000` where a place of
 * the same size starts there too. So every carrier's marks pair one-to-one
 * with `marks`, each pair one place.
 */
export interface SiteState {
  key: string
  delta: number
  marks: SiteMark[]
  carriers: string[]
  members: string[]
}

/**
 * A mark is common where at least minCarriers haplotypes share it, two marks
 * shared where their spans on R are one place (samePlace), and overlapping
 * common marks make one site, whose span is theirs. A rarer mark, or a summed
 * change holding one, states itself at every site it overlaps, so one
 * haplotype's long departure leaves the sites it crosses apart; rarer marks
 * that overlap no common site make sites of their own by overlap. `covered`
 * counts the placed haplotypes with a call there: walks spanning the site's
 * part inside the window, so a mark beside a gap in them is no call, as is
 * one under a run past a window edge that what the haplotype runs beyond it,
 * unread, could make a mark of or undo (unreadPast). An
 * `edge` site is one most haplotypes in the window have no call at; forms
 * key it as any other, a haplotype with no call there stating `.`. A
 * `shared` site is one where
 * every form but `other` is in one state, a call. Every other site is
 * informative.
 */
export interface Site {
  refStart: number
  refEnd: number
  edge: boolean
  shared: boolean
  covered: number
  states: SiteState[]
}

/**
 * Haplotypes with one state at every site, each member's
 * own changes agreeing with it there (formContradictions checks this).
 * `states` holds a SiteState key per informative site, `.` (NO_CALL_STATE)
 * where the form's walks do not span it, and `~` (RARER_STATE) for a change
 * that agrees with no state the site keeps, where fewer than minCarriers of
 * the haplotypes `~` there fit closely any one rarer state one of them states;
 * `key` joins them.
 * `marks` are its states' marks in R order, those of shared sites included,
 * and `net` sums them, counting at each site a piece that two summed sites
 * share. The `other` form, key `*` (OTHER_STATE), holds the haplotypes no
 * common form fits and states nothing of them.
 */
export interface Form {
  members: string[]
  key: string
  states: string[]
  marks: SiteMark[]
  net: number
}

export interface FormsOptions {
  // the smallest change a form tells apart; `auto`, the default, follows the
  // window's width (autoFloor)
  floorBp?: number | 'auto'
  // departures of one haplotype nearer than this on R join
  joinBp?: number
  minCarriers?: number
  window?: { start: number; end: number }
  // samples or `sample#haplotype`s to leave out, such as a second reference
  // carried as a haplotype
  exclude?: string[]
  // fold a state under minCarriers into a common state its change agrees
  // with, and put a haplotype of a form under minCarriers in a common form
  // whose every state fits it, or in `other`; true by default. Off, every
  // haplotype keeps its own state at every site
  foldRareForms?: boolean
}

/**
 * The forms a window's haplotypes fall into. `informative` indexes the sites
 * where the forms differ, or state no call or `~`, whatever the carriers of
 * their states. `placed` counts the haplotypes in a
 * form, and `unplaced` lists those with no call in the window and no form.
 * `pastEdge` lists those of `unplaced` with a change touching the window that
 * runs past one of its edges or over contig the read did not load.
 * `rareCarriers` carry a state too rare to stand alone, folded into a common
 * state or `~`, or a form too rare to stand alone; a state standing among the
 * rarer stands alone.
 */
export interface StructuralForms {
  sites: Site[]
  informative: number[]
  forms: Form[]
  placed: number
  unplaced: string[]
  pastEdge: string[]
  rareCarriers: string[]
  minCarriers: number
  floorBp: number
}

// The smallest change detected
export const STRUCTURAL_BP = 50

export const FLOOR_PRESETS = [50, 1000, 10_000] as const

// A form's state at a site where it keeps R's structure, where its walks have
// no call, where it makes a change that agrees with no state the site keeps
// and too few others fit to stand, and the `other` form's, which states nothing
export const REFERENCE_STATE = '0'
export const NO_CALL_STATE = '.'
export const RARER_STATE = '~'
export const OTHER_STATE = '*'

/**
 * The floor for a window `widthBp` wide: about 10 px at 1,000 px, snapped to a
 * preset, so 50 bp under 25 kb, 1 kb to 300 kb and 10 kb past it
 */
export function autoFloor(widthBp: number) {
  const px = widthBp / 100
  const [fine, medium, coarse] = FLOOR_PRESETS
  return px < 250 ? fine : px < 3000 ? medium : coarse
}

export const minCarriersFor = (haplotypes: number) =>
  Math.max(1, Math.round(haplotypes / 100))

export function changeKind(refLength: number, altLength: number) {
  return altLength === 0
    ? 'deletion'
    : refLength === 0
      ? 'insertion'
      : 'replacement'
}

const PLAIN_KINDS = new Set<MarkKind>(['insertion', 'deletion', 'replacement'])

// The second significant figure's place value: 1,000 for 10-99 kb
const figureUnit = (n: number) => 10 ** (Math.floor(Math.log10(n)) - 1)

const twoFigures = (n: number) => {
  const unit = figureUnit(n)
  return Math.round(Math.round(n / unit) * unit)
}

/**
 * A mark's state, its kind and its size change to two significant figures:
 * one repeat unit is one state wherever the walk's boundaries fall (22,201 and
 * 22,204 bp are both `+22000`), and two units another. A deletion keys as `-`
 * and an insertion as `+`, a replacement as `r-` or `r+` and a duplication as
 * `d`. An inversion keys on its span.
 */
export function stateKey(m: Mark) {
  const sign = m.delta > 0 ? '+' : '-'
  switch (m.kind) {
    case 'inversion':
      return `v${twoFigures(Math.max(Math.abs(m.delta), m.refEnd - m.refStart, 1))}`
    case 'replacement':
      return `r${sign}${twoFigures(Math.abs(m.delta))}`
    case 'duplication':
      return `d${twoFigures(m.delta)}`
    default:
      return `${sign}${twoFigures(Math.abs(m.delta))}`
  }
}

interface Joined {
  refStart: number
  refEnd: number
  delta: number
  refBp: number
  ownBp: number
  invertedBp: number
  repeatedBp: number
  copied?: [number, number]
  loaded: boolean
  gap?: true
}

const refOf = (d: Departure) => d.refEnd - d.refStart

const deltaOf = (d: Departure) => d.altLength - refOf(d)

// A departure that changes R's length, walks R against it or walks it again,
// or runs over contig the read did not load; one that runs as many bp of its
// own as it leaves out of R and does none of these says nothing a mark states
const isStructural = (d: Departure) =>
  deltaOf(d) !== 0 || d.invertedBp > 0 || d.repeatedBp > 0 || d.loaded === false

// A departure under STRUCTURAL_BP on both sides, which no mark states alone
const isSmall = (d: Departure) =>
  refOf(d) < STRUCTURAL_BP && d.altLength < STRUCTURAL_BP

function joinRun(departures: Departure[], joinBp: number) {
  const out: Joined[] = []
  for (const d of departures) {
    const last = out.at(-1)
    if (last && !last.gap && !d.gap && d.refStart - last.refEnd < joinBp) {
      last.refEnd = Math.max(last.refEnd, d.refEnd)
      last.delta += deltaOf(d)
      last.refBp += refOf(d)
      last.ownBp += d.altLength
      last.invertedBp += d.invertedBp
      last.repeatedBp += d.repeatedBp
      last.loaded &&= d.loaded !== false
      if (d.copied) {
        last.copied = last.copied
          ? [
              Math.min(last.copied[0], d.copied[0]),
              Math.max(last.copied[1], d.copied[1]),
            ]
          : d.copied
      }
    } else {
      out.push({
        refStart: d.refStart,
        refEnd: d.refEnd,
        delta: deltaOf(d),
        refBp: refOf(d),
        ownBp: d.altLength,
        invertedBp: d.invertedBp,
        repeatedBp: d.repeatedBp,
        ...(d.copied ? { copied: d.copied } : {}),
        loaded: d.loaded !== false,
        ...(d.gap ? { gap: true } : {}),
      })
    }
  }
  return out
}

// The structural departures nearer than `joinBp` on R joined, summing their
// sides. A small one joins only another small one, so an indel no mark states
// alone neither names a change beside it nor widens it, while a repeat's
// change that walks split into small pieces still adds up. A gap in the
// assembly joins none, and none across it
export function joinDepartures(departures: Departure[], joinBp: number) {
  const structural = departures.filter(isStructural)
  return joinRun(
    structural.filter(d => d.gap ?? isSmall(d)),
    joinBp,
  )
    .filter(d => !d.gap)
    .concat(
      joinRun(
        structural.filter(d => d.gap ?? !isSmall(d)),
        joinBp,
      ),
    )
    .sort((a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd)
}

function markOf(d: Joined, floorBp: number): Mark | undefined {
  const size = Math.abs(d.delta)
  const kind: MarkKind | undefined =
    size < floorBp
      ? d.invertedBp >= floorBp
        ? 'inversion'
        : undefined
      : d.repeatedBp >= STRUCTURAL_BP && d.delta > 0
        ? 'duplication'
        : changeKind(d.refBp, d.ownBp)
  return (
    kind && {
      kind,
      refStart: d.refStart,
      refEnd: d.refEnd,
      refLength: d.refBp,
      altLength: d.ownBp,
      delta: d.delta,
      ...(kind === 'duplication' ? { repeatedBp: d.repeatedBp } : {}),
      ...(kind === 'duplication' && d.copied ? { copied: d.copied } : {}),
    }
  )
}

// The widest site whose plain changes sum into one per haplotype. The gate
// windows' repeats that walks split run up to 600 bp, and the next wider
// informative sites, 3.8 kb and up, hold separate changes
export const SUMMED_SITE_BP = 1000

interface RefRun {
  refStart: number
  refEnd: number
}

/**
 * Whether a run on R, its ends 0-based breakpoints and the R it covers
 * [refStart, refEnd), touches the window [start, end): a stretch where it
 * covers some of the window, a point, such as an insertion or a tandem copy's
 * junction, where it lies within the window's edges, both included. A
 * deletion ending where the window starts does not touch it
 */
export const touchesWindow = (
  run: RefRun,
  window: { start: number; end: number },
) =>
  run.refStart === run.refEnd
    ? run.refStart >= window.start && run.refStart <= window.end
    : run.refEnd > window.start && run.refStart < window.end

// `window` widened to the far ends of the runs touching it
export function reachOf(
  runs: RefRun[],
  window: { start: number; end: number },
) {
  return runs
    .filter(run => touchesWindow(run, window))
    .reduce(
      (span, run) => ({
        start: Math.min(span.start, run.refStart),
        end: Math.max(span.end, run.refEnd),
      }),
      window,
    )
}

/**
 * A haplotype's departures joined and kept where they touch the window, its
 * marks, and its plain pieces: the joined departures that make no mark of
 * their own kind, an inversion or duplication. A piece running past a window
 * edge is `crossing`. One that what the haplotype runs past that edge, unread,
 * could make a mark of or undo (unreadPast), and one holding a departure over
 * contig the read did not load, is `unread` and states no change; the rest
 * are known whole and count as any other piece
 */
function haplotypePieces(
  departures: Departure[],
  covered: [number, number][],
  floorBp: number,
  joinBp: number,
  window?: FormsOptions['window'],
) {
  const touching = joinDepartures(departures, joinBp).filter(
    d => !window || touchesWindow(d, window),
  )
  const crossing = touching.filter(
    d => !!window && (d.refStart < window.start || d.refEnd > window.end),
  )
  const unread = touching.filter(
    d =>
      !d.loaded ||
      (crossing.includes(d) &&
        !!window &&
        unreadPast(d, covered, floorBp, joinBp, window)),
  )
  const marked = touching
    .filter(d => !unread.includes(d))
    .map(d => ({ d, mark: markOf(d, floorBp) }))
  return {
    marks: marked.flatMap(({ mark }) => (mark ? [mark] : [])),
    plain: marked.flatMap(({ d, mark }) =>
      mark && !PLAIN_KINDS.has(mark.kind) ? [] : [d],
    ),
    crossing,
    unread,
  }
}

// `covered` less the R inside each of `gaps`
function coveredOutside(covered: [number, number][], gaps: Joined[]) {
  return gaps.reduce(
    (spans, { refStart, refEnd }) =>
      spans.flatMap(([a, b]) => {
        const parts: [number, number][] =
          refEnd <= a || refStart >= b
            ? [[a, b]]
            : [
                [a, refStart],
                [refEnd, b],
              ]
        return parts.filter(([s, e]) => s < e)
      }),
    covered,
  )
}

/**
 * `window` widened to the far ends of the changes touching it that run past
 * either of its edges, each change a haplotype's departures nearer than
 * `joinBp` on R joined, as structuralForms joins them; `window` itself where
 * none does. The haplotypes `exclude` names, as structuralForms takes it,
 * widen nothing, and with `loadedOnly` neither do the departures over contig
 * the read did not load, whose far ends may lie megabases off. One across a gap
 * in an assembly never does: no read shows it whole.
 */
export function crossedSpan(
  haplotypes: HaplotypeDepartures[],
  window: { start: number; end: number },
  {
    joinBp = STRUCTURAL_BP,
    exclude = [],
    loadedOnly = false,
  }: { joinBp?: number; exclude?: string[]; loadedOnly?: boolean } = {},
) {
  return reachOf(
    haplotypes
      .filter(
        h => !exclude.some(prefix => panSNMatchesPrefix(h.haplotype, prefix)),
      )
      .flatMap(h =>
        joinDepartures(
          h.departures.filter(
            d => !d.gap && (!loadedOnly || d.loaded !== false),
          ),
          joinBp,
        ),
      ),
    window,
  )
}

/**
 * A haplotype's marks of at least `floorBp`: its departures nearer than
 * `joinBp` on R joined, and those touching the window and running past
 * neither of its edges kept.
 * structuralForms then sums the plain changes at each site, so these are the
 * marks the sites come from, not each haplotype's state.
 */
export function haplotypeMarks(
  departures: Departure[],
  {
    floorBp = STRUCTURAL_BP,
    joinBp = STRUCTURAL_BP,
    window,
  }: { floorBp?: number; joinBp?: number; window?: FormsOptions['window'] },
) {
  return haplotypePieces(departures, [], floorBp, joinBp, window).marks
}

function siteChange(pieces: Joined[], floorBp: number) {
  const delta = pieces.reduce((s, d) => s + d.delta, 0)
  const refLength = pieces.reduce((s, d) => s + d.refBp, 0)
  const altLength = pieces.reduce((s, d) => s + d.ownBp, 0)
  return Math.abs(delta) < floorBp
    ? undefined
    : ({
        kind: changeKind(refLength, altLength),
        refStart: pieces.reduce((s, d) => Math.min(s, d.refStart), Infinity),
        refEnd: pieces.reduce((s, d) => Math.max(s, d.refEnd), -Infinity),
        refLength,
        altLength,
        delta,
      } satisfies Mark)
}

const sumDelta = (marks: Mark[]) => marks.reduce((s, m) => s + m.delta, 0)

/**
 * Two net changes agree where both are under `floorBp`, or they differ by
 * under `floorBp`, under a tenth of the larger, or under the last figure a
 * state key gives a change of `size`
 */
export const agrees = (a: number, b: number, floorBp: number, size = 0) =>
  Math.max(Math.abs(a), Math.abs(b)) < floorBp ||
  Math.abs(a - b) <
    Math.max(
      floorBp,
      0.1 * Math.max(Math.abs(a), Math.abs(b)),
      size > 0 ? figureUnit(size) : 0,
    )

const sizeOf = (m: Mark) =>
  m.kind === 'inversion' ? m.refEnd - m.refStart : Math.abs(m.delta)

export const largestChange = (marks: Mark[]) =>
  marks.reduce((most, m) => Math.max(most, sizeOf(m)), 0)

const kindsOf = (marks: Mark[]) =>
  marks
    .map(m => m.kind)
    .sort()
    .join(' ')

/**
 * Two net changes differ by under a tenth of the larger, or under the last
 * figure a state key gives a change of `size`: `agrees` without its floor
 * term. A rarer state stands with the haplotypes that agree with it closely,
 * since no common state vouches for its size: by the floor alone, 1,040 and
 * 1,960 bp inserted under a 1 kb floor would stand as one state of a size
 * most of them do not have.
 */
export const agreesClosely = (a: number, b: number, size = 0) =>
  Math.abs(a - b) <
  Math.max(
    0.1 * Math.max(Math.abs(a), Math.abs(b)),
    size > 0 ? figureUnit(size) : 0,
  )

const marksAgreeBy = (
  a: Mark[],
  b: Mark[],
  same: (x: number, y: number, size?: number) => boolean,
) =>
  kindsOf(a) === kindsOf(b) &&
  same(
    sumDelta(a),
    sumDelta(b),
    Math.max(largestChange(a), largestChange(b)),
  ) &&
  same(largestChange(a), largestChange(b))

// Two sets of marks at one site make the same kinds of change and agree in net
// change and in largest change
export const statesAgree = (a: Mark[], b: Mark[], floorBp: number) =>
  marksAgreeBy(a, b, (x, y, size) => agrees(x, y, floorBp, size))

// The same, agreeing closely
export const statesAgreeClosely = (a: Mark[], b: Mark[]) =>
  marksAgreeBy(a, b, agreesClosely)

const covers = (covered: [number, number][], start: number, end: number) =>
  covered.some(([a, b]) => a <= start && b >= end)

/**
 * Whether a run past a window edge leaves the R under it no call: where it has
 * a side at the floor, as what the haplotype runs past the edge can undo it,
 * or where its walks are read less than `joinBp` past its far end, as more may
 * join it. A run under the floor on both sides and read `joinBp` past is no
 * mark whatever lies beyond, so the R under it is called
 */
const unreadPast = (
  d: Joined,
  covered: [number, number][],
  floorBp: number,
  joinBp: number,
  window: { start: number; end: number },
) =>
  Math.max(d.refBp, d.ownBp) >= floorBp ||
  (d.refStart < window.start &&
    !covers(covered, d.refStart - joinBp, d.refStart)) ||
  (d.refEnd > window.end && !covers(covered, d.refEnd, d.refEnd + joinBp))

const overlaps = (
  covered: [number, number][],
  window: { start: number; end: number },
) => covered.some(([a, b]) => touchesWindow({ refStart: a, refEnd: b }, window))

interface Span {
  start: number
  end: number
}

// Whether each of two spans on R covers at least half of the other, a point
// taking 1 bp
const halfCover = (a: Span, b: Span) => {
  const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start)
  return 2 * overlap >= a.end - a.start && 2 * overlap >= b.end - b.start
}

const spanOf = (m: Pick<Mark, 'refStart' | 'refEnd'>): Span => ({
  start: m.refStart,
  end: Math.max(m.refEnd, m.refStart + 1),
})

/**
 * Whether two spans on R are one place: each covers half of the other, or
 * they overlap and their starts and their ends each lie under `joinBp` apart.
 * Departures nearer than `joinBp` join into one run, so a run's ends are known
 * to that much: 28 kb inserted alone and 28 kb inserted with 52 bp nine bases
 * on are one insertion at one place.
 */
const samePlace = (a: Span, b: Span, joinBp: number) =>
  halfCover(a, b) ||
  (Math.min(a.end, b.end) > Math.max(a.start, b.start) &&
    Math.abs(a.start - b.start) < joinBp &&
    Math.abs(a.end - b.end) < joinBp)

// Whether `as` and `bs` pair one-to-one with `pairs` true of every pair
function pairOneToOne<T>(as: T[], bs: T[], pairs: (a: T, b: T) => boolean) {
  const holder = bs.map(() => -1)
  const place = (i: number, seen: Set<number>): boolean =>
    bs.some((b, j) => {
      let placed = false
      if (!seen.has(j) && pairs(as[i]!, b)) {
        seen.add(j)
        placed = holder[j]! < 0 || place(holder[j]!, seen)
        if (placed) {
          holder[j] = i
        }
      }
      return placed
    })
  return as.length === bs.length && as.every((_, i) => place(i, new Set()))
}

// The first of `spans`, sorted by start, starting at or after `from`
const firstFrom = (spans: Span[], from: number) => {
  let lo = 0
  let hi = spans.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (spans[mid]!.start < from) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  return lo
}

// Spans by start, then end
const byStartEnd = (a: Span, b: Span) => a.start - b.start || a.end - b.end

// Marks of at least `minCarriers` haplotypes, two marks shared where their
// spans are one place (samePlace), and each mark's place: spans every two of
// which are one place, named by the first. The common spans take places
// most carried first, then by start and end, each joining the place whose
// spans it is all one place with that has the most carriers, then the
// earliest start and end, or starting its own, and a rarer mark's place is
// its own span.
// Each span is one place's first at most, so these orders are total and the
// places do not depend on the order of the haplotypes. Marks of one span
// compare once, and a mark stops gathering sharers at minCarriers
function commonMarks(marksBy: Mark[][], minCarriers: number, joinBp: number) {
  const bySpan = new Map<string, Span & { marks: Mark[]; haps: Set<number> }>()
  marksBy.forEach((marks, hap) => {
    for (const m of marks) {
      const span = spanOf(m)
      const key = `${span.start} ${span.end}`
      const group = bySpan.get(key) ?? { ...span, marks: [], haps: new Set() }
      group.marks.push(m)
      group.haps.add(hap)
      bySpan.set(key, group)
    }
  })
  const all = [...bySpan.values()].sort(byStartEnd)
  const sharers = all.map(g => new Set(g.haps))
  const gather = (into: Set<number>, from: Set<number>) => {
    for (const hap of from) {
      if (into.size >= minCarriers) {
        return
      }
      into.add(hap)
    }
  }
  all.forEach((a, i) => {
    const reach = Math.max((a.end - a.start) / 2, joinBp)
    for (
      let j = i + 1;
      j < all.length && all[j]!.start <= a.start + reach;
      j++
    ) {
      const b = all[j]!
      if (samePlace(a, b, joinBp)) {
        gather(sharers[i]!, b.haps)
        gather(sharers[j]!, a.haps)
      }
    }
  })
  const common = all.filter((_, i) => sharers[i]!.size >= minCarriers)
  // a span that half-covers another is at most twice as long, so a place
  // whose first span is one place with it starts no earlier than twice its
  // length, or joinBp, before it
  const places: (Span & { spans: Span[]; carriers: number })[] = []
  const placeOf = new Map<Span, Span>()
  for (const g of common.toSorted(
    (a, b) => b.haps.size - a.haps.size || byStartEnd(a, b),
  )) {
    let best: (typeof places)[number] | undefined
    for (
      let k = firstFrom(
        places,
        g.start - Math.max(2 * (g.end - g.start), joinBp),
      );
      k < places.length && places[k]!.start <= g.end;
      k++
    ) {
      const p = places[k]!
      if (
        (!best || (p.carriers - best.carriers || byStartEnd(best, p)) > 0) &&
        p.spans.every(span => samePlace(span, g, joinBp))
      ) {
        best = p
      }
    }
    if (best) {
      best.spans.push(g)
      best.carriers += g.haps.size
      placeOf.set(g, best)
    } else {
      const place = {
        start: g.start,
        end: g.end,
        spans: [g],
        carriers: g.haps.size,
      }
      places.splice(firstFrom(places, g.start), 0, place)
      placeOf.set(g, place)
    }
  }
  return {
    common: new Set(common.flatMap(g => g.marks)),
    place: new Map(
      all.flatMap(g => g.marks.map(m => [m, placeOf.get(g) ?? g])),
    ),
  }
}

function unionSpans(marks: Mark[]) {
  const spans = marks
    .map(m => [m.refStart, m.refEnd] as const)
    .sort((a, b) => a[0] - b[0])
  const sites: [number, number][] = []
  for (const [start, end] of spans) {
    const last = sites.at(-1)
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end)
    } else {
      sites.push([start, end])
    }
  }
  return sites
}

// The spans of overlapping common marks, then of overlapping rarer marks that
// overlap none of those
const isPlainState = (s: string) => s !== NO_CALL_STATE && s !== RARER_STATE

function siteSpans(marks: Mark[], common: Set<Mark>) {
  const commonSpans = unionSpans(marks.filter(m => common.has(m)))
  const apart = marks.filter(
    m => !common.has(m) && sitesOver(commonSpans, m).length === 0,
  )
  return [...commonSpans, ...unionSpans(apart)].sort((a, b) => a[0] - b[0])
}

// The indices of the sites `m` touches
function sitesOver(
  sites: [number, number][],
  m: Pick<Mark, 'refStart' | 'refEnd'>,
) {
  let lo = 0
  let hi = sites.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sites[mid]![1] < m.refStart) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  const over: number[] = []
  for (let i = lo; i < sites.length && sites[i]![0] <= m.refEnd; i++) {
    if (touchesWindow(m, { start: sites[i]![0], end: sites[i]![1] })) {
      over.push(i)
    }
  }
  return over
}

/**
 * Groups haplotypes by the structural changes their walks make over a
 * window. Each haplotype's own marks make its state at a site, so a change
 * nested in another counts once. A state with fewer than minCarriers folds
 * only into a common state its change agrees with (`agrees`; where the site
 * keys on place, change by change, each pair one place).
 * Among the haplotypes left over, a rarer state that minCarriers of them fit
 * closely (`agreesClosely`), its own stated carrier one of them, stands as a
 * state of the site and takes them, the one the most fit first (mostFitting).
 * So a haplotype is `~` at a site only where its change agrees with no state
 * the site keeps, and fewer than minCarriers of the haplotypes left `~` there
 * fit closely any one rarer state one of them states; a no call stays one. A
 * haplotype whose form has fewer than minCarriers joins the largest common
 * form whose every state fits it, closely where the state stands among the
 * rarer, or `other`. So every haplotype in a state standing among the rarer
 * agrees with it closely.
 */
export function structuralForms(
  input: HaplotypeDepartures[],
  opts: FormsOptions = {},
): StructuralForms {
  const exclude = opts.exclude ?? []
  const haplotypes = input.filter(
    h => !exclude.some(prefix => panSNMatchesPrefix(h.haplotype, prefix)),
  )
  const minCarriers = opts.minCarriers ?? minCarriersFor(haplotypes.length)
  const window = opts.window ?? extent(haplotypes)
  const floorBp =
    opts.floorBp === undefined || opts.floorBp === 'auto'
      ? autoFloor(window.end - window.start)
      : Math.max(STRUCTURAL_BP, opts.floorBp)
  const joinBp = opts.joinBp ?? STRUCTURAL_BP
  const keepRare = opts.foldRareForms === false
  const piecesBy = haplotypes.map(h =>
    haplotypePieces(h.departures, h.covered, floorBp, joinBp, opts.window),
  )
  const marksBy = piecesBy.map(p => p.marks)
  const { common: sharedMarks, place } = commonMarks(
    marksBy,
    minCarriers,
    joinBp,
  )
  const spans = siteSpans(marksBy.flat(), sharedMarks)
  const summed = spans.map(([a, b]) => b - a <= SUMMED_SITE_BP)
  const rawAt = piecesBy.map(({ marks, plain }) => {
    const at = new Map<number, Mark[]>()
    const add = (i: number, m: Mark) => {
      at.set(i, [...(at.get(i) ?? []), m])
    }
    for (const m of marks) {
      for (const i of sitesOver(spans, m)) {
        if (!PLAIN_KINDS.has(m.kind) || !summed[i]!) {
          add(i, m)
        }
      }
    }
    const plainAt = new Map<number, Joined[]>()
    for (const d of plain) {
      for (const i of sitesOver(spans, d)) {
        if (summed[i]!) {
          plainAt.set(i, [...(plainAt.get(i) ?? []), d])
        }
      }
    }
    for (const [i, pieces] of plainAt) {
      const m = siteChange(pieces, floorBp)
      if (m) {
        add(i, m)
      }
    }
    return at
  })
  // a mark's state at a site keyed on place: its size at its place's start,
  // or at its place's span where the same size has another place starting
  // there
  const placeEnds = new Map<string, Set<number>>()
  for (const m of marksBy.flat()) {
    const p = place.get(m)!
    const key = `${stateKey(m)}@${p.start}`
    placeEnds.set(key, (placeEnds.get(key) ?? new Set()).add(p.end))
  }
  const placedKey = (m: Mark) => {
    const p = place.get(m)!
    const key = `${stateKey(m)}@${p.start}`
    return placeEnds.get(key)!.size > 1 ? `${key}-${p.end}` : key
  }
  const marksAt = rawAt.map(
    at =>
      new Map(
        [...at].map(([site, ms]) => {
          ms.sort((a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd)
          const state = ms
            .map(m => (summed[site]! ? stateKey(m) : placedKey(m)))
            .join(';')
          return [site, ms.map((m): SiteMark => ({ ...m, site, state }))]
        }),
      ),
  )
  const called = haplotypes.map((h, j) =>
    coveredOutside(h.covered, piecesBy[j]!.unread),
  )
  const raw = spans.map(([siteStart, siteEnd], i) => {
    const start = Math.max(siteStart, window.start)
    const end = Math.min(siteEnd, window.end)
    return haplotypes.map((h, j) =>
      calledOver(
        { covered: called[j]!, passedTwice: h.passedTwice, gaps: h.gaps },
        start,
        end,
        opts.window,
      ) && !piecesBy[j]!.unread.some(d => touchesWindow(d, { start, end }))
        ? (marksAt[j]!.get(i)?.[0]!.state ?? REFERENCE_STATE)
        : NO_CALL_STATE,
    )
  })
  const inWindow = called.map(c => overlaps(c, window))
  const windowCount = inWindow.filter(Boolean).length
  const edge = raw.map(
    states =>
      2 * states.filter((s, j) => inWindow[j]! && s !== NO_CALL_STATE).length <
      windowCount,
  )
  const isPlaced = haplotypes.map(
    (_, j) =>
      inWindow[j]! &&
      (edge.every(Boolean) ||
        raw.some((states, i) => !edge[i]! && states[j] !== NO_CALL_STATE)),
  )
  const placed = haplotypes.flatMap((_, j) => (isPlaced[j]! ? [j] : []))
  const fitsBy =
    (same: (a: Mark[], b: Mark[]) => boolean) =>
    (j: number, i: number, state: SiteState) => {
      const own = marksAt[j]!.get(i) ?? []
      return summed[i]!
        ? same(state.marks, own)
        : pairOneToOne(
            state.marks,
            own,
            (a, b) => samePlace(spanOf(a), spanOf(b), joinBp) && same([a], [b]),
          )
    }
  const fits = fitsBy((a, b) => statesAgree(a, b, floorBp))
  const fitsClosely = fitsBy(statesAgreeClosely)
  const rare = new Set<string>()
  const sites: Site[] = []
  const keyed: number[] = []
  const folded: string[][] = []
  spans.forEach(([refStart, refEnd], i) => {
    const states = raw[i]!
    const carriers = new Map<string, number[]>()
    for (const j of placed) {
      const list = carriers.get(states[j]!)
      if (list) {
        list.push(j)
      } else {
        carriers.set(states[j]!, [j])
      }
    }
    const ranked = [...carriers].sort(
      (a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1),
    )
    const statedBy = new Map<string, number>()
    const siteStates = ranked.flatMap(([key, js]): SiteState[] => {
      if (key === NO_CALL_STATE) {
        return []
      }
      const byDelta = js
        .map(j => ({ j, marks: marksAt[j]!.get(i) ?? [] }))
        .map(c => ({ ...c, delta: sumDelta(c.marks) }))
        .sort(
          (a, b) =>
            a.delta - b.delta ||
            (haplotypes[a.j]!.haplotype < haplotypes[b.j]!.haplotype ? -1 : 1),
        )
      const median = byDelta[Math.floor(byDelta.length / 2)]!
      statedBy.set(key, median.j)
      return [
        {
          key,
          delta: median.delta,
          marks: median.marks,
          carriers: js.map(j => haplotypes[j]!.haplotype),
          members: [],
        },
      ]
    })
    sites.push({
      refStart,
      refEnd,
      edge: edge[i]!,
      shared: false,
      covered: placed.length - (carriers.get(NO_CALL_STATE)?.length ?? 0),
      states: siteStates,
    })
    const common = siteStates.filter(s => s.carriers.length >= minCarriers)
    keyed.push(i)
    const stays = states.map(
      (state, j) =>
        keepRare ||
        !isPlaced[j]! ||
        state === NO_CALL_STATE ||
        state === REFERENCE_STATE ||
        (carriers.get(state)?.length ?? 0) >= minCarriers,
    )
    const fold = states.map((state, j) => {
      const into = stays[j]! ? [] : common.filter(s => fits(j, i, s))
      return stays[j]!
        ? state
        : into.length > 0
          ? nearest(into, s => s.delta, sumDelta(marksAt[j]!.get(i) ?? [])).key
          : RARER_STATE
    })
    const rarer = siteStates.filter(
      s => s.key !== REFERENCE_STATE && s.carriers.length < minCarriers,
    )
    const left = placed.filter(j => fold[j] === RARER_STATE)
    let fitting = rarer.map(state => ({
      state,
      fit: left.filter(j => fitsClosely(j, i, state)),
    }))
    const stood = new Set<number>()
    const netAt = (j: number) => sumDelta(marksAt[j]!.get(i) ?? [])
    const rank = (f: (typeof fitting)[number]) => ({
      ...f,
      own: f.fit.filter(j => states[j] === f.state.key).length,
      off: Math.abs(f.state.delta - medianOf(f.fit.map(netAt))),
    })
    let most = mostFitting(fitting.map(rank), statedBy)
    while (most && most.fit.length >= minCarriers) {
      const { state, fit } = most
      for (const j of fit) {
        fold[j] = state.key
        stood.add(j)
      }
      fitting = fitting.map(f => ({
        state: f.state,
        fit: f.fit.filter(j => !stood.has(j)),
      }))
      most = mostFitting(fitting.map(rank), statedBy)
    }
    for (const j of placed) {
      if (!stays[j]! && !stood.has(j)) {
        rare.add(haplotypes[j]!.haplotype)
      }
    }
    folded.push(fold)
  })
  const byKey = new Map<string, { states: string[]; members: string[] }>()
  for (const j of placed) {
    const states = folded.map(fold => fold[j]!)
    const key = states.join('|')
    const form = byKey.get(key)
    if (form) {
      form.members.push(haplotypes[j]!.haplotype)
    } else {
      byKey.set(key, { states, members: [haplotypes[j]!.haplotype] })
    }
  }
  const grouped = [...byKey.values()]
  const common = keepRare
    ? grouped
    : grouped.filter(f => f.members.length >= minCarriers)
  const kept = common.length > 0 ? common : grouped
  const matches = (j: number, k: number, key: string) => {
    const own = folded[k]![j]!
    const state = sites[keyed[k]!]!.states.find(s => s.key === key)
    return (
      key === own ||
      (isPlainState(key) &&
        isPlainState(own) &&
        !!state &&
        (state.carriers.length < minCarriers
          ? fitsClosely(j, keyed[k]!, state)
          : fits(j, keyed[k]!, state)))
    )
  }
  const largestFirst = kept.toSorted(
    (a, b) =>
      b.members.length - a.members.length ||
      (a.states.join('|') < b.states.join('|') ? -1 : 1),
  )
  const keptMembers = new Set(kept.flatMap(f => f.members))
  const other: string[] = []
  for (const j of placed) {
    const name = haplotypes[j]!.haplotype
    if (!keptMembers.has(name)) {
      const into = largestFirst.find(f =>
        f.states.every((key, k) => matches(j, k, key)),
      )
      ;(into ? into.members : other).push(name)
      rare.add(name)
    }
  }
  const told = keyed.map((_, k) => {
    const first = kept[0]?.states[k]
    return (
      first === NO_CALL_STATE ||
      first === RARER_STATE ||
      kept.some(f => f.states[k] !== first)
    )
  })
  keyed.forEach((i, k) => {
    sites[i]!.shared = !told[k]!
    const formState = new Map(
      kept.flatMap(f => f.members.map(m => [m, f.states[k]!] as const)),
    )
    for (const state of sites[i]!.states) {
      state.members = haplotypes.flatMap(h =>
        formState.get(h.haplotype) === state.key ? [h.haplotype] : [],
      )
    }
  })
  const informative = keyed.filter((_, k) => told[k]!)
  const stateAt = (i: number, key: string) =>
    sites[i]!.states.find(s => s.key === key)?.marks ?? []
  const forms = kept.map(({ states, members }): Form => {
    const marks = onceEach(
      spans,
      keyed.flatMap((i, k) => stateAt(i, states[k]!)),
    ).sort((a, b) => a.refStart - b.refStart)
    const formStates = states.filter((_, k) => told[k]!)
    return {
      members,
      key: formStates.join('|'),
      states: formStates,
      marks,
      net: sumDelta(marks),
    }
  })
  const otherForm: Form[] =
    other.length > 0
      ? [
          {
            members: other,
            key: OTHER_STATE,
            states: informative.map(() => OTHER_STATE),
            marks: [],
            net: 0,
          },
        ]
      : []
  return {
    sites,
    informative,
    forms: [...sortForms(forms), ...otherForm],
    placed: placed.length,
    unplaced: haplotypes.flatMap((h, j) => (isPlaced[j]! ? [] : [h.haplotype])),
    pastEdge: haplotypes.flatMap((h, j) =>
      !isPlaced[j]! &&
      (piecesBy[j]!.crossing.length > 0 || piecesBy[j]!.unread.length > 0)
        ? [h.haplotype]
        : [],
    ),
    rareCarriers: haplotypes
      .filter(h => rare.has(h.haplotype))
      .map(h => h.haplotype),
    minCarriers,
    floorBp,
  }
}

// A rarer mark over several sites states itself at each, and counts once
function onceEach(spans: [number, number][], marks: SiteMark[]) {
  const seen = new Set<string>()
  return marks.filter(m => {
    const over = sitesOver(spans, m)
    const key =
      over.length > 1
        ? `${stateKey(m)} ${over.join(',')}`
        : `${m.kind} ${m.refStart} ${m.refEnd} ${m.delta}`
    const fresh = !seen.has(key)
    seen.add(key)
    return fresh
  })
}

function extent(haplotypes: HaplotypeDepartures[]) {
  let start = Infinity
  let end = -Infinity
  for (const h of haplotypes) {
    for (const [a, b] of h.covered) {
      start = Math.min(start, a)
      end = Math.max(end, b)
    }
  }
  return start <= end ? { start, end } : { start: 0, end: 0 }
}

// Of the states whose stated carrier (`statedBy`) is among those fitting it,
// the one the most fit, then the most of its own carriers among them, then
// the one whose change is nearest the median of theirs (`off`), then the
// first by key
const mostFitting = (
  fitting: { state: SiteState; fit: number[]; own: number; off: number }[],
  statedBy: Map<string, number>,
) =>
  fitting
    .filter(f => f.fit.includes(statedBy.get(f.state.key)!))
    .toSorted(
      (a, b) =>
        b.fit.length - a.fit.length ||
        b.own - a.own ||
        a.off - b.off ||
        (a.state.key < b.state.key ? -1 : 1),
    )[0]

const medianOf = (ns: number[]) =>
  ns.toSorted((a, b) => a - b)[Math.floor(ns.length / 2)] ?? 0

// The first of `items` whose value is nearest `target`
function nearest<T>(items: T[], value: (item: T) => number, target: number) {
  let best: T = items[0]!
  for (const item of items) {
    if (Math.abs(value(item) - target) < Math.abs(value(best) - target)) {
      best = item
    }
  }
  return best
}

const sortForms = (forms: Form[]) =>
  forms.toSorted(
    (a, b) =>
      b.members.length - a.members.length ||
      Math.abs(a.net) - Math.abs(b.net) ||
      (a.key < b.key ? -1 : 1),
  )

/**
 * A length to three significant figures with its unit attached: "94bp",
 * "6.46kb", "1.2Mb"
 */
export function sizeTag(n: number) {
  const r = Number(n.toPrecision(3))
  return r >= 1_000_000
    ? `${Number((r / 1_000_000).toPrecision(3))}Mb`
    : r >= 1000
      ? `${Number((r / 1000).toPrecision(3))}kb`
      : `${r}bp`
}

// A mark's two sides, R's first, or the one that has bp where the other has
// none
const sides = (m: Mark) =>
  m.refLength === 0
    ? sizeTag(m.altLength)
    : m.altLength === 0
      ? sizeTag(m.refLength)
      : `${sizeTag(m.refLength)}->${sizeTag(m.altLength)}`

/**
 * A mark as a short token: "del 18.4kb", "ins 22kb", "repl 32.7kb->58.7kb",
 * "dup 94.1kb", "inv 12kb". A deletion gives the bp of R it leaves out, an
 * insertion and a duplication at a point the bp they run, and a replacement,
 * or a duplication that also leaves R out, both, R's first, at any ratio:
 * "repl 2.65kb->1bp", "dup 113kb->207kb". An inversion gives its span
 */
export function markTag(m: Mark | SiteMark) {
  switch (m.kind) {
    case 'insertion':
      return `ins ${sides(m)}`
    case 'deletion':
      return `del ${sides(m)}`
    case 'duplication':
      return `dup ${sides(m)}`
    case 'inversion':
      return `inv ${sizeTag(m.refEnd - m.refStart)}`
    case 'replacement':
      return `repl ${sides(m)}`
  }
}

// markTag under its earlier name
export const changeName = markTag

// The size a row draws a change at: a mark's larger side, an inversion's span
const drawnSize = (m: Mark) =>
  m.kind === 'inversion'
    ? m.refEnd - m.refStart
    : Math.max(m.refLength, m.altLength)

// That size as a label prints it, to three significant figures
const printedSize = (m: Mark) => Number(drawnSize(m).toPrecision(3))

const drawnOverSpan = (m: Mark) =>
  m.copied ? m.copied[1] > m.copied[0] : m.refEnd > m.refStart

// Marks as a label names them: largest as printed first, then a change drawn
// over a span of R before one at a point, then larger first
const byDrawnSize = (a: Mark, b: Mark) =>
  printedSize(b) - printedSize(a) ||
  Number(drawnOverSpan(b)) - Number(drawnOverSpan(a)) ||
  drawnSize(b) - drawnSize(a)

const counted = (token: string, n: number) =>
  n === 0 ? [] : [n === 1 ? token : `${token} x${n}`]

/**
 * How a form differs from R: each mark's markTag, largest first, then
 * "rarer" and "no call" with their site counts, comma-separated:
 * "ins 6.4kb, del 1.7kb", "del 2kb, no call". "ref" where it makes no change,
 * and "other" for the `other` form.
 */
export function describeForm(form: {
  marks: Mark[]
  states: string[]
  key?: string
}) {
  const tokens = [
    ...form.marks.toSorted(byDrawnSize).map(markTag),
    ...counted('rarer', form.states.filter(s => s === RARER_STATE).length),
    ...counted('no call', form.states.filter(s => s === NO_CALL_STATE).length),
  ]
  return form.key === OTHER_STATE
    ? 'other'
    : tokens.length > 0
      ? tokens.join(', ')
      : 'ref'
}

/**
 * The state key `form` has at `site`, an index into `result.sites`: its key
 * there at an informative site, the state every form carries at a shared one,
 * `*` for the `other` form
 */
export function formStateAt(
  result: Pick<StructuralForms, 'sites' | 'informative'>,
  form: Pick<Form, 'states' | 'marks'> & { key?: string },
  site: number,
) {
  const k = result.informative.indexOf(site)
  return k >= 0
    ? form.states[k]
    : result.sites[site]?.shared !== true
      ? undefined
      : form.key === OTHER_STATE
        ? OTHER_STATE
        : (form.marks.find(m => m.site === site)?.state ?? REFERENCE_STATE)
}

// A form's tokens outside the shared sites, as a label names its marks, then
// "rarer" and "no call" once per site, and how many lead at the largest size
// as printed
function ownTokens(
  form: { marks: (Mark | SiteMark)[]; states: string[] },
  result?: Pick<StructuralForms, 'sites'>,
) {
  const own = form.marks
    .filter(m => !('site' in m && result?.sites[m.site]?.shared === true))
    .toSorted(byDrawnSize)
  const once = (token: string, state: string) =>
    form.states.includes(state) ? [token] : []
  const tokens = own
    .map(markTag)
    .concat(once('rarer', RARER_STATE), once('no call', NO_CALL_STATE))
  const [largest] = own
  return {
    tokens,
    largest: largest
      ? own.filter(m => printedSize(m) === printedSize(largest)).length
      : Math.min(tokens.length, 1),
    shared: own.length < form.marks.length,
  }
}

// How many of a form's tokens are changes, not "rarer" or "no call"
const changesIn = (tokens: string[]) =>
  tokens.filter(t => t !== 'rarer' && t !== 'no call').length

/**
 * A form for a row label of about 20 characters: its largest change as
 * markTag gives it, then " +N" counting the rest describeForm names, as in
 * "del 18.4kb" or "ins 78kb +1"; "ref" where it makes no change. "+N"
 * counts changes only: "no call" and "rarer" are named where they are all
 * the form has or tell it from another, once however many sites they are at.
 * Every change
 * as large as the largest, as printed, is named, one drawn over R before one
 * at a point: "del 32.7kb, ins 32.7kb". A replacement's size is its larger
 * side. Given the
 * form's result, the tag leaves out the marks every form shares, so a form
 * with no other change is "shared": naming the change there would read as if
 * the other rows lacked it. Where other forms of the result would read the
 * same, it names the changes that tell it from them, each the largest of those
 * that the most of them lack: at C4, "del 32.7kb, del 6.37kb" and "del 32.7kb,
 * repl 6.32kb->32.7kb" where both had read "del 32.7kb +1".
 */
export function formTag(
  form: { marks: (Mark | SiteMark)[]; states: string[]; key?: string },
  result?: Pick<StructuralForms, 'sites'> &
    Partial<Pick<StructuralForms, 'forms'>>,
) {
  const { tokens, largest, shared } = ownTokens(form, result)
  const named = tokens.slice(0, largest)
  const readAlike = (other: { tokens: string[]; largest: number }) =>
    changesIn(other.tokens) === changesIn(tokens) &&
    other.tokens.slice(0, other.largest).join('\n') === named.join('\n')
  let alike = (result?.forms ?? [])
    .filter(f => f !== form && f.key !== OTHER_STATE)
    .map(f => ownTokens(f, result))
    .filter(readAlike)
    .map(other => other.tokens)
  const lacking = (t: string) => alike.filter(other => !other.includes(t))
  const telling = (candidates: string[]) =>
    candidates.reduce<string | undefined>(
      (best, t) =>
        lacking(t).length > (best === undefined ? 0 : lacking(best).length)
          ? t
          : best,
      undefined,
    )
  const shown = named.length > 0 ? named : [shared ? 'shared' : 'ref']
  let unshown = tokens.slice(largest)
  let told = telling(unshown)
  while (told !== undefined) {
    const t = told
    const at = unshown.indexOf(t)
    shown.push(t)
    unshown = unshown.filter((_, i) => i !== at)
    alike = alike.filter(other => other.includes(t))
    told = telling(unshown)
  }
  const more = changesIn(unshown)
  return form.key === OTHER_STATE
    ? 'other'
    : more > 0
      ? `${shown.join(', ')} +${more}`
      : shown.join(', ')
}
