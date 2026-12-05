import { panSNHaplotypeOrSample, panSNMatchesPrefix } from './util.ts'

import type { AbridgedCut, AbridgedWalk, Unabridged } from './abridgedWalks.ts'
import type { RegionTooLargeError } from './util.ts'
import type { WalkUnit } from './walkContainer.ts'

// An abridged piece a cut builds: its walk, the steps its row states, its
// detail unit and its window tile, none for a piece of a tile fetched to
// attach
export interface InFullPiece {
  name: string
  steps: number
  detail?: WalkUnit
  tile?: WalkUnit
}

export interface InFullBudgets {
  stepBudget: number
  byteBudget: number
  readPerKept: number
}

// What a cut with no walk in full is likely to keep of each window tile, and
// the steps its rows hold for the read budget
export interface InFullBase {
  tiles: { unit: WalkUnit; kept: number }[]
  read: number
}

interface Span {
  start: number
  end: number
}

export interface InFullOptions {
  asked: Unabridged
  budgets: InFullBudgets
  // the budgets a fill keeps to where the caller's are infinite
  fallback: { stepBudget: number; byteBudget: number }
  drawn: Span
  baseOf: () => InFullBase
  // the most steps the walks read in full may be likely to keep together,
  // after a try that read more proved too large
  cap?: number
  // the walks whose detail an earlier try could not read, each with its error
  unread?: ReadonlyMap<string, unknown>
  // the walks an earlier try read in full alone and proved too large
  tooLarge?: ReadonlySet<string>
}

interface Limits {
  steps: number
  bytes: number
}

// How far a try that read walks in full went past a limit: `over` its count
// over the limit, where it finished, or `decoded` the share of the steps it
// chose that it had decoded when it stopped
export interface Overflow {
  over?: number
  decoded?: number
  tries: number
}

const CAP_MARGIN = 0.98
const DECODED_MARGIN = 0.75
const SCALED_TRIES = 2

interface Walk {
  name: string
  order: number
  rank: number
  pieces: InFullPiece[]
  left: boolean
  read: boolean
  refused: boolean
}

const shareOf = (unit: Span, drawn: Span) =>
  unit.end > unit.start
    ? Math.max(
        0,
        Math.min(unit.end, drawn.end) - Math.max(unit.start, drawn.start),
      ) /
      (unit.end - unit.start)
    : unit.start >= drawn.start && unit.start <= drawn.end
      ? 1
      : 0

const drawnOver = (window: Span, context: number) => ({
  start: Math.max(0, window.start - context),
  end: window.end + context,
})

const haplotypesOf = (walks: Iterable<string>) => [
  ...new Set(Array.from(walks, panSNHaplotypeOrSample)),
]

const stepsOf = (pieces: InFullPiece[]) =>
  pieces.reduce((sum, piece) => sum + piece.steps, 0)

const finiteOr = (budget: number, fallback: number) =>
  Number.isFinite(budget) ? budget : fallback

/**
 * Which abridged walks one cut reads in full, chosen from each built piece's
 * walk, stated steps and detail unit before any detail unit is read. The
 * walks asked for by name, or every walk under `true`, come first, a list's
 * in its order, and are held to the caller's budgets; under "auto" or a list
 * the rest follow, fewest stated steps first and ties in file order, held to
 * the caller's budgets where finite and `fallback` where not. A walk counts
 * what its pieces state, a window tile's by the share of the tile the cut
 * draws, which can understate what the cut keeps: a cut that proves too large
 * once it has read them tries again under `cap`.
 */
export class InFullChoice {
  private readonly asked: Unabridged
  private readonly drawn: Span
  private readonly certain: Limits
  private readonly fill: Limits
  private readonly readPerKept: number
  private readonly cap: number
  private readonly unread: ReadonlyMap<string, unknown>
  private readonly tooLarge: ReadonlySet<string>
  private readonly baseOf: () => InFullBase
  private readonly alone: InFullChoice | undefined
  private base: InFullBase | undefined
  private readonly walks = new Map<string, Walk>()
  private readonly units = new Set<WalkUnit>()
  private readonly used = { likely: 0, read: 0, bytes: 0 }
  private taken = 0

  constructor(options: InFullOptions) {
    const { asked, budgets, fallback } = options
    let base: InFullBase | undefined
    const baseOf = () => (base ??= options.baseOf())
    this.asked = asked
    this.drawn = options.drawn
    this.readPerKept = budgets.readPerKept
    this.cap = options.cap ?? Infinity
    this.unread = options.unread ?? new Map<string, unknown>()
    this.tooLarge = options.tooLarge ?? new Set<string>()
    this.baseOf = baseOf
    this.certain = {
      steps: budgets.stepBudget,
      bytes: budgets.byteBudget,
    }
    this.fill = {
      steps: finiteOr(budgets.stepBudget, fallback.stepBudget),
      bytes: finiteOr(budgets.byteBudget, fallback.byteBudget),
    }
    this.alone =
      typeof asked === 'object'
        ? new InFullChoice({ ...options, asked: 'auto', baseOf })
        : undefined
  }

