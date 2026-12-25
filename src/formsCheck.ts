import {
  NO_CALL_STATE,
  OTHER_STATE,
  RARER_STATE,
  REFERENCE_STATE,
  STRUCTURAL_BP,
  SUMMED_SITE_BP,
  agrees,
  agreesClosely,
  changeKind,
} from './structuralForms.ts'
import { calledOver } from './walkDepartures.ts'

import type {
  Form,
  MarkKind,
  Site,
  StructuralForms,
} from './structuralForms.ts'
import type { Departure, HaplotypeDepartures } from './walkDepartures.ts'

/**
 * How a form's statement at a site can contradict a member's own walks:
 * - `call`: the form states a call where the member's walks do not span the
 *   site's part inside the window
 * - `hidden`: the form states no call where they do
 * - `rarer`: the form states a rarer change where the member makes none
 * - `unstood`: the form states a rarer change where minCarriers or more of
 *   the haplotypes stated rarer there, the member among them, carry or fit
 *   closely one rarer state, one of them making the changes it states, so it
 *   stands
 * - `loose`: the form states a rarer state that stands, and the member's
 *   changes there agree with it, but not closely
 * - `count`: at a site wider than SUMMED_SITE_BP, the member makes more or
 *   fewer changes there than the form states
 * - `place`: at such a site, as many, but they and the form's marks pair
 *   one-to-one on no pairing of changes at one place: one
 *   lies elsewhere in the site
 * - `net`: at a summed site, the member's net change there and the form's
 *   disagree; at a wider one, such pairings exist, but none pairs only
 *   changes agreeing in net change
 * - `size`: the same for the largest change at a summed site, and for each
 *   pair's size at a wider one
 * - `kind`: the member's changes there and the form's agree in size, but not
 *   in what they are named: a deletion against a replacement
 * - `unsited`: a change of the member's lies in no site
 * - `copied`: the form states a call at a site that a stretch of R the member
 *   walks twice, in a tandem copy (its departure's `copied` span), overlaps
 *   without lying inside it
 */
export type ContradictionKind =
  | 'call'
  | 'net'
  | 'size'
  | 'kind'
  | 'rarer'
  | 'unstood'
  | 'loose'
  | 'count'
  | 'place'
  | 'unsited'
  | 'hidden'
  | 'copied'

export interface Contradiction {
  kind: ContradictionKind
  haplotype: string
  site: number
  stated: number
  own: number
}

// A run of a haplotype's departures that change R's length, walk it against
// it, walk it again or run over contig the read did not load, joined where
// nearer than joinBp on R, with the bp of R they leave out and of their own
// they run, `loaded` where every one of them was
interface Piece {
  refStart: number
  refEnd: number
  delta: number
  refBp: number
  ownBp: number
  invertedBp: number
  repeatedBp: number
  loaded: boolean
  gap?: true
}

// A change a haplotype makes, as the tolerance compares it: its net change
// and its size, the span of an inversion, and what it is named. `plain` changes insert, delete or replace
interface Change {
  refStart: number
  refEnd: number
  delta: number
  size: number
  kind: MarkKind
  plain: boolean
}

// A stretch touches [start, end) where it covers some of it, a point where
// it lies within its edges, both included
const touches = (
  m: { refStart: number; refEnd: number },
  start: number,
  end: number,
) =>
  m.refStart === m.refEnd
    ? m.refStart >= start && m.refStart <= end
    : m.refEnd > start && m.refStart < end

// Whether two changes are at one place on R, a point taking 1 bp: each covers
// at least half of the other, or they overlap and their starts and their ends
// each lie under `joinBp` apart
const samePlace = (a: Change, b: Change, joinBp: number) => {
  const aEnd = Math.max(a.refEnd, a.refStart + 1)
  const bEnd = Math.max(b.refEnd, b.refStart + 1)
  const overlap = Math.min(aEnd, bEnd) - Math.max(a.refStart, b.refStart)
  return (
    (2 * overlap >= aEnd - a.refStart && 2 * overlap >= bEnd - b.refStart) ||
    (overlap > 0 &&
      Math.abs(a.refStart - b.refStart) < joinBp &&
      Math.abs(aEnd - bEnd) < joinBp)
  )
}

const sum = (ns: number[]) => ns.reduce((s, n) => s + n, 0)

const kindsOf = (changes: Change[]) =>
  changes
    .map(c => c.kind)
    .sort()
    .join(' ')

