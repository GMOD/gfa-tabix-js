import { panSNHaplotypeOrSample, panSNMatchesPrefix } from './util.ts'

import type {
  AbridgedCut,
  AbridgedRegion,
  AbridgedReplay,
  AbridgedWalk,
  HollowStretch,
  Unabridged,
  UnabridgedSameAs,
  WalkStatus,
} from './abridgedWalks.ts'
import type { WalkUnit } from './walkContainer.ts'
import type { WalkDeparture } from './walkDeparture.ts'
import type { WalkFragment } from './walkRows.ts'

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
  // the most steps the walks read in full may add, as their pieces state
  inFullSteps?: number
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
  // the nodes the try kept and the limit on them, where it was over it
  nodes?: number
  nodeLimit?: number
  // where on the reference lie the steps it kept of each walk, where it
  // built its cut
  placed?: Placed
  // the nodes it had counted when it stopped, no more than it would keep
  counted?: NodesKept
}

// The nodes a cut keeps, and `held` those with its placeholders
export interface NodesKept {
  nodes: number
  held: number
}

const NO_NODES: NodesKept = { nodes: 0, held: 0 }

const COUNTS = ['nodes', 'held'] satisfies (keyof NodesKept)[]

const BINS = 512

// The steps a cut kept of one walk: `bins` those on each of BINS equal
// stretches of the drawn stretch, and `outside` those it kept past it or
// off the reference
export interface StepsPlaced {
  outside: number
  bins: Uint32Array
}

export type Placed = Map<string, StepsPlaced>

interface Bins {
  outside: number
  bins: ArrayLike<number>
}

type SummedBins = ReturnType<typeof emptyBins>

type PlacedFragment = Pick<WalkFragment, 'name' | 'refStarts'>
type PlacedDeparture = Pick<
  WalkDeparture,
  'name' | 'leavePos' | 'rejoinPos' | 'steps'
>

/**
 * Where on the drawn stretch lie the steps a cut kept of each walk. A step
 * off the reference lies where the step before it on the reference does, or
 * the step after where none is before. A cut keeps a departure's own steps
 * while either of its ends is on its drawn stretch, so they lie at the end
 * nearer the middle, the last a narrower window about it lets go.
 */
export function placedSteps(
  fragments: PlacedFragment[],
  departures: PlacedDeparture[],
  drawn: Span,
): Placed {
  const byName: Placed = new Map()
  const binBp = (drawn.end - drawn.start) / BINS
  const add = (name: string, at: number) => {
    const held = byName.get(name) ?? {
      outside: 0,
      bins: new Uint32Array(BINS),
    }
    byName.set(name, held)
    const bin = Math.floor((at - drawn.start) / binBp)
    if (bin >= 0 && bin < BINS) {
      held.bins[bin]!++
    } else {
      held.outside++
    }
  }
  for (const { name, refStarts } of fragments) {
    let last = refStarts.find(at => !Number.isNaN(at)) ?? Number.NaN
    for (const at of refStarts) {
      last = Number.isNaN(at) ? last : at
      add(name, last)
    }
  }
  const middle = (drawn.start + drawn.end) / 2
  for (const { name, leavePos, rejoinPos, steps } of departures) {
    const at =
      Math.abs(leavePos - middle) <= Math.abs(rejoinPos - middle)
        ? leavePos
        : rejoinPos
    for (let k = 0; k < (steps?.ids.length ?? 0); k++) {
      add(name, at)
    }
  }
  return byName
}

// The steps of `placed` a cut over `span` of the drawn stretch would keep,
// those on a bin in the share of it within the span
const placedWithin = ({ outside, bins }: Bins, drawn: Span, span: Span) => {
  const binBp = (drawn.end - drawn.start) / BINS
  let steps = outside
  for (let k = 0; k < BINS; k++) {
    const from = drawn.start + k * binBp
    const share =
      Math.max(
        0,
        Math.min(from + binBp, span.end) - Math.max(from, span.start),
      ) / binBp
    steps += bins[k]! * share
  }
  return steps
}

const emptyBins = () => ({ outside: 0, bins: new Float64Array(BINS) })

const addInto = (into: SummedBins, from: Bins, times = 1) => {
  into.outside += from.outside * times
  for (let k = 0; k < BINS; k++) {
    into.bins[k]! += from.bins[k]! * times
  }
}

