import { panSNHaplotypeOrSample, panSNMatchesPrefix } from './util.ts'

import type {
  AbridgedCut,
  AbridgedWalk,
  HollowReason,
  Unabridged,
} from './abridgedWalks.ts'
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

// How far a try that read walks in full went past a limit: where it
// finished, `over` its count over the limit and `kept` the steps it kept, of
// which `inFull` were of the walks it read in full where the step `limit`
// was the one most over; or `decoded` the share of the steps it chose that
// it had decoded when it stopped
export interface Overflow {
  over?: number
  kept?: number
  inFull?: number
  limit?: number
  decoded?: number
}

interface Use {
  likely: number
  read: number
  bytes: number
}

const CAP_MARGIN = 0.98
const DECODED_MARGIN = 0.75
const SCALED_TRIES = 2
const MAX_TRIES = 12

// The narrowest region worth advising: below it the advice is to show fewer
// haplotypes
export const MIN_REGION_BP = 1000

const UNLIMITED = { steps: Infinity, bytes: Infinity }

/**
 * What one cut carries from a try to the next: the walks whose detail could
 * not be read, each with its error; the walks asked for that proved too
 * large, and those of the fill too large beside them; `fill`, the most likely steps the walks not asked for may take, and
 * `named` those asked for after the first; `kept`, the most steps a try kept
 * for each it was likely to keep; and `lowered`, what the try that last
 * lowered `fill` kept. After MAX_TRIES tries the cut reads no walk in full.
 */
export class InFullTries {
  readonly unread = new Map<string, unknown>()
  readonly tooLarge = new Set<string>()
  readonly crowded = new Set<string>()
  fill = Infinity
  named = Infinity
  kept = 1
  lowered: number | undefined
  scaled = 0
  count = 0

  get none() {
    return this.count >= MAX_TRIES
  }
}

// A walk asked for that a later stage refused for room the fill took at an
// earlier one; the cut tries again with `fill` lowered by the shortfall
export class FillTookRoom extends Error {
  constructor() {
    super('The fill took the room of a walk asked for')
  }
}

export interface InFullOptions {
  asked: Unabridged | null | undefined
  // read exactly these walks in full, whatever the budgets, as a cut stated
  exactly?: readonly string[]
  budgets: InFullBudgets
  // the budgets a fill keeps to where the caller's are infinite
  fallback: { stepBudget: number; byteBudget: number }
  drawn: Span
  baseOf: () => InFullBase
  tries?: InFullTries
}

interface Walk {
  name: string
  order: number
  rank: number
  pieces: InFullPiece[]
  left: boolean
  read: boolean
  likely: number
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

// `unabridged` as a cut reads it: null, undefined and an empty list are "auto"
export const askedOf = (asked: Unabridged | null | undefined) =>
  asked === null ||
  asked === undefined ||
  (typeof asked === 'object' && asked.length === 0)
    ? 'auto'
    : asked

/**
 * Which abridged walks one cut reads in full, chosen from each built piece's
 * walk, stated steps and detail unit before any detail unit is read. The
 * walks asked for by name, or every walk under `true`, come first at every
 * stage, a list's in its order, and are held to the caller's budgets; under
 * "auto" or a list the rest fill, fewest stated steps first and ties in file
 * order, held to the caller's budgets where finite and `fallback` where not,
 * and to `tries.fill`. A walk counts what its pieces state, a window tile's by
 * the share of the tile the cut draws, which can understate what the cut
 * keeps: a cut that proves too large once it has read them tells the choice,
 * which sets what the next try reads.
 */
export class InFullChoice {
  private readonly asked: Unabridged
  private readonly exactly: ReadonlySet<string> | undefined
  private readonly drawn: Span
  private readonly certain: { steps: number; bytes: number }
  private readonly fill: { steps: number; bytes: number }
  private readonly readPerKept: number
  private readonly tries: InFullTries
  private readonly baseOf: () => InFullBase
  private base: InFullBase | undefined
  private readonly walks = new Map<string, Walk>()
  private readonly units = new Set<WalkUnit>()
  private readonly used: Use = { likely: 0, read: 0, bytes: 0 }
  private readonly filled: Use = { likely: 0, read: 0, bytes: 0 }
  private readonly named: Walk[] = []
  private stages = 0