  private get fills() {
    return this.asked === 'auto' || typeof this.asked === 'object'
  }

  private rankOf(name: string) {
    return typeof this.asked === 'object'
      ? this.asked.findIndex(prefix => panSNMatchesPrefix(name, prefix))
      : this.asked === true
        ? 0
        : -1
  }

  private held() {
    if (this.base === undefined) {
      this.base = this.baseOf()
      this.used.likely += this.base.tiles.reduce(
        (sum, { unit, kept }) => sum + kept * shareOf(unit, this.drawn),
        0,
      )
      this.used.read += this.base.read
    }
    return this.base
  }

  private walk(name: string) {
    const walk = this.walks.get(name) ?? {
      name,
      order: this.walks.size,
      rank: this.rankOf(name),
      pieces: [],
      left: false,
      read: false,
      refused: false,
    }
    this.walks.set(name, walk)
    return walk
  }

  private need(pieces: InFullPiece[], drawn: Span) {
    const base = this.held()
    const units = new Set<WalkUnit>()
    let likely = base.tiles.reduce(
      (sum, { unit, kept }) => sum + kept * shareOf(unit, drawn),
      0,
    )
    let read = base.read
    for (const piece of pieces) {
      const share = piece.tile ? shareOf(piece.tile, drawn) : 1
      if (share > 0) {
        likely += piece.steps * share
        read += piece.steps
        if (piece.detail) {
          units.add(piece.detail)
        }
      }
    }
    let bytes = 0
    for (const unit of units) {
      bytes += unit.length
    }
    return { likely, read, bytes }
  }

  private within(need: { likely: number; read: number; bytes: number }) {
    return (
      need.likely <= this.certain.steps &&
      need.read <= this.certain.steps * this.readPerKept &&
      need.bytes <= this.certain.bytes
    )
  }

  private get bounded() {
    return (
      Number.isFinite(this.certain.steps) || Number.isFinite(this.certain.bytes)
    )
  }

  /**
   * The walks among `pieces`, those a cut builds at one stage, that it reads
   * in full there. A walk left out at an earlier stage stays out.
   */
  choose(pieces: InFullPiece[]) {
    this.alone?.choose(pieces)
    const stage = new Map<Walk, InFullPiece[]>()
    for (const piece of pieces) {
      const walk = this.walk(piece.name)
      const held = stage.get(walk) ?? []
      stage.set(walk, held)
      held.push(piece)
    }
    const candidates = [...stage]
      .map(([walk, held]) => ({ walk, held, steps: stepsOf(held) }))
      .sort(
        (a, b) =>
          Number(a.walk.rank < 0) - Number(b.walk.rank < 0) ||
          a.walk.rank - b.walk.rank ||
          a.steps - b.steps ||
          a.walk.order - b.walk.order,
      )
    const reading = new Set<string>()
    for (const { walk, held, steps } of candidates) {
      const certain = walk.rank >= 0
      const eligible =
        (certain || this.fills) &&
        !walk.left &&
        !this.unread.has(walk.name) &&
        !this.tooLarge.has(walk.name) &&
        held.every(piece => piece.detail !== undefined)
      const limits = certain ? this.certain : this.fill
      const bounded =
        Number.isFinite(limits.steps) || Number.isFinite(limits.bytes)
      if (eligible && bounded) {
        this.held()
      }
      const units = [
        ...new Set(held.flatMap(piece => piece.detail ?? [])),
      ].filter(unit => !this.units.has(unit))
      const more = {
        likely: held.reduce(
          (sum, piece) =>
            sum +
            piece.steps * (piece.tile ? shareOf(piece.tile, this.drawn) : 1),
          0,
        ),
        bytes: units.reduce((sum, unit) => sum + unit.length, 0),
      }
      const named = typeof this.asked === 'object' && certain
      const fitsCap =
        this.taken + more.likely <= this.cap || (named && !this.readAny)
      const fitsLimits =
        this.used.likely + more.likely <= limits.steps &&
        this.used.read + steps <= limits.steps * this.readPerKept &&
        this.used.bytes + more.bytes <= limits.bytes
      const taken = eligible && fitsCap && fitsLimits
      walk.refused ||= certain && eligible && this.taken === 0 && !taken
      for (const piece of held) {
        walk.pieces.push(piece)
      }
      walk.left ||= !taken
      if (taken) {
        walk.read = true
        this.taken += more.likely
        this.used.likely += more.likely
        this.used.read += steps
        this.used.bytes += more.bytes
        for (const unit of units) {
          this.units.add(unit)
        }
        reading.add(walk.name)
      }
    }
    return reading
  }