const totalOf = ({ outside, bins }: Bins) => {
  let total = outside
  for (let k = 0; k < BINS; k++) {
    total += bins[k]!
  }
  return total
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
  // the most of its node limit a try of the read, or the read itself, used
  // for each step it was likely to keep
  nodeShare = 0
  // where a try too large kept each step of the walks it read in full, and
  // of those it left hollow
  readonly inFull: Placed = new Map()
  readonly hollow: Placed = new Map()
  // the walks a try too large read in full
  readonly gaveWay = new Set<string>()
  // the nodes each try too large had counted, by the walks it read in full
  readonly counted: { reading: string; counted: NodesKept }[] = []
  // the fewest nodes the cut with no walk in full keeps
  hollowCounted: NodesKept | undefined
  lowered: number | undefined
  scaled = 0
  count = 0
  // set where the cut with no walk in full is already over a limit that
  // bounds only the walks read in full, so none can fit
  noneFit = false

  get none() {
    return this.noneFit || this.count >= MAX_TRIES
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
  asked: Unabridged | UnabridgedSameAs | undefined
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

type Asked = 'auto' | 'all' | 'none' | readonly string[]

interface Plan {
  asked: Asked
  fills: boolean
  exactly?: AbridgedReplay
}

const KEYWORDS = new Map<string, Plan>([
  ['auto', { asked: 'auto', fills: true }],
  ['all', { asked: 'all', fills: false }],
  ['none', { asked: 'none', fills: false }],
])

const AUTO: Plan = { asked: 'auto', fills: true }

const NONE: Plan = { asked: 'none', fills: false }

const ALL: Plan = { asked: 'all', fills: false }

const refused = (given: unknown): never => {
  throw new TypeError(
    `unabridged is "auto", "all", "none", a list of names, or { only: names }, not ${JSON.stringify(given)}`,
  )
}

const isNames = (value: unknown): value is readonly string[] =>
  Array.isArray(value) &&
  value.every((item: unknown) => typeof item === 'string')

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const replayOf = (sameAs: unknown) =>
  isRecord(sameAs) &&
  isRecord(sameAs.replay) &&
  isNames(sameAs.replay.read) &&
  isNames(sameAs.replay.windowOnly)
    ? { read: sameAs.replay.read, windowOnly: sameAs.replay.windowOnly }
    : undefined

const replayPlan = (replay: AbridgedReplay | undefined) =>
  replay ? { asked: replay.read, fills: false, exactly: replay } : undefined

// `unabridged` as a read takes it, from a caller with the types or without.
// Left out, null and an empty list are "auto"; `only` reads its names with no
// fill, and none where it is empty; `sameAs` reads the walks that read took,
// as far as it took them; a boolean, as R or JSON gives one, is "all" or
// "none"; and anything else is refused
const planOf = (given: unknown): Plan =>
  given === undefined || given === null
    ? AUTO
    : typeof given === 'string'
      ? (KEYWORDS.get(given) ?? refused(given))
      : typeof given === 'boolean'
        ? given
          ? ALL
          : NONE
        : isNames(given)
          ? given.length === 0
            ? AUTO
            : { asked: given, fills: true }
          : isRecord(given) && isNames(given.only)
            ? given.only.length === 0
              ? NONE
              : { asked: given.only, fills: false }
            : isRecord(given) && 'sameAs' in given
              ? (replayPlan(replayOf(given.sameAs)) ?? refused(given))
              : refused(given)

export const askedOf = (given: unknown) => planOf(given).asked

const REGION_KEYS = [
  'refName',
  'start',
  'end',
  'context',
  'contained',
  'attachBp',
] satisfies (keyof AbridgedRegion)[]

// `sameAs` is of the region it was read over, with the options that set
// which pieces a read builds
export function checkSameAs(given: unknown, region: AbridgedRegion) {
  const stated =
    isRecord(given) && isRecord(given.sameAs) ? given.sameAs.region : undefined
  if (
    isRecord(given) &&
    'sameAs' in given &&
    !(isRecord(stated) && REGION_KEYS.every(key => stated[key] === region[key]))
  ) {
    throw new TypeError(
      `unabridged: { sameAs } is of ${JSON.stringify(stated)}, and this read is of ${JSON.stringify(region)}`,
    )
  }
}

/**
 * Which abridged walks one cut reads in full, chosen from each built piece's
 * walk, stated steps and detail unit before any detail unit is read. The
 * walks asked for by name, or every walk under "all", come first at every
 * stage, a list's in its order, and are held to the caller's budgets; under
 * "auto" or a list the rest fill, fewest stated steps first and ties in file
 * order, held to the caller's budgets where finite and `fallback` where not,
 * and to `tries.fill`. A walk counts what its pieces state, a window tile's by
 * the share of the tile the cut draws, which can understate what the cut
 * keeps: a cut that proves too large once it has read them tells the choice,
 * which sets what the next try reads.
 */
export class InFullChoice {
  private readonly asked: Asked
  private readonly fillsAsked: boolean
  private readonly exactly:
    | { read: ReadonlySet<string>; windowOnly: ReadonlySet<string> }
    | undefined
  private readonly drawn: Span
  private readonly certain: { steps: number; bytes: number }
  private readonly fill: { steps: number; bytes: number }
  private readonly readPerKept: number
  private readonly inFullCap: number
  private inFull = 0
  private readonly tries: InFullTries
  private readonly baseOf: () => InFullBase
  private base: InFullBase | undefined
  private readonly walks = new Map<string, Walk>()
  private readonly units = new Set<WalkUnit>()
  private readonly used: Use = { likely: 0, read: 0, bytes: 0 }
  private readonly filled: Use = { likely: 0, read: 0, bytes: 0 }
  private readonly named: Walk[] = []
  private stages = 0
  private final: { counted: NodesKept; limits: NodesKept } | undefined

  constructor(options: InFullOptions) {
    const { budgets, fallback } = options
    const plan = planOf(options.asked)
    this.asked = plan.asked
    this.fillsAsked = plan.fills
    this.exactly = plan.exactly
      ? {
          read: new Set(plan.exactly.read),
          windowOnly: new Set(plan.exactly.windowOnly),
        }
      : undefined
    this.drawn = options.drawn
    this.readPerKept = budgets.readPerKept
    this.inFullCap =
      plan.exactly ||
      budgets.inFullSteps === undefined ||
      Number.isNaN(budgets.inFullSteps)
        ? Infinity
        : budgets.inFullSteps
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
    return this.exactly === undefined && this.fillsAsked
  }

  private rankOf(name: string) {
    return typeof this.asked === 'object'
      ? this.asked.findIndex(prefix => panSNMatchesPrefix(name, prefix))
      : this.asked === 'all'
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

  private within(need: Use, likely = need.likely) {
    return (
      likely <= this.certain.steps &&
      need.read <= this.certain.steps * this.readPerKept &&
      need.bytes <= this.certain.bytes
    )
  }

  private get bounded() {
    return (
      Number.isFinite(this.certain.steps) ||
      Number.isFinite(this.certain.bytes) ||
      Number.isFinite(this.inFullCap) ||
      this.tries.nodeShare > 0
    )
  }

  // the steps `pieces` are likely to add where the read draws `drawn`
  private likelyOf(pieces: InFullPiece[], drawn: Span) {
    return pieces.reduce(
      (sum, piece) =>
        sum + piece.steps * (piece.tile ? shareOf(piece.tile, drawn) : 1),
      0,
    )
  }

  // whether reading `pieces` in full keeps to the cap on steps read in full
  // and, as far as the read measured, to its node limits
  private withinOwn(
    pieces: InFullPiece[],
    need: Use,
    drawn: Span,
    nodeShare = this.tries.nodeShare,
  ) {
    return (
      this.likelyOf(pieces, drawn) <= this.inFullCap &&
      need.likely * nodeShare <= 1
    )
  }

  private mayRead(walk: Walk, certain: boolean) {
    return (
      !this.tries.unread.has(walk.name) &&
      (this.exactly
        ? this.exactly.read.has(walk.name) &&
          (this.stages === 1 || !this.exactly.windowOnly.has(walk.name))
        : (certain || this.fills) &&
          !this.tries.none &&
          !walk.left &&
          !this.tries.tooLarge.has(walk.name) &&
          !this.tries.crowded.has(walk.name))
    )
  }

  // the walks this try reads in full, each as far as it reads it, and `more`
  // read whole with them
  private readingWith(more: string[] = []) {
    return JSON.stringify(
      [
        ...[...this.walks.values()]
          .filter(walk => walk.read)
          .map(walk => (walk.left ? `${walk.name} in part` : walk.name)),
        ...more,
      ].sort(),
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
        likely: Math.max(
          this.used.likely + more.likely - limits.steps,
          this.inFull + more.likely - this.inFullCap,
        ),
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
        this.inFull += more.likely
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
   * The read kept `nodes` against `nodeLimit`: the share of that limit each
   * step it was likely to keep took, so the walks it calls loadable keep to
   * the limit as the walks it read did
   */
  private keptNodes(nodes: number, nodeLimit: number) {
    if (Number.isFinite(nodeLimit)) {
      const likely =
        this.baseLikely(this.drawn) + this.namedLikely + this.filled.likely
      if (likely > 0) {
        this.tries.nodeShare = Math.max(
          this.tries.nodeShare,
          nodes / nodeLimit / likely,
        )
      }
    }
  }

  /**
   * The read kept `counted` nodes against `limits`, those on a cut that
   * reads walks in full
   */
  kept(counted: NodesKept, limits: NodesKept) {
    this.final = { counted, limits }
    for (const count of COUNTS) {
      this.keptNodes(counted[count], limits[count])
    }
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
   * goes back to what it was before them. A lone walk of the fill with no
   * walk asked for beside it is too large, as the first asked for is.
   */
  overflowed({
    over,
    kept,
    inFull,
    limit,
    decoded,
    nodes,
    nodeLimit,
    placed,
    counted,
  }: Overflow) {
    for (const [name, places] of placed ?? []) {
      const walk = this.walks.get(name)
      if (walk?.read !== true) {
        this.tries.hollow.set(name, places)
      } else if (this.readWhole(walk)) {
        this.tries.inFull.set(name, places)
      }
    }
    for (const name of this.reading) {
      this.tries.gaveWay.add(name)
    }
    if (counted) {
      this.tries.counted.push({ reading: this.readingWith(), counted })
    }
    const base = this.baseLikely(this.drawn)
    const named = this.namedLikely
    const total = named + this.filled.likely
    if (nodes !== undefined && nodeLimit !== undefined) {
      this.keptNodes(nodes, nodeLimit)
    }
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
    if (sole && second === undefined && this.named.length === 0) {
      this.tries.tooLarge.add(sole.name)
    } else if (sole && second === undefined && capped > named) {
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

  private requestedAs(name: string) {
    const rank = this.exactly === undefined ? this.rankOf(name) : -1
    return rank < 0
      ? undefined
      : typeof this.asked === 'object'
        ? this.asked[rank]
        : panSNHaplotypeOrSample(name)
  }

  // whether the estimate has the walks of `haplotype` fit beside the walks
  // asked for that the read took: none was asked for and missed, left for
  // room, or read by a try too large and then left beside a walk asked for,
  // and their stated steps keep to the budgets and, by the read's share for
  // each step, to its node limits
  private loadable(haplotype: string, missed: ReadonlySet<string>) {
    const walks = [...this.walks.values()].filter(
      walk => panSNHaplotypeOrSample(walk.name) === haplotype,
    )
    const pieces = walks.flatMap(walk => walk.pieces)
    const together = [
      ...this.named
        .filter(walk => this.readWhole(walk) && !walks.includes(walk))
        .flatMap(walk => walk.pieces),
      ...pieces,
    ]
    const need = () => this.need(together, this.drawn)
    const besideNamed = this.named.some(walk => this.readWhole(walk))
    return (
      walks.every(
        walk =>
          !missed.has(walk.name) &&
          !this.tries.crowded.has(walk.name) &&
          !(besideNamed && this.tries.gaveWay.has(walk.name)),
      ) &&
      pieces.length > 0 &&
      pieces.every(piece => piece.detail !== undefined) &&
      (!this.bounded ||
        (this.within(need(), need().likely * this.tries.kept) &&
          this.withinOwn(together, need(), this.drawn)))
    )
  }

  // whether a cut that names `walk` alone leaves it hollow before it reads
  // it: it has a piece with no detail unit, or its stated steps, read alone,
  // are over a budget
  private refusedAlone(walk: Walk) {
    return (
      walk.pieces.length === 0 ||
      walk.pieces.some(piece => piece.detail === undefined) ||
      (this.bounded &&
        !(
          this.within(this.need(walk.pieces, this.drawn)) &&
          this.likelyOf(walk.pieces, this.drawn) <= this.inFullCap
        ))
    )
  }

  // The most of a node limit `walk` read alone is known to take, over 1
  // where it is over the limit: by how many more nodes than this read a try
  // counted that read the walk beside the walks this read took, since a walk
  // adds no fewer nodes alone than beside others
  private aloneNodes(walk: Walk) {
    const { final } = this
    const reading = this.readingWith([walk.name])
    const base =
      final && this.reading.size === 0
        ? final.counted
        : (this.tries.hollowCounted ?? NO_NODES)
    return final === undefined || walk.read
      ? 0
      : this.tries.counted
          .filter(tried => tried.reading === reading)
          .flatMap(tried =>
            COUNTS.map(
              count =>
                (base[count] + tried.counted[count] - final.counted[count]) /
                final.limits[count],
            ),
          )
          .reduce((most, share) => Math.max(most, share), 0)
  }

  // the share of a node limit each likely step of `walks` read alone takes,
  // the read's or what is known of a walk where that is more
  private nodeShareOf(walks: Walk[]) {
    return walks.reduce((most, walk) => {
      const { likely } = this.need(walk.pieces, this.drawn)
      const alone = this.aloneNodes(walk)
      return alone > 0 && likely > 0 ? Math.max(most, alone / likely) : most
    }, this.tries.nodeShare)
  }

  // whether the steps a try kept of `walk` in full, with those this read or
  // a try kept of every walk it left hollow, are over the step budget
  private overStepBudget(walk: Walk, kept: () => Placed) {
    const own = this.tries.inFull.get(walk.name)
    const hollow = new Map(this.tries.hollow)
    for (const [name, places] of own ? kept() : []) {
      if (this.walks.get(name)?.read !== true) {
        hollow.set(name, places)
      }
    }
    hollow.delete(walk.name)
    return (
      own !== undefined &&
      [...hollow.values()].reduce(
        (sum, places) => sum + totalOf(places),
        totalOf(own),
      ) > this.certain.steps
    )
  }

  // Where the steps lie that a cut reading no walk in full keeps of each
  // walk, and of all of them: as this cut or a try too large kept it
  // hollow, or else as a try kept it in full less the steps its abridged
  // pieces state
  private hollowPlaced(kept: Placed | undefined) {
    const each = new Map<string, Bins>(this.tries.hollow)
    const inFull = new Map(this.tries.inFull)
    for (const [name, places] of kept ?? []) {
      const walk = this.walks.get(name)
      ;(walk && this.readWhole(walk) ? inFull : each).set(name, places)
    }
    for (const [name, places] of inFull) {
      if (!each.has(name)) {
        const total = totalOf(places)
        const stated = stepsOf(this.walks.get(name)?.pieces ?? [])
        const hollow = emptyBins()
        addInto(hollow, places, total > 0 ? Math.max(0, 1 - stated / total) : 0)
        each.set(name, hollow)
      }
    }
    const all = emptyBins()
    for (const places of each.values()) {
      addInto(all, places)
    }
    return { each, all }
  }

  // Where the steps lie that a cut reading `missed` in full and no other walk
  // would keep: those a try too large kept of each missed walk, and those of
  // every other walk hollow. Undefined where a missed walk was read in full
  // by no try that built its cut
  private placedAlone(
    missed: Walk[],
    hollow: ReturnType<InFullChoice['hollowPlaced']>,
  ) {
    const own = missed.flatMap(walk => this.tries.inFull.get(walk.name) ?? [])
    const alone = emptyBins()
    addInto(alone, hollow.all)
    for (const walk of missed) {
      const places = hollow.each.get(walk.name)
      if (places) {
        addInto(alone, places, -1)
      }
    }
    for (const places of own) {
      addInto(alone, places)
    }
    return missed.length > 0 && own.length === missed.length ? alone : undefined
  }

  // How wide a region about the window's middle, as a viewer zooms, would
  // read the walks missed for their size, those alone with what every cut
  // keeps: by where a try too large kept their steps, or else from what
  // their pieces state counted as many times over as a try too large kept;
  // a region below MIN_REGION_BP does not help
  private advice(
    window: Span,
    context: number,
    missed: Walk[],
    hollow: ReturnType<InFullChoice['hollowPlaced']>,
  ) {
    const pieces = missed.flatMap(walk => walk.pieces)
    const middle = (window.start + window.end) / 2
    const placed = this.placedAlone(missed, hollow)
    const nodeShare = this.nodeShareOf(missed)
    const fitsAt = (bp: number) => {
      const drawn = drawnOver(
        { start: middle - bp / 2, end: middle + bp / 2 },
        context,
      )
      const need = this.need(pieces, drawn)
      const likely = placed
        ? placedWithin(placed, this.drawn, drawn) / CAP_MARGIN
        : need.likely * this.tries.kept
      return (
        this.within(need, likely) &&
        this.withinOwn(pieces, need, drawn, nodeShare)
      )
    }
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

  /**
   * What a read did with its abridged walks: `hollow` its walks with a
   * stretch not read and the bp of it, `names` every walk in the read but
   * the reference's, and `kept` where the steps the read kept of each walk
   * lie, where it built a cut.
   */
  result(
    hollow: HollowStretch[],
    names: Iterable<string>,
    region: AbridgedRegion,
    kept?: () => Placed,
  ): AbridgedCut {
    const window = { start: region.start, end: region.end }
    let held: ReturnType<InFullChoice['hollowPlaced']> | undefined
    // read again for each walk left out, and built from every step kept
    let keptPlaces: Placed | undefined
    const keptOnce = () => {
      keptPlaces ??= kept?.() ?? new Map()
      return keptPlaces
    }
    const placed = () => {
      held ??= this.hollowPlaced(keptOnce())
      return held
    }
    const read = [...this.walks.values()].filter(walk => walk.read)
    const every = [...new Set(names)]
    const unmatched =
      this.exactly === undefined && typeof this.asked === 'object'
        ? [...new Set(this.asked)].filter(
            prefix =>
              !panSNMatchesPrefix(region.refName, prefix) &&
              !every.some(name => panSNMatchesPrefix(name, prefix)),
          )
        : []
    const hollowNames = new Set(hollow.map(walk => walk.name))
    const missed = new Set(
      hollow
        .map(walk => walk.name)
        .filter(name => this.requestedAs(name) !== undefined),
    )
    const loadable = new Map(
      haplotypesOf(hollowNames).map(haplotype => [
        haplotype,
        this.loadable(haplotype, missed),
      ]),
    )
    const alone = (name: string) => {
      const walk = this.walks.get(name)
      return walk ? [walk] : []
    }
    const others = !this.tries.none && read.some(walk => this.readWhole(walk))
    const knownTooLarge = (name: string) => {
      const walk = this.walks.get(name)
      return (
        this.tries.noneFit ||
        this.tries.tooLarge.has(name) ||
        walk === undefined ||
        this.refusedAlone(walk) ||
        this.aloneNodes(walk) > 1 ||
        this.overStepBudget(walk, keptOnce)
      )
    }
    const statusOf = (name: string) =>
      this.tries.unread.has(name)
        ? 'failed'
        : knownTooLarge(name)
          ? 'tooLarge'
          : loadable.get(panSNHaplotypeOrSample(name)) === true
            ? 'loadable'
            : others
              ? 'crowded'
              : missed.has(name)
                ? 'tooLarge'
                : 'loadable'
    const walkOf = (
      name: string,
      bp: number,
      status: WalkStatus,
      fragmentBp = 0,
    ): AbridgedWalk => {
      const requestedAs = this.requestedAs(name)
      return {
        name,
        haplotype: panSNHaplotypeOrSample(name),
        bp,
        fragmentBp,
        status,
        ...(requestedAs === undefined ? {} : { requestedAs }),
        ...(status === 'failed' ? { error: this.tries.unread.get(name) } : {}),
        ...(status === 'tooLarge'
          ? {
              advice: this.advice(
                window,
                region.context,
                alone(name),
                placed(),
              ),
            }
          : {}),
      }
    }
    const tooLarge = [...missed].flatMap(name => {
      const walk = this.walks.get(name)
      return walk && statusOf(name) === 'tooLarge' ? [walk] : []
    })
    return {
      walks: [
        ...hollow.map(walk =>
          walkOf(walk.name, walk.bp, statusOf(walk.name), walk.fragmentBp),
        ),
        ...[...this.walks.values()]
          .filter(walk => this.readWhole(walk) && !hollowNames.has(walk.name))
          .map(walk => walkOf(walk.name, 0, 'full')),
        ...[...this.tries.unread.keys()]
          .filter(name => !hollowNames.has(name))
          .map(name => walkOf(name, 0, 'failed')),
      ],
      haplotypes: haplotypesOf(every).length,
      requested:
        this.exactly !== undefined || typeof this.asked === 'string'
          ? this.asked === 'all' && this.exactly === undefined
            ? 'all'
            : []
          : this.asked,
      unmatched,
      ...([...missed].some(name => statusOf(name) === 'tooLarge')
        ? { advice: this.advice(window, region.context, tooLarge, placed()) }
        : {}),
      region,
      replay: {
        read: read.map(walk => walk.name),
        windowOnly: read.filter(walk => walk.left).map(walk => walk.name),
      },
    }
  }
}