  constructor(options: InFullOptions) {
    const { budgets, fallback, exactly } = options
    this.asked = exactly ? [...exactly] : askedOf(options.asked)
    this.exactly = exactly ? new Set(exactly) : undefined
    this.drawn = options.drawn
    this.readPerKept = budgets.readPerKept
    this.tries = options.tries ?? new InFullTries()
    this.baseOf = options.baseOf
    this.certain = {
      steps: budgets.stepBudget,
      bytes: budgets.byteBudget,
    }
    this.fill = {
      steps: finiteOr(budgets.stepBudget, fallback.stepBudget),
      bytes: finiteOr(budgets.byteBudget, fallback.byteBudget),
    }
  }

  private get fills() {
    return (
      this.exactly === undefined &&
      (this.asked === 'auto' || typeof this.asked === 'object')
    )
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
      this.used.likely += this.baseLikely(this.drawn)
      this.used.read += this.base.read
    }
    return this.base
  }

  private baseLikely(drawn: Span) {
    return this.held().tiles.reduce(
      (sum, { unit, kept }) => sum + kept * shareOf(unit, drawn),
      0,
    )
  }

  private walk(name: string) {
    const walk = this.walks.get(name) ?? {
      name,
      order: this.walks.size,
      rank: this.rankOf(name),
      pieces: [],
      left: false,
      read: false,
      likely: 0,
    }
    this.walks.set(name, walk)
    return walk
  }

  private need(pieces: InFullPiece[], drawn: Span) {
    const units = new Set<WalkUnit>()
    let likely = this.baseLikely(drawn)
    let read = this.held().read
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

  private within(need: Use, kept = 1) {
    return (
      need.likely * kept <= this.certain.steps &&
      need.read <= this.certain.steps * this.readPerKept &&
      need.bytes <= this.certain.bytes
    )
  }

  private get bounded() {
    return (
      Number.isFinite(this.certain.steps) || Number.isFinite(this.certain.bytes)
    )
  }

  private mayRead(walk: Walk, certain: boolean) {
    return (
      !this.tries.unread.has(walk.name) &&
      (this.exactly
        ? this.exactly.has(walk.name)
        : (certain || this.fills) &&
          !this.tries.none &&
          !walk.left &&
          !this.tries.tooLarge.has(walk.name) &&
          !this.tries.crowded.has(walk.name))
    )
  }

  // Lowers the fill so a walk asked for, `over` the limits by what it lacks,
  // fits where the fill taken at earlier stages can make the room
  private refill(over: Use) {
    const lacking = [
      { lack: over.likely, held: this.filled.likely },
      { lack: over.read, held: this.filled.read },
      { lack: over.bytes, held: this.filled.bytes },
    ].filter(({ lack }) => lack > 0)
    const filled =
      this.filled.likely > 0 || this.filled.read > 0 || this.filled.bytes > 0
    if (filled && lacking.every(({ lack, held }) => held >= lack)) {
      const share = lacking.reduce(
        (most, { lack, held }) => Math.max(most, lack / held),
        0,
      )
      const cap = this.filled.likely * (1 - share) * CAP_MARGIN
      this.tries.fill = Math.min(this.tries.fill, cap > 0 ? cap : -1)
      throw new FillTookRoom()
    }
  }

  /**
   * The walks among `pieces`, those a cut builds at one stage, that it reads
   * in full there. A walk left out at an earlier stage stays out, and a walk
   * asked for that a later stage refuses for room the fill took earlier
   * throws FillTookRoom.
   */
  choose(pieces: InFullPiece[]) {
    const later = this.stages > 0
    this.stages++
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
        this.mayRead(walk, certain) &&
        held.every(piece => piece.detail !== undefined)
      const limits = this.exactly
        ? UNLIMITED
        : certain
          ? this.certain
          : this.fill
      if (
        eligible &&
        (Number.isFinite(limits.steps) || Number.isFinite(limits.bytes))
      ) {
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
        read: steps,
        bytes: units.reduce((sum, unit) => sum + unit.length, 0),
      }
      const over = {
        likely: this.used.likely + more.likely - limits.steps,
        read: this.used.read + more.read - limits.steps * this.readPerKept,
        bytes: this.used.bytes + more.bytes - limits.bytes,
      }
      const fits = over.likely <= 0 && over.read <= 0 && over.bytes <= 0
      const fitsCap = certain
        ? this.named.length === 0 ||
          this.named.includes(walk) ||
          this.namedLikely + more.likely <= this.tries.named
        : this.filled.likely + more.likely <= this.tries.fill
      if (eligible && certain && !fits && later && !this.exactly) {
        this.refill(over)
      }
      const taken = eligible && fits && fitsCap
      for (const piece of held) {
        walk.pieces.push(piece)
      }
      walk.left ||= !taken
      if (taken) {
        walk.read = true
        walk.likely += more.likely
        if (certain && !this.named.includes(walk)) {
          this.named.push(walk)
        }
        const uses = certain ? [this.used] : [this.used, this.filled]
        for (const use of uses) {
          use.likely += more.likely
          use.read += more.read
          use.bytes += more.bytes
        }
        for (const unit of units) {
          this.units.add(unit)
        }
        reading.add(walk.name)
      }
    }
    return reading
  }