  /**
   * The `cap` for the next try of a cut that proved too large once it had
   * read the walks chosen, below what they took: scaled by how far over the
   * cut was, or by how much of them it had decoded, for its first tries, and
   * half of it after; -1 where it took nothing, which reads none.
   */
  fewer({ over, decoded, tries }: Overflow) {
    const base = this.held().tiles.reduce(
      (sum, { unit, kept }) => sum + kept * shareOf(unit, this.drawn),
      0,
    )
    const half = this.taken / 2
    const scaled =
      over !== undefined && over > 1
        ? ((base + this.taken) * CAP_MARGIN) / over - base
        : decoded === undefined
          ? half
          : this.taken * decoded * DECODED_MARGIN
    const cap = tries < SCALED_TRIES ? scaled : Math.min(scaled, half)
    return this.taken > 0 && cap > 0 ? cap : -1
  }

  private get readAny() {
    return [...this.walks.values()].some(walk => walk.read)
  }

  // the walk this choice read in full, where it read exactly one
  get sole() {
    const read = [...this.walks.values()].filter(walk => walk.read)
    return read.length === 1 ? read[0]?.name : undefined
  }

  private readWhole(name: string) {
    const walk = this.walks.get(name)
    return walk !== undefined && walk.read && !walk.left
  }

  private loadable(haplotype: string) {
    const walks = [...this.walks.values()].filter(
      walk => panSNHaplotypeOrSample(walk.name) === haplotype,
    )
    const pieces = walks.flatMap(walk => walk.pieces)
    return (
      walks.every(
        walk =>
          !walk.refused &&
          !this.unread.has(walk.name) &&
          !this.tooLarge.has(walk.name),
      ) &&
      pieces.length > 0 &&
      pieces.every(piece => piece.detail !== undefined) &&
      (!this.bounded || this.within(this.need(pieces, this.drawn)))
    )
  }

  private advice(
    window: Span,
    context: number,
    overflow: RegionTooLargeError | undefined,
  ) {
    const asked = [...this.walks.values()]
      .filter(walk => walk.rank >= 0)
      .flatMap(walk => walk.pieces)
    const fitsAt = (bp: number) =>
      this.within(
        this.need(
          asked,
          drawnOver({ start: window.start, end: window.start + bp }, context),
        ),
      )
    const windowBp = window.end - window.start
    const search = () => {
      let fits = 1
      let over = windowBp
      while (over - fits > 1) {
        const mid = Math.floor((fits + over) / 2)
        if (fitsAt(mid)) {
          fits = mid
        } else {
          over = mid
        }
      }
      return fits
    }
    return overflow
      ? { fitsBp: overflow.fitsBp, zoomHelps: overflow.zoomHelps }
      : !this.bounded || fitsAt(windowBp)
        ? { fitsBp: windowBp, zoomHelps: false }
        : fitsAt(1)
          ? { fitsBp: search(), zoomHelps: true }
          : { fitsBp: 1, zoomHelps: false }
  }

  /**
   * What a cut left hollow: `hollow` its walks with a stretch not read and
   * the bp of it, `names` every walk in the cut but the reference's, and
   * `overflow` the refusal that had the cut drop a walk it was asked for.
   */
  result(
    hollow: AbridgedWalk[],
    names: Iterable<string>,
    window: Span,
    context: number,
    overflow?: RegionTooLargeError,
  ): AbridgedCut {
    const hollowHaplotypes = haplotypesOf(hollow.map(walk => walk.name))
    const loadable = new Map(
      hollowHaplotypes.map(haplotype => [haplotype, this.loadable(haplotype)]),
    )
    const asked = this.asked
    const missed =
      asked === true
        ? hollowHaplotypes
        : typeof asked === 'object'
          ? [...new Set(asked)].filter(prefix =>
              hollow.some(walk => panSNMatchesPrefix(walk.name, prefix)),
            )
          : []
    return {
      hollow: hollow.map(walk => {
        const haplotype = panSNHaplotypeOrSample(walk.name)
        return {
          ...walk,
          haplotype,
          loadable: loadable.get(haplotype) === true,
        }
      }),
      hollowHaplotypes: hollowHaplotypes.length,
      haplotypes: haplotypesOf(names).length,
      displaced: haplotypesOf(
        hollow
          .filter(
            walk =>
              this.alone?.readWhole(walk.name) === true &&
              this.rankOf(walk.name) < 0,
          )
          .map(walk => walk.name),
      ),
      unread: Array.from(this.unread, ([name, error]) => ({ name, error })),
      ...(missed.length > 0
        ? {
            missed: {
              names: missed,
              all: asked === true,
              ...this.advice(window, context, overflow),
            },
          }
        : {}),
    }
  }
}