const largest = (changes: Change[]) =>
  changes.reduce((most, c) => Math.max(most, c.size), 0)

function joinedRun(departures: Departure[], joinBp: number) {
  const out: Piece[] = []
  for (const d of departures) {
    const ref = d.refEnd - d.refStart
    const delta = d.altLength - ref
    const last = out.at(-1)
    if (last && !last.gap && !d.gap && d.refStart - last.refEnd < joinBp) {
      last.refEnd = Math.max(last.refEnd, d.refEnd)
      last.delta += delta
      last.refBp += ref
      last.ownBp += d.altLength
      last.invertedBp += d.invertedBp
      last.repeatedBp += d.repeatedBp
      last.loaded &&= d.loaded !== false
    } else {
      out.push({
        refStart: d.refStart,
        refEnd: d.refEnd,
        delta,
        refBp: ref,
        ownBp: d.altLength,
        invertedBp: d.invertedBp,
        repeatedBp: d.repeatedBp,
        loaded: d.loaded !== false,
        ...(d.gap ? { gap: true } : {}),
      })
    }
  }
  return out
}

const isSmall = (d: Departure) =>
  d.refEnd - d.refStart < STRUCTURAL_BP && d.altLength < STRUCTURAL_BP

// Departures under STRUCTURAL_BP on both sides join only one another, and the
// rest only one another, neither across a departure with `gap`
function joined(departures: Departure[], joinBp: number) {
  const structural = departures
    .filter(
      d =>
        d.altLength !== d.refEnd - d.refStart ||
        d.invertedBp > 0 ||
        d.repeatedBp > 0 ||
        d.loaded === false,
    )
    .toSorted((a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd)
  return joinedRun(
    structural.filter(d => d.gap ?? isSmall(d)),
    joinBp,
  )
    .filter(d => !d.gap)
    .concat(
      joinedRun(
        structural.filter(d => d.gap ?? !isSmall(d)),
        joinBp,
      ),
    )
    .sort((a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd)
}

/**
 * A haplotype's changes of at least `floorBp` over the window, from its
 * departures: pieces joined where nearer than joinBp; one changing R's
 * length by floorBp or more changes it, and one that does not but walks
 * floorBp of R against it inverts that span. `plain` lists the pieces a
 * summed site adds up: those making no change other than an insertion,
 * deletion or replacement. `unread` lists the pieces that change nothing and
 * leave the R they touch uncalled: those over contig the read did not load,
 * and those running past a window edge with a side at the floor, or with the
 * walks `covered` read less than joinBp past their far end. The rest are
 * known whole and count as any other piece.
 */
function haplotypeChanges(
  departures: Departure[],
  covered: [number, number][],
  floorBp: number,
  joinBp: number,
  window: { start: number; end: number },
) {
  const touching = joined(departures, joinBp).filter(p =>
    touches(p, window.start, window.end),
  )
  const crossing = touching.filter(
    p => p.refStart < window.start || p.refEnd > window.end,
  )
  const readPast = (from: number, to: number) =>
    covered.some(([a, b]) => a <= from && b >= to)
  const unread = touching.filter(
    p =>
      !p.loaded ||
      (crossing.includes(p) &&
        (Math.max(p.refBp, p.ownBp) >= floorBp ||
          (p.refStart < window.start &&
            !readPast(p.refStart - joinBp, p.refStart)) ||
          (p.refEnd > window.end && !readPast(p.refEnd, p.refEnd + joinBp)))),
  )
  const pieces = touching.filter(p => !unread.includes(p))
  const changes: Change[] = []
  const plain: Piece[] = []
  for (const p of pieces) {
    const kind: MarkKind | undefined =
      Math.abs(p.delta) < floorBp
        ? p.invertedBp >= floorBp
          ? 'inversion'
          : undefined
        : p.repeatedBp >= STRUCTURAL_BP && p.delta > 0
          ? 'duplication'
          : changeKind(p.refBp, p.ownBp)
    const isPlain =
      kind === 'insertion' || kind === 'deletion' || kind === 'replacement'
    if (kind !== undefined) {
      changes.push({
        refStart: p.refStart,
        refEnd: p.refEnd,
        delta: p.delta,
        size: kind === 'inversion' ? p.refEnd - p.refStart : Math.abs(p.delta),
        kind,
        plain: isPlain,
      })
    }
    if (kind === undefined || isPlain) {
      plain.push(p)
    }
  }
  return { changes, plain, unread }
}

// A state's marks as changes, sized as a member's are
const statedChanges = (site: Site, key: string): Change[] =>
  (site.states.find(s => s.key === key)?.marks ?? []).map(m => ({
    refStart: m.refStart,
    refEnd: m.refEnd,
    delta: m.delta,
    size: m.kind === 'inversion' ? m.refEnd - m.refStart : Math.abs(m.delta),
    kind: m.kind,
    plain:
      m.kind === 'insertion' ||
      m.kind === 'deletion' ||
      m.kind === 'replacement',
  }))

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

// The state key a form states at a site: its key at an informative site, and
// at a shared one the state of its marks there, R's where it has none; none
// for `other`
function statedKey(result: StructuralForms, form: Form, site: number) {
  const k = result.informative.indexOf(site)
  return form.key === OTHER_STATE
    ? undefined
    : k >= 0
      ? form.states[k]
      : result.sites[site]!.shared
        ? (form.marks.find(m => m.site === site)?.state ?? REFERENCE_STATE)
        : undefined
}

/**
 * Every place a structuralForms result states something of a member that the
 * member's own departures contradict, from the departures and the result's
 * statements alone: at each site, of each form but
 * `other`, the member's coverage against the form's call, and its changes
 * touching the site against the state's marks there. At a site at most
 * SUMMED_SITE_BP wide its plain pieces there add up to one change where they
 * reach the floor, and its net and largest change and the kinds of its
 * changes agree with the state's; at a wider site its changes pair one-to-one
 * with the state's marks, each pair at one place and agreeing
 * in net change, size and kind.
 * Agreement is structuralForms' `agrees`, and for a rarer state standing its
 * `agreesClosely`, the definitions the two share.
 */
export function formContradictions(
  input: HaplotypeDepartures[],
  result: StructuralForms,
  {
    window,
    joinBp = STRUCTURAL_BP,
  }: { window: { start: number; end: number }; joinBp?: number },
) {
  const { floorBp, sites } = result
  const byName = new Map(input.map(h => [h.haplotype, h]))
  const out: Contradiction[] = []
  const covers = (h: HaplotypeDepartures, unread: Piece[], site: Site) => {
    const start = Math.max(site.refStart, window.start)
    const end = Math.min(site.refEnd, window.end)
    return (
      calledOver(h, start, end, window) &&
      !unread.some(p => touches(p, start, end))
    )
  }
  const netAgrees = (a: Change, b: Change) =>
    samePlace(a, b, joinBp) &&
    agrees(a.delta, b.delta, floorBp, Math.max(a.size, b.size))
  const sizeAgrees = (a: Change, b: Change) =>
    netAgrees(a, b) && agrees(a.size, b.size, floorBp)
  const kindAgrees = (a: Change, b: Change) =>
    sizeAgrees(a, b) && a.kind === b.kind
  const fitsClosely = (stated: Change[], own: Change[], summed: boolean) =>
    summed
      ? kindsOf(stated) === kindsOf(own) &&
        agreesClosely(
          sum(stated.map(c => c.delta)),
          sum(own.map(c => c.delta)),
          Math.max(largest(stated), largest(own)),
        ) &&
        agreesClosely(largest(stated), largest(own))
      : pairOneToOne(
          stated,
          own,
          (a, b) =>
            samePlace(a, b, joinBp) &&
            a.kind === b.kind &&
            agreesClosely(a.delta, b.delta, Math.max(a.size, b.size)) &&
            agreesClosely(a.size, b.size),
        )
  const rarerAt = new Map<number, { name: string; own: Change[] }[]>()
  for (const form of result.forms) {
    for (const name of form.members) {
      const h = byName.get(name)
      const { changes, plain, unread } = haplotypeChanges(
        h?.departures ?? [],
        h?.covered ?? [],
        floorBp,
        joinBp,
        window,
      )
      const add = (
        kind: ContradictionKind,
        site: number,
        stated: number,
        own: number,
      ) => {
        out.push({ kind, haplotype: name, site, stated, own })
      }
      for (const c of changes) {
        if (!sites.some(s => touches(c, s.refStart, s.refEnd))) {
          add('unsited', -1, 0, c.delta)
        }
      }
      sites.forEach((site, i) => {
        const key = statedKey(result, form, i)
        if (key !== undefined) {
          const called = h !== undefined && covers(h, unread, site)
          const summed = site.refEnd - site.refStart <= SUMMED_SITE_BP
          const at = changes.filter(c => touches(c, site.refStart, site.refEnd))
          const plainHere = plain.filter(p =>
            touches(p, site.refStart, site.refEnd),
          )
          const plainNet = sum(plainHere.map(p => p.delta))
          const plainKind: MarkKind = changeKind(
            sum(plainHere.map(p => p.refBp)),
            sum(plainHere.map(p => p.ownBp)),
          )
          const own = summed
            ? [
                ...at.filter(c => !c.plain),
                ...(Math.abs(plainNet) >= floorBp
                  ? [
                      {
                        refStart: site.refStart,
                        refEnd: site.refEnd,
                        delta: plainNet,
                        size: Math.abs(plainNet),
                        kind: plainKind,
                        plain: true,
                      },
                    ]
                  : []),
              ]
            : at
          const ownNet = sum(own.map(c => c.delta))
          const stated = statedChanges(site, key)
          const statedNet = sum(stated.map(c => c.delta))
          if (key === NO_CALL_STATE) {
            if (called) {
              add('hidden', i, 0, ownNet)
            }
          } else if (!called) {
            add('call', i, 0, 0)
          } else if (key === RARER_STATE) {
            if (own.length === 0) {
              add('rarer', i, floorBp, ownNet)
            }
            rarerAt.set(i, [...(rarerAt.get(i) ?? []), { name, own }])
          } else if (summed) {
            if (
              !agrees(
                statedNet,
                ownNet,
                floorBp,
                Math.max(largest(stated), largest(own)),
              )
            ) {
              add('net', i, statedNet, ownNet)
            } else if (!agrees(largest(stated), largest(own), floorBp)) {
              add('size', i, largest(stated), largest(own))
            } else if (kindsOf(stated) !== kindsOf(own)) {
              add('kind', i, statedNet, ownNet)
            }
          } else if (stated.length !== own.length) {
            add('count', i, stated.length, own.length)
          } else if (
            !pairOneToOne(stated, own, (a, b) => samePlace(a, b, joinBp))
          ) {
            add('place', i, statedNet, ownNet)
          } else if (!pairOneToOne(stated, own, netAgrees)) {
            add('net', i, statedNet, ownNet)
          } else if (!pairOneToOne(stated, own, sizeAgrees)) {
            add('size', i, largest(stated), largest(own))
          } else if (!pairOneToOne(stated, own, kindAgrees)) {
            add('kind', i, statedNet, ownNet)
          }
          const start = Math.max(site.refStart, window.start)
          const end = Math.min(site.refEnd, window.end)
          if (
            key !== NO_CALL_STATE &&
            (h?.departures ?? []).some(
              ({ copied }) =>
                copied !== undefined &&
                copied[0] < end &&
                copied[1] > start &&
                !(copied[0] >= start && copied[1] <= end),
            )
          ) {
            add('copied', i, 0, 0)
          }
          const state = site.states.find(s => s.key === key)
          if (
            called &&
            key !== REFERENCE_STATE &&
            key !== RARER_STATE &&
            state !== undefined &&
            state.carriers.length < result.minCarriers &&
            !fitsClosely(stated, own, summed)
          ) {
            add('loose', i, statedNet, ownNet)
          }
        }
      })
    }
  }
  for (const [i, rarer] of rarerAt) {
    const site = sites[i]!
    const summed = site.refEnd - site.refStart <= SUMMED_SITE_BP
    const unstood = new Map<string, number>()
    for (const state of site.states) {
      if (
        state.key !== REFERENCE_STATE &&
        state.carriers.length < result.minCarriers
      ) {
        const stated = statedChanges(site, state.key)
        const fit = rarer.filter(({ own }) => fitsClosely(stated, own, summed))
        const statedBy = fit.some(
          ({ name, own }) =>
            state.carriers.includes(name) &&
            kindsOf(own) === kindsOf(stated) &&
            sum(own.map(c => c.delta)) === sum(stated.map(c => c.delta)),
        )
        if (statedBy && fit.length >= result.minCarriers) {
          for (const { name } of fit) {
            unstood.set(name, Math.max(unstood.get(name) ?? 0, fit.length))
          }
        }
      }
    }
    for (const [name, count] of unstood) {
      out.push({
        kind: 'unstood',
        haplotype: name,
        site: i,
        stated: count,
        own: 0,
      })
    }
  }
  return out
}