  // the walks this try reads in full
  get reading() {
    return new Set(
      [...this.walks.values()].filter(walk => walk.read).map(walk => walk.name),
    )
  }

  private get namedLikely() {
    return this.named.reduce((sum, walk) => sum + walk.likely, 0)
  }

  /**
   * Sets what the next try reads after this one proved too large once it had
   * read the walks chosen. The fill yields first: `fill` drops to the room
   * left beside the walks asked for, the lesser of what the steps the walks
   * read in full kept leave and the likely steps scaled by how far over the
   * cut was, or by how much of them it had decoded, for its first tries, and
   * half of it after, or none where lowering it beside walks asked for kept no fewer
   * steps. A lone walk of the fill, beside walks asked for that fit the room,
   * is too large, with `fill` kept, so the next of its size can take its
   * place. With no fill, `named` drops to the room for the walks asked for
   * after the first, or the first, read alone, is too large, and the fill
   * goes back to what it was before them.
   */
  overflowed({ over, kept, inFull, limit, decoded }: Overflow) {
    const base = this.baseLikely(this.drawn)
    const named = this.namedLikely
    const total = named + this.filled.likely
    const measured =
      kept !== undefined &&
      inFull !== undefined &&
      limit !== undefined &&
      inFull > 0
        ? (total * (limit * CAP_MARGIN - (kept - inFull))) / inFull
        : Infinity
    const room = Math.min(
      measured,
      over !== undefined && over > 1
        ? ((base + total) * CAP_MARGIN) / over - base
        : decoded === undefined
          ? total / 2
          : total * decoded * DECODED_MARGIN,
    )
    const capped =
      this.tries.scaled < SCALED_TRIES ? room : Math.min(room, total / 2)
    const filling = [...this.walks.values()].filter(
      walk => walk.read && walk.rank < 0,
    )
    this.tries.kept = Math.max(
      this.tries.kept,
      kept === undefined ? 1 : kept / (base + total),
    )
    const [sole, second] = filling
    if (sole && second === undefined && capped > named) {
      this.tries.crowded.add(sole.name)
    } else if (sole) {
      const stalled =
        this.named.length > 0 &&
        kept !== undefined &&
        this.tries.lowered !== undefined &&
        kept >= this.tries.lowered
      const fill = capped - named
      const lower = fill < this.filled.likely ? fill : this.filled.likely / 2
      this.tries.fill = lower > 0 && !stalled ? lower : -1
      this.tries.lowered = kept
      this.tries.scaled++
    } else {
      const [first, next] = this.named
      if (first && next === undefined) {
        this.tries.tooLarge.add(first.name)
      } else {
        this.tries.named = room < named ? room : named / 2
      }
      this.tries.fill = Infinity
      this.tries.crowded.clear()
      this.tries.lowered = undefined
      this.tries.scaled = 0
    }
  }

  private readWhole(walk: Walk) {
    return walk.read && !walk.left
  }

  private reasonOf(name: string): HollowReason {
    return this.tries.unread.has(name) ? 'unread' : 'size'
  }

  private loadable(haplotype: string, missed: ReadonlySet<string>) {
    const walks = [...this.walks.values()].filter(
      walk => panSNHaplotypeOrSample(walk.name) === haplotype,
    )
    const pieces = walks.flatMap(walk => walk.pieces)
    const named = this.named
      .filter(walk => this.readWhole(walk) && !walks.includes(walk))
      .flatMap(walk => walk.pieces)
    return (
      walks.every(
        walk =>
          !missed.has(walk.name) &&
          !this.tries.unread.has(walk.name) &&
          !this.tries.tooLarge.has(walk.name) &&
          !this.tries.crowded.has(walk.name),
      ) &&
      pieces.length > 0 &&
      pieces.every(piece => piece.detail !== undefined) &&
      (!this.bounded ||
        this.within(
          this.need([...named, ...pieces], this.drawn),
          this.tries.kept,
        ))
    )
  }

  // How wide a region would read the walks missed for their size, those
  // alone with what every cut keeps, from what their pieces state, so a name
  // and `true` advise alike; a region below MIN_REGION_BP does not help
  private advice(window: Span, context: number, missed: Walk[]) {
    const pieces = missed.flatMap(walk => walk.pieces)
    const fitsAt = (bp: number) =>
      this.within(
        this.need(
          pieces,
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
    const fitsBp =
      !this.bounded || fitsAt(windowBp) ? windowBp : fitsAt(1) ? search() : 1
    return {
      fitsBp,
      zoomHelps: fitsBp < windowBp && fitsBp >= MIN_REGION_BP,
    }
  }

  private missedOf(hollow: AbridgedWalk[]) {
    const asked = this.asked
    const entries =
      this.exactly !== undefined
        ? []
        : asked === true
          ? haplotypesOf(hollow.map(walk => walk.name)).map(name => ({
              name,
              walks: hollow.filter(
                walk => panSNHaplotypeOrSample(walk.name) === name,
              ),
            }))
          : typeof asked === 'object'
            ? [...new Set(asked)].map(name => ({
                name,
                walks: hollow.filter(walk =>
                  panSNMatchesPrefix(walk.name, name),
                ),
              }))
            : []
    return entries
      .filter(entry => entry.walks.length > 0)
      .map(({ name, walks }) => {
        const reason: HollowReason = walks.every(
          walk => this.reasonOf(walk.name) === 'unread',
        )
          ? 'unread'
          : 'size'
        return {
          name,
          walks,
          haplotypes: haplotypesOf(walks.map(walk => walk.name)),
          reason,
        }
      })
  }

  /**
   * What a cut left hollow: `hollow` its walks with a stretch not read and
   * the bp of it, and `names` every walk in the cut but the reference's.
   */
  result(
    hollow: AbridgedWalk[],
    names: Iterable<string>,
    window: Span,
    context: number,
  ): AbridgedCut {
    const missed = this.missedOf(hollow)
    const missedWalks = new Set(
      missed.flatMap(entry => entry.walks.map(walk => walk.name)),
    )
    const hollowHaplotypes = haplotypesOf(hollow.map(walk => walk.name))
    const loadable = new Map(
      hollowHaplotypes.map(haplotype => [
        haplotype,
        this.loadable(haplotype, missedWalks),
      ]),
    )
    const tooLarge = [...missedWalks].flatMap(name => {
      const walk = this.walks.get(name)
      return walk && this.reasonOf(name) === 'size' ? [walk] : []
    })
    return {
      hollow: hollow.map(walk => {
        const haplotype = panSNHaplotypeOrSample(walk.name)
        return {
          ...walk,
          haplotype,
          loadable: loadable.get(haplotype) === true,
          reason: this.reasonOf(walk.name),
        }
      }),
      hollowHaplotypes: hollowHaplotypes.length,
      haplotypes: haplotypesOf(names).length,
      inFull: [...this.walks.values()]
        .filter(walk => this.readWhole(walk))
        .map(walk => walk.name),
      unread: Array.from(this.tries.unread, ([name, error]) => ({
        name,
        error,
      })),
      ...(missed.length > 0
        ? {
            missed: {
              names: missed.map(({ name, haplotypes, reason }) => ({
                name,
                haplotypes,
                reason,
              })),
              all: this.asked === true,
              ...this.advice(window, context, tooLarge),
            },
          }
        : {}),
    }
  }
}
