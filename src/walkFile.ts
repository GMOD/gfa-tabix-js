import { SharedReadCache } from '@gmod/shared-read-cache'
import { LocalFile, RemoteFile } from 'generic-filehandle2'

import { abridgedRuns } from './abridgedWalks.ts'
import { FoldedChanges, foldedTile, lengthsById } from './foldedTile.ts'
import {
  FillTookRoom,
  InFullChoice,
  InFullTries,
  askedOf,
  checkSameAs,
  placedSteps,
} from './inFull.ts'
import { changesAcross, lineChains } from './lineForms.ts'
import { lineRuns } from './lineRuns.ts'
import {
  MissingSequenceError,
  refNameLookup,
  resolveRefName,
} from './refNames.ts'
import { crossedSpan, reachOf } from './structuralForms.ts'
import { checkRange } from './tabixSource.ts'
import {
  RegionTooLargeError,
  panSNHaplotypeOrSample,
  panSNMatchesPrefix,
} from './util.ts'
import {
  RefPath,
  blockLinks,
  blocksOver,
  blocksPlaceholders,
  blocksSteps,
  bpRow,
  canonicalLink,
  chunkRef,
  decodeChunk,
  ownRunsRow,
  ownStretch,
  tileLinks,
  parseBlocks,
  referenceNodes,
  statedAbridgedSteps,
  tileNodeIds,
  tileSteps,
  unloadedRow,
} from './walkChunk.ts'
import {
  DEFAULT_CACHE_IDLE_TIMEOUT_MS,
  DEFAULT_MAX_CACHE_BYTES,
  WalkContainer,
  WalkFormatError,
  once,
  raceAbort,
} from './walkContainer.ts'
import { WalkTally } from './walkCounts.ts'
import {
  ATTACH_BP,
  attachesOwnSteps,
  departureKind,
  departureOwnTiles,
  lacksContig,
  parseDepartureRow,
  squeezer,
} from './walkDeparture.ts'
import {
  FORMS_STEP_BUDGET,
  STRUCTURAL_BP,
  chainsDepartures,
  overGap,
  walkDepartures,
} from './walkDepartures.ts'
import {
  checkPairing,
  mergeEvents,
  parseEventsUnit,
  unitBytes,
} from './walkEvents.ts'
import { LinesReader, NoLinesError } from './walkLines.ts'
import {
  WalkGraph,
  byteBudgetError,
  countBytesError,
  countStepsError,
  edgeKey,
  isPlaceholder,
  joinPieces,
  keptNodesError,
  keptStepsError,
  megabytes,
  readSteps,
  stepBudgetError,
  surelyKept,
  surelyKeptError,
  unattachedRecords,
  walkCut,
  walkHeader,
  walksKept,
} from './walkRows.ts'
import {
  blocksPiece,
  refuseRevisited,
  runsTile,
  skippedPiece,
  windowRuns,
  holesOf,
} from './walkRuns.ts'

import type {
  HollowStretch,
  Unabridged,
  UnabridgedSameAs,
} from './abridgedWalks.ts'
import type { Folding } from './foldedRuns.ts'
import type { FoldedTileRef } from './foldedTile.ts'
import type { InFullPiece, Overflow } from './inFull.ts'
import type { LineRuns } from './lineRuns.ts'
import type {
  AbridgedPiece,
  ChunkRef,
  DecodedChunk,
  PieceBlocks,
  PlacedNode,
  PieceEnds,
} from './walkChunk.ts'
import type {
  WalkCacheOptions,
  WalkFilehandle,
  WalkUnit,
} from './walkContainer.ts'
import type { CountUnit, CountWalk } from './walkCounts.ts'
import type {
  DepartureEnds,
  DepartureRecord,
  WalkDeparture,
} from './walkDeparture.ts'
import type {
  HaplotypeDepartures,
  WalkDeparturesOptions,
} from './walkDepartures.ts'
import type { EventsLevel, EventsUnit, WalkEvents } from './walkEvents.ts'
import type {
  BudgetNames,
  WalkFragment,
  WalkHeader,
  WalkNode,
  WalkRow,
} from './walkRows.ts'
import type { RunsPiece } from './walkRuns.ts'

// A window reads whole tiles and keeps the steps on it, so a narrow window
// reads several times what it keeps: 464 haplotypes across the 1.5 kb ABCA7
// repeat read 5.0 M steps and keep 1.16 M, and the cut takes 0.4 s from warm
// files. The step budget bounds what the cut keeps, and rows are read to this
// multiple of it.
const READ_STEPS_PER_KEPT = 8

// bp of reference a cut keeps past each end of the window
export const WALK_CONTEXT = 1000

// reads of detail records an expanding cut makes at once
const DETAIL_READS = 16

// the most compressed bytes of detail records one of those reads fetches,
// but for a record larger than that alone
const DETAIL_READ_BYTES = 2_000_000

// The budgets a cut keeps to unless its caller passes others: what a browser
// window can hold. Infinity lifts one
export const WALK_BUDGETS = Object.freeze({
  stepBudget: 4_000_000,
  byteBudget: 8_000_000,
  departureByteBudget: 2_000_000,
  attachBp: ATTACH_BP,
})

// The same cut rules in both; a figure has no window to protect
export const CUT_PRESETS = Object.freeze({
  browser: Object.freeze({
    context: WALK_CONTEXT,
    contained: false,
    attachBp: ATTACH_BP,
    stepBudget: WALK_BUDGETS.stepBudget,
    byteBudget: WALK_BUDGETS.byteBudget,
    departureByteBudget: WALK_BUDGETS.departureByteBudget,
  }),
  figure: Object.freeze({
    context: WALK_CONTEXT,
    contained: false,
    attachBp: ATTACH_BP,
    stepBudget: Infinity,
    byteBudget: Infinity,
    departureByteBudget: Infinity,
  }),
}) satisfies Record<string, WalkCutOptions>

/**
 * A window whose departure read would fetch more than its budget. Zooming in
 * does not lower the read, since a record is filed over its whole stretch,
 * so this is not a RegionTooLargeError and shows no zoom-in notice.
 */
export class DepartureReadError extends Error {
  override name = 'DepartureReadError'
  readonly bytes: number
  readonly limit: number

  constructor(bytes: number, limit: number) {
    super(
      `Too many departures from the reference over this window to read (${megabytes(bytes)} against a budget of ${megabytes(limit)}). A collapsed repeat usually causes this: haplotypes hop between its copies, and each hop is a departure`,
    )
    this.bytes = bytes
    this.limit = limit
  }
}

// Reads `items`, at most `limit` at once and none once `signal` aborts, and
// hands each to `use` in order
export async function readInOrder<T, R>(
  items: T[],
  limit: number,
  signal: AbortSignal,
  read: (item: T) => Promise<R>,
  use: (item: T, result: R) => void,
) {
  const reads: Promise<R>[] = []
  const next = () => {
    if (reads.length < items.length && !signal.aborted) {
      const started = read(items[reads.length]!)
      reads.push(started)
      started.then(next, () => {})
    }
  }
  for (let k = 0; k < limit; k++) {
    next()
  }
  for (let i = 0; i < items.length; i++) {
    signal.throwIfAborted()
    use(items[i]!, await reads[i]!)
  }
}

// `items` as runs to read at once: those whose units' bytes touch in the
// file, in file order, up to `maxBytes` a run, the runs in the order of
// their first item among `items`
export function touchingRuns<T extends { unit: WalkUnit }>(
  items: T[],
  maxBytes: number,
) {
  const runs: { items: T[]; bytes: number; first: number }[] = []
  const place = new Map(items.map((item, k) => [item, k]))
  for (const item of [...items].sort((a, b) => a.unit.offset - b.unit.offset)) {
    const run = runs.at(-1)
    const last = run?.items.at(-1)
    const at = place.get(item) ?? 0
    if (
      run &&
      last &&
      last.unit.offset + last.unit.length === item.unit.offset &&
      run.bytes + item.unit.length <= maxBytes
    ) {
      run.items.push(item)
      run.bytes += item.unit.length
      run.first = Math.min(run.first, at)
    } else {
      runs.push({ items: [item], bytes: item.unit.length, first: at })
    }
  }
  return runs.sort((a, b) => a.first - b.first).map(run => run.items)
}

// The links from each piece's last step to the first of its line's next
const piecesJoined = (ends: PieceEnds[]) => {
  const lines = new Map<string, Map<number, PieceEnds>>()
  for (const piece of ends) {
    const key = `${piece.name}\t${piece.fragStart}`
    const line = lines.get(key) ?? new Map<number, PieceEnds>()
    lines.set(key, line)
    line.set(piece.piece, piece)
  }
  const pairs: number[] = []
  for (const line of lines.values()) {
    for (const [k, piece] of line) {
      const next = line.get(k + 1)
      if (next && piece.last >= 0 && next.first >= 0) {
        pairs.push(piece.last, next.first)
      }
    }
  }
  return pairs
}

export interface WalkCutOptions {
  signal?: AbortSignal
  // which walks to decode, by `sample#haplotype#contig`; undefined is all
  keep?: (name: string) => boolean
  // the most steps a cut keeps, WALK_BUDGETS' by default; Infinity has no
  // limit. The rows of the window's tiles and expanded detail records may
  // hold READ_STEPS_PER_KEPT times as many; those of tiles fetched for own
  // steps are not counted
  stepBudget?: number
  // the most compressed bytes a cut fetches from the tiles under its window
  // and context and the tiles fetched for records' own steps, WALK_BUDGETS'
  // by default; Infinity has no limit. The detail units of the walks read in
  // full are held to it apart, and none over it is read
  byteBudget?: number
  // the most compressed bytes the departure read fetches, WALK_BUDGETS' by
  // default; Infinity has no limit
  departureByteBudget?: number
  // the most bp of own sequence a departure gets its steps attached for,
  // ATTACH_BP by default, which bounds the nodes one departure brings into a
  // cut. A departure gets its steps where it leaves or rejoins on the window
  // or its context, and the cut fetches every tile holding own steps of such
  // a record that its read lacks, which gives those records their steps and
  // nothing else
  attachBp?: number
  context?: number
  // which links the cut lists: 'walked', the default, those its steps take;
  // 'between', also every link a reference row or route of the units it
  // reads takes between two of its nodes; 'none', for a caller that draws no
  // edges
  links?: 'walked' | 'between' | 'none'
  // keep the bases of the nodes, from a file written with --sequences
  sequences?: boolean
  // how a zoom-in notice names the budgets
  budgetNames?: BudgetNames
  // the most nodes a cut keeps; Infinity, the default, has no limit. A
  // placeholder is no node, and is not counted
  nodeLimit?: number
  // the most placeholders a cut keeps, each a node in its tables that a
  // layout places; Infinity, the default, has no limit
  placeholderLimit?: number
  // the most nodes a cut's tables hold, placeholders among them, for a host
  // that draws both; Infinity, the default, has no limit
  tableNodeLimit?: number
  // the most nodes and placeholders a cut's tables hold where it reads walks
  // in full: it reads fewer, down to none, and a cut that reads none is
  // never refused for it; no limit by default
  unabridgedNodeLimit?: number
  // keep the reference over the window and its context alone, and split each
  // walk where it steps onto the reference off them
  contained?: boolean
  // the abridged walks to read in full, "auto" by default and for an empty
  // list. "none" reads none. "auto" reads as many as fit, chosen per walk
  // before any detail unit is read: fewest stated steps first, ties in file
  // order, within the cut's step and byte budgets where they are finite and
  // WALK_BUDGETS' where not, and within `nodeLimit`. A list reads the walks
  // under its PanSN prefixes (`HG00097`, `HG00097#1`, `HG00097#1#chr6`) first,
  // in its order, within the cut's own budgets, then fills as "auto" does.
  // "all" reads every walk within the cut's own budgets. A walk asked for by
  // a list or by "all" that does not fit stays hollow, and
  // `missedWalks(abridged)` lists it. A cut too large with no walk in full
  // throws RegionTooLargeError whatever this says
  unabridged?: Unabridged
  // the most steps the walks read in full may add to the cut, as their
  // pieces state, whatever `unabridged` asks; no limit by default. A host
  // with a limit on what it draws sets this without lowering `stepBudget`
  unabridgedStepBudget?: number
}

// counts and runs also take `{ sameAs: cut.abridged }`, which reads in full
// the walks that cut did and no others, whatever the budgets, and throws a
// TypeError for another region or context
interface AsCut {
  unabridged?: Unabridged | UnabridgedSameAs
}

export type WalkCountOptions = Pick<
  WalkCutOptions,
  | 'signal'
  | 'context'
  | 'contained'
  | 'attachBp'
  | 'stepBudget'
  | 'unabridgedStepBudget'
  | 'byteBudget'
  | 'departureByteBudget'
  | 'budgetNames'
> &
  AsCut

// the sample whose contig a range's `refName` names, the file's first
// reference by default
interface OnReference {
  referenceSample?: string
}

export interface CutForRangeOptions extends WalkCutOptions, OnReference {
  // the `sample#haplotype` walks to keep beside the reference, as
  // getGraphForRange takes them; `keep` wins where both are given
  haplotypes?: string[]
}

export interface GraphForRangeOptions
  extends Omit<WalkCutOptions, 'keep'>, OnReference {
  // the `sample#haplotype` walks to keep beside the reference; every walk when
  // undefined or empty
  haplotypes?: string[]
}

export interface CountsForRangeOptions extends WalkCountOptions, OnReference {}

type WalkRunsOptions = Pick<
  WalkCutOptions,
  | 'signal'
  | 'keep'
  | 'context'
  | 'contained'
  | 'attachBp'
  | 'stepBudget'
  | 'unabridgedStepBudget'
  | 'byteBudget'
  | 'departureByteBudget'
  | 'budgetNames'
> &
  AsCut & {
    // the bp the caller folds the runs at, or less: the changes a fold at it
    // hides are folded away as the rows are read, and listed in `foldedAway`
    threshold?: number
  }

export interface RunsForRangeOptions
  extends Omit<WalkRunsOptions, 'keep'>, OnReference {
  // the `sample#haplotype` walks to keep beside the reference; every walk when
  // undefined or empty
  haplotypes?: string[]
}

export interface LineRunsForRangeOptions extends Pick<
  RunsForRangeOptions,
  'signal' | 'haplotypes' | 'context' | 'contained' | 'referenceSample'
> {
  // the bp the caller folds the runs at, or less, and `floor` of
  // getLinesHeader() or more. The changes a fold at it hides are folded away
  threshold: number
}

export interface BytesForRangeOptions extends OnReference {
  signal?: AbortSignal
  context?: number
  attachBp?: number
  departureByteBudget?: number
}

export interface FormsForRangeOptions extends OnReference {
  // the most steps the cut keeps, FORMS_STEP_BUDGET at least
  stepBudget?: number
  // the most compressed bytes the cut fetches from the range's tiles and
  // their blocks units; WALK_BUDGETS' by default
  byteBudget?: number
  // the most compressed bytes the cut's departure read fetches;
  // WALK_BUDGETS' by default
  departureByteBudget?: number
  // read the lines of the events file in place of the walk file, for
  // structuralForms at this `floorBp` or more: `floor` of getLinesHeader() at
  // least. No smaller change is there, and the budgets do not apply
  lines?: { floorBp: number }
  // the runs of N in the reference sequence, as `[start, end]`: a departure
  // that leaves one out states no change (WalkDeparturesOptions)
  referenceGaps?: WalkDeparturesOptions['referenceGaps']
  signal?: AbortSignal
  // called as the read moves from one phase to the next
  onProgress?: (progress: FormsProgress) => void
}

/**
 * Where a forms read is. A whole-forms read starts with `records`, reading
 * the departure records over `start`–`end` to learn how far the changes
 * touching it run, once for each widening they call for. Each read of a
 * window then goes `fetching` its compressed tiles, `cutting` the walks out
 * of them, and `departures`, tracing each haplotype against the reference.
 * `read` counts the window's reads from 1; how many a whole-forms read
 * makes is known only at its end, so no phase carries a total.
 */
export type FormsProgress =
  | { phase: 'records'; start: number; end: number }
  | {
      phase: 'fetching' | 'cutting' | 'departures'
      read: number
      start: number
      end: number
    }

// what a cut reports to its caller as it goes
interface CutHooks {
  // the window's tiles and departure records have arrived
  fetched?: () => void
}

export interface WholeFormsOptions extends FormsForRangeOptions {
  // the widest window the read widens to, WHOLE_FORMS_BP by default
  maxBp?: number
  // samples or `sample#haplotype`s whose changes widen nothing, as
  // structuralForms' `exclude` takes them
  exclude?: string[]
}

// The widest window getWholeFormsForRange reads by default: AMY1's
// copy-number changes read whole in 178 kb
export const WHOLE_FORMS_BP = 300_000

// The most reads getWholeFormsForRange makes to close a window
const WHOLE_FORMS_READS = 8

// bp a widening read takes past a change's far end, so one ending within them
// on a departure the records did not show, or joined to one there, needs no
// further read: HLA class II's records end 53 bp short of its read's
const WHOLE_FORMS_PAD_BP = 1000

// bp a read of lines takes past each end of the range. A cut reads WALK_CONTEXT
// and on to the ends of its nodes, so what it leaves unread lies past the
// context, and here it lies as far past it as changes join over
const LINES_CONTEXT = WALK_CONTEXT + STRUCTURAL_BP

// The R a departure record spans: a jump back's, from its rejoin to its
// leave, is the stretch it walks again
const spanOf = (d: Pick<DepartureRecord, 'leavePos' | 'rejoinPos'>) => ({
  refStart: Math.min(d.leavePos, d.rejoinPos),
  refEnd: Math.max(d.leavePos, d.rejoinPos),
})

// `window` widened to the far ends of the departure records touching it, but
// for those walkDepartures gives as `gap`, which no read shows whole
export const recordsReach = (
  records: (DepartureEnds & Pick<DepartureRecord, 'missingBp'>)[],
  window: { start: number; end: number },
  referenceGaps?: WalkDeparturesOptions['referenceGaps'],
) =>
  reachOf(
    records
      .filter(
        d =>
          !lacksContig(d) &&
          !(
            departureKind(d) === 'forward' &&
            overGap(spanOf(d).refStart, spanOf(d).refEnd, referenceGaps)
          ),
      )
      .map(spanOf)
      .filter(s => Number.isFinite(s.refStart) && Number.isFinite(s.refEnd)),
    window,
  )

// `to` past each edge of `from` it runs past, and WHOLE_FORMS_PAD_BP more
const padded = (
  to: { start: number; end: number },
  from: { start: number; end: number },
) => ({
  start:
    to.start < from.start
      ? Math.max(0, to.start - WHOLE_FORMS_PAD_BP)
      : from.start,
  end: to.end > from.end ? to.end + WHOLE_FORMS_PAD_BP : from.end,
})

const within = (
  a: { start: number; end: number },
  b: { start: number; end: number },
) => a.start >= b.start && a.end <= b.end

interface WholeForms {
  start: number
  end: number
  whole: boolean
  haplotypes: HaplotypeDepartures[]
}

const budgetError = (e: unknown) =>
  e instanceof RegionTooLargeError || e instanceof DepartureReadError

export type WalkFileHeader = WalkHeader & { tile: number }

const overlaps = (unit: WalkUnit, span: { start: number; end: number }) =>
  unit.length > 0 && unit.start < span.end && unit.end > span.start

const bytesOf = (units: WalkUnit[]) =>
  units.reduce((sum, unit) => sum + unit.length, 0)

const drawnPart = (unit: WalkUnit, drawn: { start: number; end: number }) => {
  const start = Math.max(unit.start, drawn.start)
  const end = Math.min(unit.end, drawn.end)
  return {
    start,
    end,
    share: unit.end > unit.start ? (end - start) / (unit.end - unit.start) : 1,
  }
}

// The stretch a cut draws: the window and its context
const drawnSpan = (
  region: { start: number; end: number },
  context: number,
) => ({
  start: Math.max(0, region.start - context),
  end: region.end + context,
})

// The tiles and departure blocks a cut over `drawn` reads first
const windowUnits = (
  units: WalkUnit[],
  drawn: { start: number; end: number },
) => ({
  tiles: units.filter(u => u.kind === 'tile' && overlaps(u, drawn)),
  departureBlocks: units.filter(
    u => u.kind === 'departures' && overlaps(u, drawn),
  ),
})

function checkDepartureBytes(departureBlocks: WalkUnit[], budget: number) {
  const bytes = bytesOf(departureBlocks)
  if (bytes > budget) {
    throw new DepartureReadError(bytes, budget)
  }
}

// The tiles an attach fetch reads for a record: those its `ownTiles` names,
// in file order
export function attachTiles(units: WalkUnit[]) {
  const byStart = new Map<number, number[]>()
  units.forEach((u, k) => {
    const start = Number(u.name)
    if (u.kind === 'tile' && u.length > 0 && !Number.isNaN(start)) {
      const held = byStart.get(start)
      if (held) {
        held.push(k)
      } else {
        byStart.set(start, [k])
      }
    }
  })
  return (ownTiles: number[]) =>
    [...new Set(ownTiles)]
      .flatMap(start => byStart.get(start) ?? [])
      .sort((a, b) => a - b)
      .map(k => units[k]!)
}

const pieceKey = (
  name: string,
  fragStart: number | string,
  piece: number | string,
) => `${name}\t${fragStart}\t${piece}`

const keyOf = (row: { name: string; fragStart: number; piece: number }) =>
  pieceKey(row.name, row.fragStart, row.piece)

// A unit to read, and the base a window must reach to need it
interface Needed {
  unit: WalkUnit
  from: number
}

// An abridged row a tile's decode met, with its tile, the tile's R and rows,
// and the rows its piece joins
interface Met extends Needed {
  piece: AbridgedPiece
  path: RefPath
  tileRows: string[][]
  into: WalkRow[]
}

// What a cut with no walk in full is likely to keep of each window tile, by
// its rows' count, and the steps those rows give the read budget, an
// abridged row's left to the walk it is read in full for
function inFullBase(
  tiles: WalkUnit[],
  lines: string[][],
  keep: ((name: string) => boolean) | undefined,
  tallyOf = (k: number) => tileSteps(lines[k] ?? [], keep),
) {
  return inFullBaseOf(
    tiles,
    tiles.map((_, k) => tileUse(lines[k] ?? [], keep, tallyOf(k))),
  )
}

// What a tile's rows give the budgets a read holds the walks it takes in full
// to: the steps it surely keeps, and those it reads but for the abridged ones
interface TileUse {
  kept: number
  read: number
}

const tileUse = (
  lines: string[],
  keep: ((name: string) => boolean) | undefined,
  tally: ReturnType<typeof tileSteps>,
): TileUse =>
  tally
    ? {
        kept: tally.kept,
        read: readSteps({
          n: Math.max(0, tally.n - statedAbridgedSteps(lines, keep)),
          interior: tally.interior,
        }),
      }
    : { kept: 0, read: 0 }

const inFullBaseOf = (tiles: WalkUnit[], uses: TileUse[]) => ({
  tiles: tiles.map((unit, k) => ({ unit, kept: uses[k]?.kept ?? 0 })),
  read: uses.reduce((sum, { read }) => sum + read, 0),
})

// An abridged row with its blocks row
interface Read extends Met {
  blocks: PieceBlocks
  on: ReturnType<typeof blocksOver>
}

// A detail unit to read, and the pieces a cut takes from it, each with the
// bp its abridged row states
interface Detail {
  unit: WalkUnit
  ref: ChunkRef
  piece: AbridgedPiece
  into: WalkRow[]
  pieces: Map<string, number>
  steps: number
}

// Where each piece of `rows` starts on its contig
const pieceStarts = (rows: WalkRow[]) => {
  const starts = new Map<string, number>()
  for (const row of rows) {
    starts.set(pieceKey(row.name, row.fragStart, row.piece), row.hapOffset)
  }
  return starts
}

// A piece of a line a cut holds, whether it lies over the drawn stretch, and
// what the cut reads it by
interface LinePiece<T> {
  piece: number
  on: boolean
  item?: T
}

// Of each line's pieces, in piece order, by runs of consecutive piece numbers,
// those from a run's first piece over the drawn stretch to its last, as the
// items they are read by, each with whether it is that first or that last
function betweenDrawn<T>(lines: LinePiece<T>[][]) {
  const between: { item: T; first: boolean; last: boolean }[] = []
  for (const line of lines) {
    let from = 0
    for (let i = 1; i <= line.length; i++) {
      if (i === line.length || line[i]!.piece !== line[i - 1]!.piece + 1) {
        let first = -1
        let last = -1
        for (let j = from; j < i; j++) {
          if (line[j]!.on) {
            first = first < 0 ? j : first
            last = j
          }
        }
        for (let j = Math.max(first, 0); j <= last; j++) {
          const { item } = line[j]!
          if (item !== undefined) {
            between.push({ item, first: j === first, last: j === last })
          }
        }
        from = i
      }
    }
  }
  return between
}

function beforeDrawn<T>(lines: LinePiece<T>[][]) {
  const before: T[] = []
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const { item, piece } = line[i]!
      const next = line[i + 1]!
      if (item !== undefined && next.on && next.piece === piece + 1) {
        before.push(item)
      }
    }
  }
  return before
}

// A piece of a window's tile the counts may read: a walk row, or an abridged
// row
type CountPiece = { unit: CountUnit; tile: WalkUnit } & (
  | { walk: CountWalk; moved?: undefined }
  | { moved: AbridgedPiece; walk?: undefined }
)

const split = (lines: string[]) => lines.map(line => line.split('\t'))

const keptNodes = (kept: Set<number>) => {
  let count = 0
  for (const id of kept) {
    count += isPlaceholder(id) ? 0 : 1
  }
  return count
}

// The records of departure lines over `span`, each line once, of the walks
// kept, with the tiles holding each one's own steps
function departureRecords(
  lines: string[],
  span: { start: number; end: number },
  keep: ((name: string) => boolean) | undefined,
) {
  const records: WalkDeparture[] = []
  const ownTiles = new Map<WalkDeparture, number[]>()
  for (const line of new Set(lines)) {
    const cols = line.split('\t')
    if (
      cols[3] === 'departure' &&
      +cols[1]! < span.end &&
      +cols[2]! > span.start
    ) {
      const record = parseDepartureRow(cols)
      if (keep === undefined || keep(record.name)) {
        records.push(record)
        ownTiles.set(record, departureOwnTiles(cols))
      }
    }
  }
  return { records, ownTiles }
}

type OneOf<T> = {
  [K in keyof T]: Pick<T, K> & Partial<Record<Exclude<keyof T, K>, never>>
}[keyof T]

type WalksSource = OneOf<{
  walksUrl: string
  walksPath: string
  walksFilehandle: WalkFilehandle
}>

type IdxSource = OneOf<{
  idxUrl: string
  idxPath: string
  idxFilehandle: WalkFilehandle
}>

type NoIdx = Partial<Record<keyof IdxSource, never>>

/**
 * Where the walk file and its directory are: exactly one of `walksUrl`,
 * `walksPath` or `walksFilehandle`, and one of `idxUrl`, `idxPath` or
 * `idxFilehandle`, which may be left out beside a URL or a path: the
 * directory is then `<walks>.idx`, before any query string or fragment of
 * a URL
 */
export type WalkFileOptions = WalkCacheOptions &
  (
    | (Exclude<WalksSource, { walksFilehandle: WalkFilehandle }> &
        (IdxSource | NoIdx))
    | (Extract<WalksSource, { walksFilehandle: WalkFilehandle }> & IdxSource)
  ) &
  EventsOptions

type EventsSource = OneOf<{
  eventsUrl: string
  eventsPath: string
  eventsFilehandle: WalkFilehandle
}>

type EventsIdxSource = OneOf<{
  eventsIdxUrl: string
  eventsIdxPath: string
  eventsIdxFilehandle: WalkFilehandle
}>

type NoEventsIdx = Partial<Record<keyof EventsIdxSource, never>>

/**
 * Where the events file beside the walk file is, if one is to be read: one
 * of `eventsUrl`, `eventsPath` or `eventsFilehandle`, and one of
 * `eventsIdxUrl`, `eventsIdxPath` or `eventsIdxFilehandle`, which may be
 * left out beside a URL or a path as the walk file's may. None is looked
 * for where none is given
 */
export type EventsOptions =
  | (Partial<Record<keyof EventsSource, never>> & NoEventsIdx)
  | (Exclude<EventsSource, { eventsFilehandle: WalkFilehandle }> &
      (EventsIdxSource | NoEventsIdx))
  | (Extract<EventsSource, { eventsFilehandle: WalkFilehandle }> &
      EventsIdxSource)

const directoryOf = (url: string) => url.replace(/(?=$|[?#])/, '.idx')

const sourcesGiven = (...values: unknown[]) =>
  values.filter(value => value !== undefined).length

function openWalkFile(opts: WalkFileOptions) {
  const idxGiven = sourcesGiven(opts.idxUrl, opts.idxPath, opts.idxFilehandle)
  if (
    sourcesGiven(opts.walksUrl, opts.walksPath, opts.walksFilehandle) !== 1 ||
    idxGiven > 1 ||
    (idxGiven === 0 && sourcesGiven(opts.walksUrl, opts.walksPath) === 0)
  ) {
    throw new TypeError(
      'A WalkFile takes one of walksUrl, walksPath or walksFilehandle, and at most one of idxUrl, idxPath or idxFilehandle, which a walksFilehandle needs',
    )
  }
  const walks =
    opts.walksFilehandle ??
    (opts.walksPath !== undefined
      ? new LocalFile(opts.walksPath)
      : new RemoteFile(opts.walksUrl))
  const idx =
    opts.idxFilehandle ??
    (opts.idxPath !== undefined
      ? new LocalFile(opts.idxPath)
      : opts.idxUrl !== undefined
        ? new RemoteFile(opts.idxUrl)
        : opts.walksPath !== undefined
          ? new LocalFile(`${opts.walksPath}.idx`)
          : new RemoteFile(directoryOf(opts.walksUrl)))
  return new WalkContainer(walks, idx, opts)
}

function openEventsFile(opts: WalkFileOptions) {
  const given = sourcesGiven(
    opts.eventsUrl,
    opts.eventsPath,
    opts.eventsFilehandle,
  )
  const idxGiven = sourcesGiven(
    opts.eventsIdxUrl,
    opts.eventsIdxPath,
    opts.eventsIdxFilehandle,
  )
  if (given === 0 && idxGiven === 0) {
    return undefined
  } else if (
    given !== 1 ||
    idxGiven > 1 ||
    (idxGiven === 0 && opts.eventsFilehandle !== undefined)
  ) {
    throw new TypeError(
      'A WalkFile takes at most one of eventsUrl, eventsPath or eventsFilehandle, and with one at most one of eventsIdxUrl, eventsIdxPath or eventsIdxFilehandle, which an eventsFilehandle needs',
    )
  }
  const events =
    opts.eventsFilehandle ??
    (opts.eventsPath !== undefined
      ? new LocalFile(opts.eventsPath)
      : new RemoteFile(opts.eventsUrl!))
  const idx =
    opts.eventsIdxFilehandle ??
    (opts.eventsIdxPath !== undefined
      ? new LocalFile(opts.eventsIdxPath)
      : opts.eventsIdxUrl !== undefined
        ? new RemoteFile(opts.eventsIdxUrl)
        : opts.eventsPath !== undefined
          ? new LocalFile(`${opts.eventsPath}.idx`)
          : new RemoteFile(directoryOf(opts.eventsUrl!)))
  return new WalkContainer(events, idx, opts, '#events')
}

type Kept = Omit<Overflow, 'decoded'>

// A cut too large once it had read walks in full, which has set what its
// next try reads
class TooLargeInFull extends Error {
  constructor(refusal: RegionTooLargeError) {
    super(refusal.message, { cause: refusal })
  }
}

// Walks whose detail a try could not read, or whose detail failed its
// checks: the next try leaves them hollow
class DetailUnread extends Error {
  readonly names: string[]

  constructor(names: string[], cause: unknown) {
    super('A detail unit could not be read', { cause })
    this.names = names
  }
}

// The lines of each detail unit, read together, or where that fails one by
// one, so a unit that cannot be read names only its own walks
async function readDetailUnits(
  container: WalkContainer,
  wanted: { unit: WalkUnit; names: string[] }[],
  signal: AbortSignal | undefined,
) {
  try {
    return await container.read(
      wanted.map(({ unit }) => unit),
      signal,
    )
  } catch (error) {
    if (signal?.aborted === true) {
      throw error
    }
    return readEachDetailUnit(container, wanted, signal)
  }
}

async function readEachDetailUnit(
  container: WalkContainer,
  wanted: { unit: WalkUnit; names: string[] }[],
  signal: AbortSignal | undefined,
) {
  const each = await Promise.allSettled(
    wanted.map(({ unit }) => container.read([unit], signal)),
  )
  const failure = each.find(result => result.status === 'rejected')
  if (failure?.status === 'rejected') {
    throw new DetailUnread(
      wanted.flatMap(({ names }, k) =>
        each[k]?.status === 'rejected' ? names : [],
      ),
      failure.reason,
    )
  }
  return each.flatMap(result =>
    result.status === 'fulfilled' ? result.value : [],
  )
}

// A detail unit runs read, of the walk `name` and tile `k`
interface RunsDetail {
  unit: WalkUnit
  k: number
  name: string
}

// What runs read of a window's tiles and departure blocks, and how they take
// the pieces of a walk read in full from its detail units
interface RunsTiles {
  decoded: Pick<ReturnType<typeof runsTile>, 'path' | 'pieces' | 'abridged'>[]
  departureLines: string[]
  base: () => ReturnType<typeof inFullBaseOf>
  takeDetails: (details: RunsDetail[]) => Promise<RunsPiece[][]>
}

interface RunsUnits {
  tiles: WalkUnit[]
  departureBlocks: WalkUnit[]
  keep: ((name: string) => boolean) | undefined
  signal: AbortSignal | undefined
}

// What `take` gives for a detail, where a failure names its walk
function takeDetail<T>({ name }: RunsDetail, take: () => T) {
  try {
    return take()
  } catch (error) {
    throw new DetailUnread([name], error)
  }
}

const namedUnits = (details: RunsDetail[]) =>
  details.map(({ unit, name }) => ({ unit, names: [name] }))

async function readRuns(
  container: WalkContainer,
  { tiles, departureBlocks, keep, signal }: RunsUnits,
): Promise<RunsTiles> {
  const read = await container.read([...tiles, ...departureBlocks], signal)
  const decoded = tiles.map((unit, k) =>
    runsTile(split(read[k]!), Number(unit.name), keep),
  )
  return {
    decoded,
    departureLines: read.slice(tiles.length).flat(),
    base: () => inFullBase(tiles, read.slice(0, tiles.length), keep),
    takeDetails: async details => {
      const lines = await readDetailUnits(
        container,
        namedUnits(details),
        signal,
      )
      return details.map((detail, d) =>
        takeDetail(
          detail,
          () =>
            runsTile(
              split(lines[d]!),
              Number(tiles[detail.k]!.name),
              name => name === detail.name,
              decoded[detail.k],
            ).pieces,
        ),
      )
    },
  }
}

// readRuns with the changes a fold at the threshold hides folded away. One
// unit's text is held at a time, and of a tile only what its pieces need
async function readFolded(
  container: WalkContainer,
  {
    refName,
    tiles,
    departureBlocks,
    keep,
    signal,
    folding,
    window,
  }: RunsUnits & {
    refName: string
    folding: Folding
    window: { start: number; end: number }
  },
): Promise<RunsTiles> {
  const names = walkNames(keep)
  const placeOf = new Map(
    [...tiles, ...departureBlocks].map((unit, k) => [unit, k]),
  )
  const decoded: (RunsTiles['decoded'][number] & {
    ref?: FoldedTileRef
    lengths?: Map<number, number>
  })[] = tiles.map(() => ({ path: new RefPath(), pieces: [], abridged: [] }))
  const uses: TileUse[] = tiles.map(() => ({ kept: 0, read: 0 }))
  const departures: string[][] = []
  const shared = { refName, window, ...folding }
  await container.each(
    [...tiles, ...departureBlocks],
    signal,
    (unit, text, at, lines) => {
      const k = placeOf.get(unit)!
      if (k >= tiles.length) {
        departures[k - tiles.length] = lines()
        return
      }
      const tileStart = Number(unit.name)
      const tile = foldedTile(text, at, { ...shared, tileStart, nameOf: names })
      if (tile) {
        const { path, pieces, abridged, tally } = tile
        decoded[k] = {
          path,
          pieces,
          abridged,
          ...(abridged.length > 0 ? { ref: tile } : {}),
        }
        uses[k] = {
          kept: tally.kept,
          read: readSteps({
            n: tally.n + abridged.filter(a => a.abridged.steps === 0).length,
            interior: tally.interior,
          }),
        }
      } else {
        const rows = lines()
        decoded[k] = runsTile(split(rows), tileStart, keep)
        uses[k] = tileUse(rows, keep, tileSteps(rows, keep))
      }
    },
  )
  const take = (
    { k, name }: RunsDetail,
    text: string,
    at: number,
    lines: () => string[],
  ) => {
    const tile = decoded[k]!
    const { ref } = tile
    const tileStart = Number(tiles[k]!.name)
    const only = (walk: string) => (walk === name ? name : undefined)
    const read = ref
      ? foldedTile(text, at, { ...shared, tileStart, nameOf: only, ref })
      : undefined
    if (read) {
      return read.pieces
    }
    tile.lengths ??= ref ? lengthsById(ref) : new Map()
    return runsTile(split(lines()), tileStart, walk => walk === name, {
      path: tile.path,
      lengths: tile.lengths,
    }).pieces
  }
  return {
    decoded,
    departureLines: departures.flat(),
    base: () => inFullBaseOf(tiles, uses),
    takeDetails: async details => {
      const detailOf = new Map(details.map((detail, d) => [detail.unit, d]))
      const taken: RunsPiece[][] = details.map(() => [])
      try {
        await container.each(
          details.map(detail => detail.unit),
          signal,
          (unit, text, at, lines) => {
            const d = detailOf.get(unit)!
            taken[d] = takeDetail(details[d]!, () =>
              take(details[d]!, text, at, lines),
            )
          },
        )
        return taken
      } catch (error) {
        if (signal?.aborted === true || error instanceof DetailUnread) {
          throw error
        }
        const lines = await readEachDetailUnit(
          container,
          namedUnits(details),
          signal,
        )
        return details.map((detail, d) =>
          takeDetail(detail, () => take(detail, '', 0, () => lines[d]!)),
        )
      }
    },
  }
}

// The names of the walks `keep` takes, each held once. A name cut out of a
// unit's text would keep the whole text
function walkNames(keep: ((name: string) => boolean) | undefined) {
  const names = new Map<string, string | undefined>()
  return (name: string) => {
    if (names.has(name)) {
      return names.get(name)
    }
    const held = name.split('').join('')
    const taken = keep === undefined || keep(held) ? held : undefined
    names.set(held, taken)
    return taken
  }
}

// Tries `attempt` again with each walk whose detail it could not read left
// hollow, and as the choice of walks in full set after a try too large or
// one whose fill took a walk's room; a caller's abort rejects
async function withTries<T>(
  signal: AbortSignal | undefined,
  attempt: (tries: InFullTries) => Promise<T>,
) {
  const tries = new InFullTries()
  for (;;) {
    try {
      return await attempt(tries)
    } catch (error) {
      const names =
        error instanceof DetailUnread && signal?.aborted !== true
          ? error.names.filter(name => !tries.unread.has(name))
          : []
      if (error instanceof DetailUnread && names.length > 0) {
        for (const name of names) {
          tries.unread.set(name, error.cause)
        }
      } else if (
        error instanceof TooLargeInFull ||
        error instanceof FillTookRoom
      ) {
        tries.count++
      } else {
        throw error instanceof DetailUnread ? error.cause : error
      }
    }
  }
}

// Adds the placeholders among `ids` to those `into`, and `also` where given,
// hold for `name`
function addPlaceholders(
  name: string,
  ids: Int32Array | undefined,
  into: Map<string, Set<number>>,
  also?: Map<string, Set<number>>,
) {
  if (ids) {
    for (const id of ids) {
      if (isPlaceholder(id)) {
        for (const map of also ? [into, also] : [into]) {
          const own = map.get(name) ?? new Set<number>()
          map.set(name, own)
          own.add(id)
        }
      }
    }
  }
}

// The walks of a cut with a stretch it holds as placeholders, each with the
// bp of them and of those on its fragments
function hollowWalks(
  fragments: WalkFragment[],
  departures: WalkDeparture[],
  nodes: Map<number, WalkNode>,
): HollowStretch[] {
  const held = new Map<string, Set<number>>()
  const onFragments = new Map<string, Set<number>>()
  for (const fragment of fragments) {
    addPlaceholders(fragment.name, fragment.ids, held, onFragments)
  }
  for (const departure of departures) {
    addPlaceholders(departure.name, departure.steps?.ids, held)
  }
  const bpOf = (ids: Set<number> | undefined) => {
    let bp = 0
    for (const id of ids ?? []) {
      const node = nodes.get(id)
      bp += node ? node.end - node.start : 0
    }
    return bp
  }
  return Array.from(held, ([name, ids]) => ({
    name,
    bp: bpOf(ids),
    fragmentBp: bpOf(onFragments.get(name)),
  })).filter(walk => walk.bp > 0)
}

/**
 * A `gfa-to-tabix --walks` file of walk format 8, `<prefix>.<sample>.walks.gz`
 * and its directory `<prefix>.<sample>.walks.gz.idx`, read a window at a
 * time. At open the directory, the header and the sequence's unit table; for
 * a window, the tiles and departure blocks overlapping the window and its
 * context, in one read wherever their bytes touch, each tile decoded once;
 * the `blocks` unit of each of those tiles that abridges a walk kept and not
 * read in full; the detail units of the pieces of the walks `unabridged`
 * reads in full that the cut builds; then every tile holding own steps the read lacks of
 * a record within `attachBp` that leaves or rejoins on the window or its
 * context, which give those steps alone, from the tile's rows and the
 * records, with no `blocks` unit read. A record that only jumps over them
 * costs no read past its line. The table gives
 * each read's bytes before it is made; a window whose tiles are past the
 * byte budget reads no row, and one whose attach tiles take it past reads
 * none of them. Only the walks `keep` accepts are decoded. The step budget
 * bounds the steps the cut keeps, and rows of the window holding
 * READ_STEPS_PER_KEPT times as many stop the read.
 *
 * Every range method takes 0-based half-open coordinates and a `refName`
 * that is a contig of the reference sample (`chr6`, on `referenceSample`,
 * the file's first reference by default) or the file's own name for it
 * (`GRCh38#0#chr6`), and throws MissingSequenceError for a sequence the
 * file lacks.
 */
export class WalkFile {
  private readonly container: WalkContainer
  private readonly events: WalkContainer | undefined
  // Each events unit's rows once parsed, weighed in bytes they hold, within
  // the same bounds as the units' bytes
  private readonly eventsUnits: SharedReadCache<WalkUnit, EventsUnit>

  private readonly lines: LinesReader

  constructor(opts: WalkFileOptions) {
    this.container = openWalkFile(opts)
    this.events = openEventsFile(opts)
    this.lines = new LinesReader(this.container, this.events, opts)
    this.eventsUnits = new SharedReadCache<WalkUnit, EventsUnit>({
      cacheKey: unit => `${unit.offset}:${unit.length}`,
      sizeOf: unitBytes,
      maxSize: opts.maxCacheBytes ?? DEFAULT_MAX_CACHE_BYTES,
      idleTimeoutMs:
        typeof setInterval === 'function'
          ? (opts.cacheIdleTimeoutMs ?? DEFAULT_CACHE_IDLE_TIMEOUT_MS)
          : 0,
      budget: opts.cacheBudget,
    })
  }

  // Drops every unit the file holds, which the next cut of each reads again
  clearCache() {
    this.lines.clearCache()
    this.container.clearCache()
    this.events?.clearCache()
    this.eventsUnits.clear()
  }

  private readonly readHeader = once(async () => {
    const header = walkHeader(await this.container.header())
    const { tile } = header
    if (tile === undefined) {
      throw new WalkFormatError("The walk file's #walks line states no tile:i:")
    }
    return { ...header, tile }
  })

  private readonly readLookup = once(async () =>
    refNameLookup(await this.container.sequences()),
  )

  // The header, read once for every caller: one caller giving up stops only
  // its own wait, and a read that fails is tried again by the next caller
  getHeader(opts: { signal?: AbortSignal } = {}) {
    return raceAbort(this.readHeader(), opts.signal)
  }

  // The reference sequences the walk file holds windows on
  getReferenceSequences(opts: { signal?: AbortSignal } = {}) {
    return raceAbort(this.container.sequences(), opts.signal)
  }

  /**
   * The walk file's sequence for `contig` on `sample`, or for `contig` as
   * the file spells it: `chr6` on `GRCh38` is `GRCh38#0#chr6`. Undefined when
   * the file holds neither.
   */
  async getSequenceName(
    sample: string,
    contig: string,
    opts: { signal?: AbortSignal } = {},
  ) {
    const lookup = await raceAbort(this.readLookup(), opts.signal)
    return resolveRefName(lookup, sample, contig)
  }

  // The units the file holds for a reference sequence, by the file's name
  // for it, in file order; none for a sequence the file lacks
  getUnits(refName: string, opts: { signal?: AbortSignal } = {}) {
    return raceAbort(this.container.units(refName), opts.signal)
  }

  // The length of `refName`, the file's name for it, as the directory or
  // the sequence's table states it; 0 for a sequence the file lacks
  async getSequenceLength(
    refName: string,
    opts: { signal?: AbortSignal } = {},
  ) {
    const [length = 0] = await raceAbort(
      this.container.lengths([refName]),
      opts.signal,
    )
    return length
  }

  /**
   * Each reference sequence's length, by the file's name for it, in the
   * directory's order. A directory with `#length` lines states them; for
   * one without, the tables are read together, those near each other by
   * one range request
   */
  async getSequenceLengths(opts: { signal?: AbortSignal } = {}) {
    const names = await this.getReferenceSequences(opts)
    const lengths = await raceAbort(this.container.lengths(names), opts.signal)
    return new Map(names.map((name, k) => [name, lengths[k] ?? 0]))
  }

  // The file's name for `refName` and the reference sample it was read on
  private async resolve(
    refName: string,
    opts: { referenceSample?: string; signal?: AbortSignal },
  ) {
    const { signal } = opts
    const header = await this.getHeader({ signal })
    const sample = opts.referenceSample ?? header.references[0] ?? ''
    const name = await this.getSequenceName(sample, refName, { signal })
    if (name === undefined) {
      throw new MissingSequenceError(
        refName,
        sample,
        await this.getReferenceSequences({ signal }),
      )
    }
    return { refName: name, sample }
  }

  /**
   * The events file's rows for a reference sequence, or undefined where the
   * WalkFile was given no events file. `coarse` reads the sequence's coarse
   * unit alone: its cover rows and its events of 100 kb or more, which draw
   * a whole chromosome. `all` reads its fine unit too, every event of
   * 1,000 bp or more or on the other strand, merged in row order. A
   * haplotype is the number of its line in `getHeader().haplotypes`. The
   * walk file's directory and header and the events file's directory,
   * header and table are read once. Each unit's rows are parsed once and
   * kept within `maxCacheBytes`, `cacheIdleTimeoutMs` and `cacheBudget`, as
   * the units' bytes are; the arrays returned are the caller's own and each
   * row is frozen.
   *
   * Throws EventsPairingError where the events file's `walks:Z:` is not
   * the hash of the walk file's directory
   */
  async getEvents(
    refName: string,
    opts: {
      level?: EventsLevel
      referenceSample?: string
      signal?: AbortSignal
    } = {},
  ): Promise<WalkEvents | undefined> {
    const { events } = this
    const { signal } = opts
    // a caller in plain JS can pass anything
    const level: string = opts.level ?? 'coarse'
    if (level !== 'coarse' && level !== 'all') {
      throw new TypeError(
        `getEvents takes level 'coarse' or 'all', not ${JSON.stringify(level)}`,
      )
    } else if (!events) {
      return undefined
    }
    const [{ refName: name }] = await Promise.all([
      this.resolve(refName, opts),
      raceAbort(this.eventsPaired(), signal),
    ])
    const [header, units, [length = 0]] = await raceAbort(
      Promise.all([
        this.readHeader(),
        events.units(name),
        events.lengths([name]),
      ]),
      signal,
    )
    const coarse = units.find(unit => unit.kind === 'coarse')
    const fine = units.find(unit => unit.kind === 'fine')
    if (!coarse) {
      throw new WalkFormatError(
        `The events file has no coarse unit for ${name}`,
      )
    }
    const wanted = level === 'all' && fine ? [coarse, fine] : [coarse]
    const unheld = wanted.filter(unit => !this.eventsUnits.has(unit))
    // units not parsed yet are fetched together, in one read where they touch
    const fetched =
      unheld.length > 1
        ? events.read(unheld, signal).catch(() => undefined)
        : undefined
    const [coarseRows, fineRows] = await Promise.all(
      wanted.map(unit =>
        this.eventsUnits.get(unit, signal, async reading => {
          await fetched
          const [rows = []] = await events.read([unit], reading)
          try {
            return parseEventsUnit(rows, {
              refName: name,
              length,
              kind: unit.kind === 'fine' ? 'fine' : 'coarse',
              haplotypes: header.haplotypes.length,
            })
          } catch (error) {
            events.forget(unit)
            throw error
          }
        }),
      ),
    )
    return {
      length,
      cover: [...coarseRows!.cover],
      events: mergeEvents(coarseRows!.events, fineRows?.events ?? []),
    }
  }

  /**
   * What the events file's lines can be folded at, or undefined where the
   * WalkFile was given no events file or it has no lines. Throws
   * EventsPairingError where the events file was built from another walk file
   */
  getLinesHeader(opts: { signal?: AbortSignal } = {}) {
    return this.lines.header(opts.signal)
  }

  /**
   * A range's walks as runs to fold at `threshold` bp or more, read from the
   * lines of the events file (lineRuns.ts), which says how they differ from
   * getRunsForRange's. One request reads a sequence's lines whole, so every
   * later range of it, for any haplotypes, reads nothing while they are held.
   *
   * Throws a TypeError without a `threshold`, a RangeError for one under the
   * file's `floor`, a NoLinesError where there is no events file or it has no
   * lines, and an EventsPairingError where it was built from another walk file
   */
  async getLineRunsForRange(
    refName: string,
    start: number,
    end: number,
    opts: LineRunsForRangeOptions,
  ): Promise<LineRuns> {
    // a caller in plain JS can leave out `threshold`, or `opts` with it
    const { threshold } = (opts as LineRunsForRangeOptions | undefined) ?? {}
    if (typeof threshold !== 'number' || Number.isNaN(threshold)) {
      throw new TypeError(
        `getLineRunsForRange needs threshold, the bp its runs are folded at, and was given ${String(threshold)}`,
      )
    }
    checkRange(refName, start, end)
    const { context = WALK_CONTEXT, contained = false } = opts
    const header = await this.lines.header(opts.signal)
    if (header && threshold < header.floor) {
      throw new RangeError(
        `The events file's lines hold every change of ${header.floor.toLocaleString('en-US')} bp or more, so their runs can be folded at a threshold of ${header.floor} or more, not ${threshold}`,
      )
    }
    const sequence = await this.lines.read(refName, opts)
    return lineRuns(sequence, { start, end, context, contained, threshold })
  }

  private readonly eventsPaired = once(async () => {
    const events = this.events!
    const [[line = ''], walkDirectory] = await Promise.all([
      events.header(),
      this.container.directoryBytes(),
    ])
    checkPairing(line, walkDirectory)
  })

  /**
   * The compressed bytes a cut of the range reads when it keeps every walk
   * and expands none: its tiles, their blocks units, its departure blocks,
   * which this reads as the cut does, and the tiles named for their own
   * steps by its records within `attachBp` that leave or rejoin on the
   * window or its context. A cut that keeps fewer walks reads no more, and
   * one that expands walks no more but for their detail units
   */
  async getBytesForRange(
    refName: string,
    start: number,
    end: number,
    opts: BytesForRangeOptions = {},
  ) {
    const sequence = await this.resolve(refName, opts)
    return this.bytesFor(sequence.refName, { start, end }, opts)
  }

  private async bytesFor(
    refName: string,
    region: { start: number; end: number },
    opts: BytesForRangeOptions,
  ) {
    const {
      signal,
      context = WALK_CONTEXT,
      attachBp = ATTACH_BP,
      departureByteBudget = WALK_BUDGETS.departureByteBudget,
    } = opts
    checkRange(refName, region.start, region.end)
    const drawn = drawnSpan(region, context)
    const units = await this.getUnits(refName, { signal })
    const { tiles, departureBlocks } = windowUnits(units, drawn)
    checkDepartureBytes(departureBlocks, departureByteBudget)
    const tileNames = new Set(tiles.map(u => u.name))
    const { records, ownTiles } = departureRecords(
      (await this.container.read(departureBlocks, signal)).flat(),
      drawn,
      undefined,
    )
    const attachNames = new Set(
      records
        .filter(d => attachesOwnSteps(d, drawn, attachBp))
        .flatMap(d => ownTiles.get(d) ?? []),
    )
    const blocks = units.filter(
      u => u.kind === 'blocks' && tileNames.has(u.name),
    )
    const attached = units.filter(
      u =>
        u.kind === 'tile' &&
        u.length > 0 &&
        attachNames.has(Number(u.name)) &&
        !tileNames.has(u.name),
    )
    return (
      bytesOf(tiles) +
      bytesOf(blocks) +
      bytesOf(departureBlocks) +
      bytesOf(attached)
    )
  }

  // Every pass of the reference over the range, by start, from the ref rows
  // of the tiles there: a node the reference passes twice there comes twice
  async getReferenceNodes(
    refName: string,
    start: number,
    end: number,
    opts: { referenceSample?: string; signal?: AbortSignal } = {},
  ) {
    const sequence = await this.resolve(refName, opts)
    return this.referenceNodes(sequence.refName, { start, end }, opts)
  }

  private async referenceNodes(
    refName: string,
    region: { start: number; end: number },
    opts: { signal?: AbortSignal },
  ) {
    checkRange(refName, region.start, region.end)
    const tiles = (await this.getUnits(refName, opts)).filter(
      u => u.kind === 'tile' && overlaps(u, region),
    )
    const read = await this.container.read(tiles, opts.signal)
    return referenceNodes(read.flat().map(line => line.split('\t')))
      .filter(
        node =>
          node.refName === refName &&
          node.end > region.start &&
          node.start < region.end,
      )
      .sort((a, b) => a.start - b.start || a.end - b.end)
  }

  /**
   * The cut of the range: its graph, the nodes it keeps, each walk's
   * fragments and departures over it and the gaps between them, and
   * `tables()`, which makes the graph's tables of all of them
   */
  async getCutForRange(
    refName: string,
    start: number,
    end: number,
    opts: CutForRangeOptions = {},
  ) {
    const { haplotypes, ...rest } = opts
    const sequence = await this.resolve(refName, opts)
    return this.cut(
      sequence.refName,
      { start, end },
      {
        ...rest,
        keep:
          rest.keep ??
          (haplotypes ? walksKept(haplotypes, sequence.refName) : undefined),
      },
    )
  }

  private async cut(
    refName: string,
    region: { start: number; end: number },
    opts: WalkCutOptions,
    hooks: CutHooks = {},
  ) {
    return withTries(opts.signal, tries =>
      this.cutOnce(refName, region, opts, tries, hooks),
    )
  }

  // One try at the cut, reading in full the walks its choice takes as
  // `tries` sets
  private async cutOnce(
    refName: string,
    region: { start: number; end: number },
    opts: WalkCutOptions,
    tries: InFullTries,
    hooks: CutHooks,
  ) {
    const {
      signal,
      keep,
      context = WALK_CONTEXT,
      stepBudget = WALK_BUDGETS.stepBudget,
      byteBudget = WALK_BUDGETS.byteBudget,
      departureByteBudget = WALK_BUDGETS.departureByteBudget,
      attachBp = ATTACH_BP,
      links = 'walked',
      contained = false,
      nodeLimit = Infinity,
      placeholderLimit = Infinity,
      tableNodeLimit = Infinity,
      unabridgedNodeLimit = Infinity,
    } = opts
    checkRange(refName, region.start, region.end)
    const [header, units] = await Promise.all([
      this.getHeader({ signal }),
      this.getUnits(refName, { signal }),
    ])
    const { tile } = header
    const drawn = drawnSpan(region, context)
    const { tiles, departureBlocks } = windowUnits(units, drawn)
    let tileLines: string[][] = []
    const tallied = new Map<number, ReturnType<typeof tileSteps>>()
    const tallyOf = (k: number) => {
      const tally = tallied.has(k)
        ? tallied.get(k)
        : tileSteps(tileLines[k] ?? [], keep)
      tallied.set(k, tally)
      return tally
    }
    const asked = askedOf(opts.unabridged)
    const choice = new InFullChoice({
      asked: opts.unabridged,
      budgets: {
        stepBudget,
        byteBudget,
        readPerKept: READ_STEPS_PER_KEPT,
        inFullSteps: opts.unabridgedStepBudget,
      },
      fallback: WALK_BUDGETS,
      drawn,
      baseOf: () => inFullBase(tiles, tileLines, keep, tallyOf),
      tries,
    })
    const tileBytesTo = (end: number) =>
      bytesOf(tiles.filter(u => u.start < end + context))
    const checkBytes = (
      bytesTo: (end: number) => number,
      attaching = false,
    ) => {
      if (Number.isFinite(byteBudget)) {
        const tooLarge = byteBudgetError(
          bytesTo,
          byteBudget,
          region,
          tile,
          opts.budgetNames,
          attaching,
        )
        if (tooLarge) {
          throw tooLarge
        }
      }
    }
    checkBytes(tileBytesTo)
    checkDepartureBytes(departureBlocks, departureByteBudget)
    const reads = new AbortController()
    const stop = () => {
      reads.abort(signal?.reason)
    }
    signal?.throwIfAborted()
    signal?.addEventListener('abort', stop, { once: true })
    const rows: WalkRow[] = []
    // the rows of tiles fetched to attach, which give records their own steps
    // and nothing else
    const attachRows: WalkRow[] = []
    const graph = new WalkGraph(
      {
        refName,
        start: region.start,
        end: region.end,
        context,
        sequences: opts.sequences,
      },
      header.revisited,
    )
    // the name filters each tile was decoded under, by its offset
    const decodedBy = new Map<number, ((name: string) => boolean)[]>()
    const decodedFor = (unit: WalkUnit, name: string) =>
      decodedBy.get(unit.offset)?.some(took => took(name)) === true
    const surely = new Set<number>()
    const surelyPlaceholders =
      Number.isFinite(placeholderLimit) ||
      Number.isFinite(tableNodeLimit) ||
      Number.isFinite(unabridgedNodeLimit)
        ? new Set<number>()
        : undefined
    // the steps stated by the pieces chosen to read in full, those of them
    // decoded, and whether a detail unit is being decoded
    const inFullSteps = { chosen: 0, decoded: 0, decoding: false }
    // the limit on nodes and placeholders together, the lower one once the
    // try reads walks in full
    const heldLimit = () =>
      inFullSteps.chosen > 0
        ? Math.min(tableNodeLimit, unabridgedNodeLimit)
        : tableNodeLimit
    const surelyHeld = () => surely.size + (surelyPlaceholders?.size ?? 0)
    let overNodes: Kept | undefined
    const bounds = {
      contained,
      start: region.start - context,
      end: region.end + context,
    }
    const filtered = keep !== undefined
    const unitsOf = (kind: string) =>
      new Map(units.filter(u => u.kind === kind).map(u => [u.name, u]))
    const detailUnits = unitsOf('detail')
    const blocksUnits = unitsOf('blocks')
    // the units read past the window's tiles, each with the base a window
    // must reach to need it
    const extra: Needed[] = []
    const bytesWith = (more: Needed[]) => (end: number) =>
      tileBytesTo(end) +
      bytesOf(extra.filter(x => x.from < end + context).map(x => x.unit)) +
      bytesOf(more.filter(x => x.from < end + context).map(x => x.unit))
    // R of each tile decoded, by its name, and the blocks units read
    const tilePaths = new Map<string, { path: RefPath; rowStarts: number[] }>()
    const pieceEnds: PieceEnds[] = []
    const blocksRead = new Map<WalkUnit, string[]>()
    // the id of each run of a contig a placeholder stands for, by the walk's
    // name, the run's start and its end: -1 for the first run, then -2
    const placeholderIds = new Map<string, Map<number, Map<number, number>>>()
    let minted = 0
    const placeholderId = (name: string, start: number, end: number) => {
      const byStart =
        placeholderIds.get(name) ?? new Map<number, Map<number, number>>()
      placeholderIds.set(name, byStart)
      const byEnd = byStart.get(start) ?? new Map<number, number>()
      byStart.set(start, byEnd)
      const id = byEnd.get(end) ?? -(minted + 1)
      minted = Math.max(minted, -id)
      byEnd.set(end, id)
      return id
    }
    // the abridged rows decoded and not yet read from a blocks row or a
    // detail record
    let met: Met[] = []
    const refs = new Map<WalkUnit, ChunkRef>()
    // the drawn stretch, as far as the reference's passes over it reach
    const over = { ...drawn }
    const ownRecords = new Map<string, WalkDeparture[]>()
    const checkNodes = (
      chunk: { nodes: Map<number, unknown>; rows: WalkRow[] },
      readTo: number,
    ) => {
      const tableLimit = heldLimit()
      if (
        Number.isFinite(nodeLimit) ||
        Number.isFinite(placeholderLimit) ||
        Number.isFinite(tableLimit)
      ) {
        surelyKept(chunk, graph.nodes, bounds, surely, surelyPlaceholders)
        if (
          surely.size > nodeLimit ||
          (surelyPlaceholders?.size ?? 0) > placeholderLimit ||
          surelyHeld() > tableLimit
        ) {
          surely.clear()
          surelyPlaceholders?.clear()
          surelyKept(
            { nodes: graph.nodes, rows },
            graph.nodes,
            bounds,
            surely,
            surelyPlaceholders,
          )
        }
        const tooMany =
          keptNodesError(surely.size, nodeLimit, region, filtered, readTo) ??
          keptNodesError(
            surelyPlaceholders?.size ?? 0,
            placeholderLimit,
            region,
            filtered,
            readTo,
          ) ??
          keptNodesError(surelyHeld(), tableLimit, region, filtered, readTo)
        if (tooMany) {
          overNodes = {
            ...(surely.size > nodeLimit
              ? { nodes: surely.size, nodeLimit }
              : surelyHeld() > tableLimit
                ? { nodes: surelyHeld(), nodeLimit: tableLimit }
                : {}),
            counted: { nodes: surely.size, held: surelyHeld() },
          }
          throw tooMany
        }
      }
    }
    // links as pairs of handles, each written the one way round
    const addLinks = (pairs: number[]) => {
      if (links !== 'none') {
        for (let k = 0; k < pairs.length; k += 2) {
          const [a, b] = canonicalLink(pairs[k]!, pairs[k + 1]!)
          graph.addLinkEnds(a, b)
        }
      }
    }
    const placeNodes = (nodes: Map<number, PlacedNode>) => {
      for (const [id, node] of nodes) {
        graph.placeNode(id, node)
      }
    }
    const place = (tileCut: DecodedChunk, readTo: number) => {
      placeNodes(tileCut.nodes)
      for (const { id, ...node } of tileCut.revisits) {
        graph.placeNode(id, node)
      }
      graph.addSequences(tileCut.sequences)
      checkNodes(tileCut, readTo)
    }
    // a tile is decoded into `into`, with its nodes and the links between
    // pieces, for the names `only` takes that no earlier decode of it took,
    // and a cut over its node limit stops there
    const decode = (
      unit: WalkUnit,
      lines: string[],
      into: WalkRow[],
      from: number,
      only?: (name: string) => boolean,
    ) => {
      const wanted = only ?? keep ?? (() => true)
      const earlier = decodedBy.get(unit.offset) ?? []
      decodedBy.set(unit.offset, [...earlier, wanted])
      const tileRows = lines.map(line => line.split('\t'))
      const tileCut = decodeChunk(
        tileRows,
        Number(unit.name),
        name => wanted(name) && !earlier.some(took => took(name)),
        opts.sequences,
      )
      const { path } = tileCut
      if (links === 'between' && !tilePaths.has(unit.name)) {
        const taken = tileLinks(tileRows, path)
        tilePaths.set(unit.name, { path, rowStarts: taken.rowStarts })
        addLinks(taken.links)
        for (const ends of taken.ends) {
          pieceEnds.push(ends)
        }
      }
      const hull = into === rows ? path.hull(drawn) : undefined
      over.start = Math.min(over.start, hull?.start ?? over.start)
      over.end = Math.max(over.end, hull?.end ?? over.end)
      for (const row of tileCut.rows) {
        into.push(row)
      }
      for (const piece of tileCut.abridged) {
        met.push({ unit, piece, path, tileRows, into, from })
      }
      place(tileCut, unit.end)
    }
    const readDetails = (run: Detail[]) =>
      readDetailUnits(
        this.container,
        run.map(detail => ({ unit: detail.unit, names: [detail.piece.name] })),
        reads.signal,
      )
    const tooLarge = (error: RegionTooLargeError, kept?: Kept) => {
      if (inFullSteps.chosen > 0) {
        choice.overflowed({
          ...kept,
          decoded: inFullSteps.decoding
            ? inFullSteps.decoded / inFullSteps.chosen
            : undefined,
        })
      }
      return inFullSteps.chosen > 0 ? new TooLargeInFull(error) : error
    }
    const decodeDetail = (
      { unit, ref, piece, into, pieces, steps }: Detail,
      held: string[][],
    ) => {
      inFullSteps.decoding = true
      const tileCut = decodeChunk(
        held,
        piece.chunkStart,
        name => name === piece.name,
        opts.sequences,
        ref,
      )
      const taken = tileCut.rows.filter(row => pieces.has(keyOf(row)))
      if (taken.length !== pieces.size) {
        throw new WalkFormatError(
          `${refName}'s detail unit ${unit.name} holds walk rows for ${taken.length} of the ${pieces.size} pieces of ${piece.name} that the cut reads from it`,
        )
      }
      for (const row of taken) {
        const { bp } = row.steps
        const rowBp = bp?.reduce((sum, stepBp) => sum + stepBp, 0)
        const hapBp = pieces.get(keyOf(row))
        if (bp?.every(stepBp => stepBp >= 0) === true && rowBp !== hapBp) {
          throw new WalkFormatError(
            `${refName}'s detail unit ${unit.name} holds ${rowBp} bp of steps for piece ${row.piece} of ${row.name}, and its abridged row states a hapBp of ${hapBp}`,
          )
        }
        into.push(row)
      }
      place({ ...tileCut, rows: taken }, piece.chunkStart + tile)
      inFullSteps.decoded += steps
      inFullSteps.decoding = false
    }
    const onDrawn = (span: { start: number; end: number }) =>
      span.start < over.end && span.end > over.start
    // the lines `held` names a piece of, each with its pieces among `held`
    // and the rows decoded, in piece order
    const linesOf = <T>(
      held: (LinePiece<T> & { name: string; fragStart: number })[],
    ) => {
      const lines = new Map<string, LinePiece<T>[]>()
      for (const { name, fragStart, ...piece } of held) {
        const key = `${name}\t${fragStart}`
        const line = lines.get(key) ?? []
        lines.set(key, line)
        line.push(piece)
      }
      for (const row of rows) {
        lines.get(`${row.name}\t${row.fragStart}`)?.push({
          piece: row.piece,
          on:
            row.span === undefined ||
            onDrawn({ start: row.span[0], end: row.span[1] }),
        })
      }
      return [...lines.values()].map(line =>
        line.sort((a, b) => a.piece - b.piece),
      )
    }
    const bySpan = <T extends Met>(item: T) => {
      const { name, fragStart, piece, span } = item.piece
      return { name, fragStart, piece, on: onDrawn(span), item }
    }
    // each built piece's blocks to build whole: those from the first block
    // over the drawn stretch to the last, of the pieces that join it
    const coresOf = (pieces: Read[], others: Met[]) => {
      const cores = new Map<Read, [number, number]>()
      for (const { item, first, last } of betweenDrawn(
        linesOf([
          ...pieces.map(read => ({ ...bySpan(read), on: read.on.first >= 0 })),
          ...others.map(other => ({ ...bySpan(other), item: undefined })),
        ]),
      )) {
        cores.set(item, [
          first ? item.on.first : 0,
          last ? item.on.last : item.blocks.begins.length - 1,
        ])
      }
      return cores
    }
    const inFullPiece = (item: Met, attaching: boolean): InFullPiece => ({
      name: item.piece.name,
      steps: item.piece.abridged.steps,
      detail: detailUnits.get(item.piece.abridged.detail.name),
      tile: attaching ? undefined : item.unit,
    })
    const ownRunsOf = (piece: AbridgedPiece) =>
      (ownRecords.get(piece.name) ?? []).flatMap(d => {
        const stretch = ownStretch(piece, d)
        return stretch
          ? [
              {
                ...stretch,
                attached: attachesOwnSteps(d, drawn, attachBp),
                pos: stretch.trailing ? d.leavePos : d.rejoinPos,
                reversed: stretch.trailing ? d.leaveReversed : d.rejoinReversed,
                key: stretch.trailing
                  ? edgeKey(d.name, d.leavePos, d.leaveReversed, d.hapStart)
                  : edgeKey(
                      d.name,
                      d.rejoinPos,
                      d.rejoinReversed,
                      d.hapStart + d.ownBp,
                    ),
              },
            ]
          : []
      })
    const readBlocks = async (wanted: Needed[]) => {
      const unread = wanted.filter(w => !blocksRead.has(w.unit))
      const fetched = await this.container.read(
        unread.map(w => w.unit),
        reads.signal,
      )
      unread.forEach((w, k) => {
        extra.push(w)
        blocksRead.set(w.unit, fetched[k]!)
      })
    }
    const blocksOf = async (items: Met[], attaching: boolean) => {
      const tilesMet = new Map<WalkUnit, number>()
      for (const { unit, from } of items) {
        tilesMet.set(unit, Math.min(tilesMet.get(unit) ?? from, from))
      }
      const wanted = [...tilesMet].map(([tileUnit, from]) => {
        const unit = blocksUnits.get(tileUnit.name)
        if (!unit) {
          throw new WalkFormatError(
            `${refName}'s unit table lists no blocks unit ${tileUnit.name}, which the abridged rows of that tile need`,
          )
        }
        return { unit, from }
      })
      const unread = wanted.filter(w => !blocksRead.has(w.unit))
      if (unread.length > 0) {
        checkBytes(bytesWith(unread), attaching)
      }
      await readBlocks(unread)
      const listed = new Map<WalkUnit, Map<string, string[]>>()
      for (const [k, tileUnit] of [...tilesMet.keys()].entries()) {
        const byPiece = new Map<string, string[]>()
        for (const line of blocksRead.get(wanted[k]!.unit)!) {
          const cols = line.split('\t')
          byPiece.set(
            pieceKey(cols[4] ?? '', cols[5] ?? '', cols[6] ?? ''),
            cols,
          )
        }
        listed.set(tileUnit, byPiece)
      }
      return new Map(
        items.map(item => {
          const { name, piece, hapBp } = item.piece
          const cols = listed.get(item.unit)?.get(keyOf(item.piece))
          if (!cols) {
            throw new WalkFormatError(
              `${refName}'s blocks unit ${item.unit.name} holds no row for piece ${piece} of ${name}, which its tile abridges`,
            )
          }
          const blocks = parseBlocks(cols)
          const listBp = blocks.before + blocks.bp + blocks.after
          if (listBp !== hapBp) {
            throw new WalkFormatError(
              `${refName}'s blocks row of ${name}, piece ${piece} in tile ${item.unit.name}, adds up to ${listBp} bp, and its abridged row states a hapBp of ${hapBp}`,
            )
          }
          return [item, { ...item, blocks, on: blocksOver(blocks, over) }]
        }),
      )
    }
    const detailOf = (item: Met) => {
      const { name } = item.piece.abridged.detail
      const unit = detailUnits.get(name)
      if (!unit) {
        throw new WalkFormatError(
          `${refName}'s unit table lists no detail unit ${name}, which an abridged row of ${item.piece.name} names`,
        )
      }
      const ref = refs.get(item.unit) ?? chunkRef(item.tileRows)
      refs.set(item.unit, ref)
      return {
        unit,
        ref,
        piece: item.piece,
        into: item.into,
        pieces: new Map<string, number>(),
        steps: 0,
      }
    }
    // The cut builds the pieces whose span lies over the drawn stretch, those
    // between two such pieces of a line, those holding the own steps of a
    // record it attaches and, contained with context, those whose own
    // steps the context reaches before a piece over the drawn stretch: an
    // expanded walk's from its detail unit, any other from its tile's blocks
    // unit. Of a tile fetched to attach it builds the pieces holding those
    // own steps, an unexpanded one from its abridged row and the record. Any
    // other piece of a window's tile is its bp
    const resolve = async (attaching: boolean) => {
      const batch = met
      met = []
      const lines = attaching ? [] : linesOf(batch.map(bySpan))
      const drawnPieces = new Set(betweenDrawn(lines).map(held => held.item))
      const reached = new Set(
        contained && context > 0 && !attaching ? beforeDrawn(lines) : [],
      )
      const ownRuns = new Map(batch.map(item => [item, ownRunsOf(item.piece)]))
      const built = batch.filter(item => {
        const runs = ownRuns.get(item) ?? []
        return (
          drawnPieces.has(item) ||
          runs.some(run => run.attached) ||
          (reached.has(item) && runs.some(run => run.trailing))
        )
      })
      if (
        !attaching &&
        asked !== 'none' &&
        !tries.noneFit &&
        Number.isFinite(unabridgedNodeLimit)
      ) {
        const held = new Set<number>()
        const heldPlaceholders = new Set<number>()
        surelyKept(
          { nodes: graph.nodes, rows },
          graph.nodes,
          bounds,
          held,
          heldPlaceholders,
        )
        let placeholders = heldPlaceholders.size
        for (const { blocks } of (await blocksOf(built, false)).values()) {
          placeholders += blocksPlaceholders(blocks, drawn)
        }
        tries.hollowCounted = {
          nodes: held.size,
          held: held.size + placeholders,
        }
        tries.noneFit = held.size + heldPlaceholders.size > unabridgedNodeLimit
      }
      const reading = choice.choose(
        built.map(item => inFullPiece(item, attaching)),
      )
      const expanding = (item: Met) => reading.has(item.piece.name)
      const inFull = built.filter(expanding)
      const details = new Map<string, Detail>()
      for (const item of inFull) {
        const { name } = item.piece.abridged.detail
        const detail = details.get(name) ?? detailOf(item)
        details.set(name, detail)
        detail.pieces.set(keyOf(item.piece), item.piece.hapBp)
        detail.steps += item.piece.abridged.steps
        inFullSteps.chosen += item.piece.abridged.steps
      }
      const builtSet = new Set(built)
      const blocks = await blocksOf(
        attaching
          ? []
          : batch.filter(
              item =>
                !expanding(item) && (asked === 'none' || builtSet.has(item)),
            ),
        attaching,
      )
      const fromBlocks = built.flatMap(item => {
        const read = blocks.get(item)
        return read ? [{ read, runs: ownRuns.get(item) ?? [] }] : []
      })
      const cores = coresOf(
        fromBlocks.map(({ read }) => read),
        inFull,
      )
      const wanted = [...details.values()]
      const held = new Map<Detail, string[]>()
      const progress: { decoded: number; decoding?: Detail } = { decoded: 0 }
      try {
        await readInOrder(
          touchingRuns(wanted, DETAIL_READ_BYTES),
          DETAIL_READS,
          reads.signal,
          readDetails,
          (run, fetched) => {
            run.forEach((detail, k) => held.set(detail, fetched[k] ?? []))
            for (
              let detail = wanted[progress.decoded];
              detail && held.has(detail);
              detail = wanted[progress.decoded]
            ) {
              progress.decoding = detail
              progress.decoded++
              decodeDetail(detail, split(held.get(detail) ?? []))
              held.delete(detail)
              progress.decoding = undefined
            }
          },
        )
      } catch (error) {
        throw error instanceof RegionTooLargeError ||
          error instanceof DetailUnread ||
          reads.signal.aborted
          ? error
          : new DetailUnread(
              (progress.decoding
                ? [progress.decoding]
                : wanted.slice(progress.decoded)
              ).map(detail => detail.piece.name),
              error,
            )
      }
      const starts = attaching ? pieceStarts(attachRows) : pieceStarts(rows)
      for (const { piece } of batch) {
        starts.set(keyOf(piece), piece.hapOffset)
      }
      for (const { piece, unit } of batch) {
        const next = starts.get(
          pieceKey(piece.name, piece.fragStart, piece.piece + 1),
        )
        const pieceEnd = piece.hapOffset + piece.hapBp
        if (next !== undefined && next !== pieceEnd) {
          throw new WalkFormatError(
            `${refName}'s abridged row of ${piece.name}, piece ${piece.piece} in tile ${unit.name}, ends at ${pieceEnd} on its contig, and the line's next piece starts at ${next}`,
          )
        }
      }
      for (const { read, runs } of fromBlocks) {
        const { piece } = read
        for (const run of runs) {
          const listed = run.trailing ? read.blocks.after : read.blocks.before
          if (listed !== run.end - run.start) {
            throw new WalkFormatError(
              `${refName}'s blocks row of ${piece.name}, piece ${piece.piece} in tile ${read.unit.name}, ${run.trailing ? 'ends' : 'starts'} with ${listed} bp off the reference, and a departure record's own steps there are ${run.end - run.start} bp by its abridged row`,
            )
          }
        }
        const made = unloadedRow(
          piece,
          read.blocks,
          read.path,
          over,
          cores.get(read),
          (start, end) => placeholderId(piece.name, start, end),
        )
        read.into.push(made.row)
        placeNodes(made.nodes)
        checkNodes({ nodes: made.nodes, rows: [made.row] }, read.unit.end)
      }
      const unbuilt = new Set(batch)
      for (const item of built) {
        unbuilt.delete(item)
        if (attaching && !expanding(item)) {
          const { piece } = item
          const made = ownRunsRow(
            piece,
            (ownRuns.get(item) ?? []).filter(run => run.attached),
            item.path,
            (start, end) => placeholderId(piece.name, start, end),
          )
          item.into.push(made.row)
          placeNodes(made.nodes)
        }
      }
      for (const item of attaching ? [] : unbuilt) {
        item.into.push(bpRow(item.piece))
      }
    }
    // whether `more` read with the units read so far passes the byte budget
    const overBytes = (more: Needed[], attach: boolean) =>
      Number.isFinite(byteBudget) &&
      byteBudgetError(
        bytesWith(more),
        byteBudget,
        region,
        tile,
        opts.budgetNames,
        attach,
      ) !== undefined
    // Whether none of the refusals a cut makes before keptStepsError can
    // come, from its tiles' lines and records before any is decoded: a row
    // its decode refuses; its node limit, which no more nodes than the
    // tiles' ref rows and routes name can reach where no detail record or
    // attach fetch brings more; its placeholder limit, which nothing reaches
    // where no tile abridges a walk it keeps unexpanded and no attach fetch
    // comes; the byte budget, over the blocks units it reads and every tile
    // it can fetch to attach; and the read budget, over the most its rows
    // and pieces can hold
    const noEarlierRefusal = (
      read: string[][],
      all: ReturnType<typeof tileSteps>[],
      records: WalkDeparture[],
      ownTiles: Map<WalkDeparture, number[]>,
    ) => {
      const blocks = tiles
        .filter((_, k) => all[k]?.blocks === true)
        .map(unit => ({ unit: blocksUnits.get(unit.name), from: unit.start }))
      const unread = blocks.flatMap(({ unit, from }) =>
        unit && !blocksRead.has(unit) ? [{ unit, from }] : [],
      )
      const attaching = new Map<WalkUnit, number>()
      const decoded = new Set(tiles.map(unit => unit.offset))
      const tilesNamed = new Map<number, WalkUnit[]>()
      for (const unit of units) {
        if (unit.kind === 'tile' && unit.length > 0) {
          const start = Number(unit.name)
          tilesNamed.set(start, [...(tilesNamed.get(start) ?? []), unit])
        }
      }
      for (const d of records) {
        if (attachesOwnSteps(d, bounds, attachBp)) {
          const from = Math.min(
            d.leavePos,
            d.rejoinPos,
            region.end + context - 1,
          )
          for (const start of ownTiles.get(d) ?? []) {
            for (const unit of tilesNamed.get(start) ?? []) {
              if (!decoded.has(unit.offset)) {
                attaching.set(unit, Math.min(attaching.get(unit) ?? from, from))
              }
            }
          }
        }
      }
      const fetching = [...attaching].map(([unit, from]) => ({ unit, from }))
      const nodesFit = () =>
        (!Number.isFinite(nodeLimit) && !Number.isFinite(tableNodeLimit)) ||
        (fetching.length === 0 &&
          read
            .slice(0, tiles.length)
            .reduce((ids, lines) => tileNodeIds(lines, ids), new Set<number>())
            .size <= Math.min(nodeLimit, tableNodeLimit))
      const placeholdersFit =
        (!Number.isFinite(placeholderLimit) &&
          !Number.isFinite(tableNodeLimit)) ||
        (fetching.length === 0 && all.every(t => t?.blocks === false))
      const held = all.reduce(
        (sum, t) => ({
          n: sum.n + (t?.n ?? 0),
          interior: sum.interior + (t?.interior ?? 0),
        }),
        { n: 0, interior: 0 },
      )
      return (
        all.every(t => t !== undefined) &&
        blocks.every(({ unit }) => unit !== undefined) &&
        readSteps(held) <= stepBudget * READ_STEPS_PER_KEPT &&
        !(unread.length > 0 && overBytes(unread, false)) &&
        !(fetching.length > 0 && overBytes([...unread, ...fetching], true)) &&
        placeholdersFit &&
        nodesFit()
      )
    }
    // keptStepsError's notice, given before any tile is decoded where the
    // steps the cut surely keeps pass the step budget and no earlier refusal
    // can come, so the finished cut would throw it. The count is the rows'
    // (tileSteps in walkChunk.ts) of the tiles strictly inside the drawn
    // stretch; where that fits and the steps the tiles' abridged rows state
    // could take it over, the cut reads the blocks units it would read
    // anyway and adds what it builds of each abridged piece on the drawn
    // stretch (blocksSteps), in any tile of the window. Where no notice comes
    // here, the cut goes on to choose the walks it reads in full. The counts
    // are those of a cut with no walk in full, which keeps no more steps than
    // one that reads any
    const earlyRefusal = async (
      read: string[][],
      records: WalkDeparture[],
      ownTiles: Map<WalkDeparture, number[]>,
    ) => {
      const counted = tiles.map((unit, k) =>
        unit.start > drawn.start && unit.end < drawn.end ? tallyOf(k) : 'edge',
      )
      const rowSteps = counted.map(tally =>
        tally === 'edge' ? undefined : tally?.kept,
      )
      const kept = rowSteps.reduce<number>((sum, n) => sum + (n ?? 0), 0)
      const all = () => tiles.map((_, k) => tallyOf(k))
      // an edge tile's `steps` are those of its abridged pieces on the drawn
      // stretch, and `whole` what its rows keep where the cut draws all of it
      const refusal = (
        steps: (number | undefined)[],
        whole: (number | undefined)[] = [],
      ) =>
        surelyKeptError(
          tiles.map((unit, k) => {
            const { start, end, share } = drawnPart(unit, drawn)
            const count = steps[k]
            return count === undefined
              ? unit
              : counted[k] === 'edge'
                ? {
                    start,
                    end,
                    steps: count,
                    likely: count + (whole[k] ?? 0) * share,
                  }
                : { ...unit, steps: count }
          }),
          stepBudget,
          region,
          context,
          filtered,
        )
      const fromBlocks = async () => {
        const tallies = all()
        const abridging = tiles.flatMap((windowTile, k) => {
          const unit = blocksUnits.get(windowTile.name)
          return tallies[k]?.blocks === true && unit
            ? [{ unit, from: windowTile.start, k }]
            : []
        })
        const builtOf = async () => {
          await readBlocks(abridging)
          return abridging.map(({ unit, k }) =>
            blocksSteps(read[k]!, blocksRead.get(unit) ?? [], bounds, keep),
          )
        }
        const built = noEarlierRefusal(read, tallies, records, ownTiles)
          ? await builtOf()
          : undefined
        const steps = [...rowSteps]
        abridging.forEach(({ k }, i) => {
          steps[k] = (steps[k] ?? 0) + (built?.[i] ?? 0)
        })
        return built?.every(n => n !== undefined) === true
          ? refusal(
              steps,
              tallies.map(tally => tally?.kept),
            )
          : undefined
      }
      const statedSteps = tiles.reduce(
        (sum, _, k) => sum + statedAbridgedSteps(read[k]!, keep),
        0,
      )
      const likelyInFull = () =>
        tiles.reduce(
          (sum, unit, k) =>
            sum +
            ((tallyOf(k)?.kept ?? 0) + statedAbridgedSteps(read[k]!, keep)) *
              drawnPart(unit, drawn).share,
          0,
        )
      return kept > stepBudget
        ? noEarlierRefusal(read, all(), records, ownTiles)
          ? refusal(rowSteps)
          : undefined
        : kept + statedSteps > stepBudget &&
            (asked === 'none' || likelyInFull() > stepBudget)
          ? fromBlocks()
          : undefined
    }
    let cut: ReturnType<typeof walkCut>
    try {
      const jumps =
        links === 'between'
          ? tiles.flatMap(windowTile => {
              const unit = blocksUnits.get(windowTile.name)
              return unit ? [{ unit, from: windowTile.start, windowTile }] : []
            })
          : []
      checkBytes(bytesWith(jumps))
      const read = await this.container.read(
        [...tiles, ...departureBlocks, ...jumps.map(x => x.unit)],
        reads.signal,
      )
      hooks.fetched?.()
      const tilesAndRecords = tiles.length + departureBlocks.length
      tileLines = read.slice(0, tiles.length)
      jumps.forEach((x, k) => {
        extra.push(x)
        blocksRead.set(x.unit, read[tilesAndRecords + k]!)
      })
      const { records, ownTiles } = departureRecords(
        read.slice(tiles.length, tilesAndRecords).flat(),
        drawn,
        keep,
      )
      for (const d of records) {
        if (d.ownBp > 0) {
          const held = ownRecords.get(d.name) ?? []
          ownRecords.set(d.name, held)
          held.push(d)
        }
      }
      const early = Number.isFinite(stepBudget)
        ? await earlyRefusal(read, records, ownTiles)
        : undefined
      if (early) {
        throw early
      }
      tiles.forEach((unit, k) => {
        decode(unit, read[k]!, rows, unit.start)
      })
      for (const { unit, windowTile } of jumps) {
        const { path, rowStarts } = tilePaths.get(windowTile.name)!
        for (const line of blocksRead.get(unit)!) {
          const piece = blockLinks(line.split('\t'), path, rowStarts)
          addLinks(piece.links)
          pieceEnds.push(piece.ends)
        }
      }
      await resolve(false)
      const tooManyRead = stepBudgetError(
        rows,
        stepBudget,
        READ_STEPS_PER_KEPT,
        region,
        tile,
        filtered,
        opts.budgetNames,
      )
      if (tooManyRead) {
        throw tooManyRead
      }
      const joined = joinPieces(rows)
      const cutOptions = {
        contained,
        context,
        attachBp,
        squeeze: squeezer(header.holes, refName),
        drawn: bounds,
        placeholder: placeholderId,
        links: links !== 'none',
      }
      // the tiles holding own steps the read lacks, the walks wanting each,
      // and where on R the first record wanting it starts
      const fetches = new Map<WalkUnit, { names: Set<string>; from: number }>()
      const tilesOwning = attachTiles(units)
      for (const departure of unattachedRecords(
        joined,
        graph.nodes,
        records,
        cutOptions,
      )) {
        const { name } = departure
        const from = Math.min(
          departure.leavePos,
          departure.rejoinPos,
          region.end + context - 1,
        )
        for (const unit of tilesOwning(ownTiles.get(departure) ?? [])) {
          if (!decodedFor(unit, name)) {
            const wanting = fetches.get(unit)
            fetches.set(unit, {
              names: (wanting?.names ?? new Set()).add(name),
              from: Math.min(wanting?.from ?? from, from),
            })
          }
        }
      }
      if (fetches.size > 0) {
        const fetching = [...fetches].map(([unit, { from }]) => ({
          unit,
          from,
        }))
        checkBytes(bytesWith(fetching), true)
        const fetched = await this.container.read(
          [...fetches.keys()],
          reads.signal,
        )
        for (const [k, [unit, { names, from }]] of [...fetches].entries()) {
          extra.push(fetching[k]!)
          decode(unit, fetched[k]!, attachRows, from, name => names.has(name))
        }
        await resolve(true)
      }
      cut = walkCut(joined, graph.nodes, refName, records, {
        ...cutOptions,
        attach: joinPieces(attachRows),
      })
    } catch (error) {
      reads.abort()
      throw error instanceof RegionTooLargeError
        ? tooLarge(error, overNodes)
        : error
    } finally {
      signal?.removeEventListener('abort', stop)
    }
    const nodes = keptNodes(cut.kept)
    const tableLimit = heldLimit()
    const placeholders = cut.kept.size - nodes
    const tooMany =
      keptStepsError(
        cut.fragments,
        cut.departures,
        stepBudget,
        region,
        filtered,
      ) ??
      keptNodesError(nodes, nodeLimit, region, filtered) ??
      keptNodesError(placeholders, placeholderLimit, region, filtered) ??
      keptNodesError(cut.kept.size, tableLimit, region, filtered)
    if (tooMany) {
      const read = choice.reading
      const stepsOf = (walks: { name: string; ids?: Int32Array }[]) =>
        walks.reduce(
          (sum, walk) => ({
            all: sum.all + (walk.ids?.length ?? 0),
            inFull:
              sum.inFull + (read.has(walk.name) ? (walk.ids?.length ?? 0) : 0),
          }),
          { all: 0, inFull: 0 },
        )
      const steps = stepsOf([
        ...cut.fragments,
        ...cut.departures.map(d => ({ name: d.name, ids: d.steps?.ids })),
      ])
      const ratio = Math.max(
        steps.all / stepBudget,
        nodes / nodeLimit,
        cut.kept.size / tableLimit,
      )
      throw tooLarge(tooMany, {
        over: ratio,
        kept: steps.all,
        counted: { nodes, held: cut.kept.size },
        ...(read.size > 0
          ? { placed: placedSteps(cut.fragments, cut.departures, drawn) }
          : {}),
        ...(nodes > nodeLimit
          ? { nodes, nodeLimit }
          : cut.kept.size > tableLimit
            ? { nodes: cut.kept.size, nodeLimit: tableLimit }
            : {}),
        ...(steps.all / stepBudget >= ratio
          ? { inFull: steps.inFull, limit: stepBudget }
          : {}),
      })
    }
    addLinks(cut.links)
    addLinks(piecesJoined(pieceEnds))
    choice.kept(
      { nodes, held: cut.kept.size },
      {
        nodes: nodeLimit,
        held: Math.min(tableNodeLimit, unabridgedNodeLimit),
      },
    )
    const { kept, fragments, departures } = cut
    const abridged = choice.result(
      placeholders === 0 ? [] : hollowWalks(fragments, departures, graph.nodes),
      [...fragments, ...departures]
        .map(walk => walk.name)
        .filter(name => name !== refName),
      { refName, ...region, context, contained, attachBp },
      () => placedSteps(fragments, departures, drawn),
    )
    return {
      refName,
      abridged,
      graph,
      kept,
      fragments,
      departures,
      get gaps() {
        return cut.gapsOf()
      },
      placeholders,
      tables: () => graph.tables(kept, fragments, departures, cut.gapsOf()),
    }
  }

  /**
   * How many of the file's haplotypes step each node and link over the range,
   * and how often, read as a cut that keeps every walk reads, with the same
   * `context`, `contained`, `attachBp`, budgets and `unabridged`, which
   * chooses the walks read in full as a cut with no node limit does before it
   * reads any. It counts each
   * piece the cut builds whole, and each piece holding the own steps of a
   * record the cut attaches, while it decodes the rows, keeping no step and
   * building no graph. Every count states why it may fall short, or that it
   * is exact (docs/counts.md)
   */
  async getCountsForRange(
    refName: string,
    start: number,
    end: number,
    opts: CountsForRangeOptions = {},
  ) {
    const sequence = await this.resolve(refName, opts)
    return withTries(opts.signal, tries =>
      this.counts(sequence.refName, { start, end }, opts, tries),
    )
  }

  private async counts(
    refName: string,
    region: { start: number; end: number },
    opts: WalkCountOptions,
    tries: InFullTries,
  ) {
    const {
      signal,
      context = WALK_CONTEXT,
      contained = false,
      stepBudget = WALK_BUDGETS.stepBudget,
      byteBudget = WALK_BUDGETS.byteBudget,
      departureByteBudget = WALK_BUDGETS.departureByteBudget,
      attachBp = ATTACH_BP,
    } = opts
    const asked = askedOf(opts.unabridged)
    checkRange(refName, region.start, region.end)
    checkSameAs(opts.unabridged, {
      refName,
      ...region,
      context,
      contained,
      attachBp,
    })
    const [header, units, sequences] = await Promise.all([
      this.getHeader({ signal }),
      this.getUnits(refName, { signal }),
      this.getReferenceSequences({ signal }),
    ])
    const drawn = drawnSpan(region, context)
    const { tiles, departureBlocks } = windowUnits(units, drawn)
    const unitsOf = (kind: string) =>
      new Map(units.filter(u => u.kind === kind).map(u => [u.name, u]))
    const blocksUnits = unitsOf('blocks')
    const detailUnits = unitsOf('detail')
    const extra: Needed[] = []
    const checkBytes = (more: Needed[], attaching = false) => {
      const bytesTo = (end: number) =>
        bytesOf(tiles.filter(u => u.start < end + context)) +
        bytesOf(extra.filter(x => x.from < end + context).map(x => x.unit)) +
        bytesOf(more.filter(x => x.from < end + context).map(x => x.unit))
      const tooLarge = Number.isFinite(byteBudget)
        ? countBytesError(
            bytesTo,
            byteBudget,
            region,
            header.tile,
            opts.budgetNames,
            attaching,
          )
        : undefined
      if (tooLarge) {
        throw tooLarge
      }
      for (const x of more) {
        extra.push(x)
      }
    }
    const blocksOf = (tileUnits: WalkUnit[]) =>
      tileUnits.flatMap(tileUnit => {
        const unit = blocksUnits.get(tileUnit.name)
        return unit ? [{ unit, from: tileUnit.start }] : []
      })
    const prefetched = asked === 'none' ? blocksOf(tiles) : []
    checkBytes(prefetched)
    checkDepartureBytes(departureBlocks, departureByteBudget)
    const read = await this.container.read(
      [...tiles, ...departureBlocks, ...prefetched.map(x => x.unit)],
      signal,
    )
    const { records, ownTiles } = departureRecords(
      read.slice(tiles.length, tiles.length + departureBlocks.length).flat(),
      drawn,
      undefined,
    )
    const listed = new Map(
      prefetched.map((x, k) => [
        x.unit,
        read[tiles.length + departureBlocks.length + k]!,
      ]),
    )
    const tally = new WalkTally(
      [
        ...new Set([
          ...sequences.map(panSNHaplotypeOrSample),
          ...header.haplotypes,
        ]),
      ],
      header.revisited === 0,
    )
    const parsed = tiles.map((unit, k) =>
      tally.tile(split(read[k]!), Number(unit.name), true),
    )
    const over = { ...drawn }
    for (const unit of parsed) {
      const hull = unit.r.path.hull(drawn)
      over.start = Math.min(over.start, hull?.start ?? over.start)
      over.end = Math.max(over.end, hull?.end ?? over.end)
    }
    for (const unit of parsed) {
      tally.placeReference(unit, over)
    }
    const onOver = (span: { start: number; end: number }) =>
      span.start < over.end && span.end > over.start
    const attached = records.filter(d => attachesOwnSteps(d, drawn, attachBp))
    const ownOf = new Map<string, WalkDeparture[]>()
    for (const d of attached) {
      const held = ownOf.get(d.name) ?? []
      ownOf.set(d.name, held)
      held.push(d)
    }
    const holdsOwn = (name: string, start: number, end: number) =>
      (ownOf.get(name) ?? []).some(
        d => start < d.hapStart + d.ownBp && end > d.hapStart,
      )
    const pieces: CountPiece[] = parsed.flatMap((unit, k) => [
      ...unit.walks.map(walk => ({ unit, tile: tiles[k]!, walk })),
      ...unit.abridged.map(moved => ({ unit, tile: tiles[k]!, moved })),
    ])
    const lines = new Map<string, LinePiece<CountPiece>[]>()
    for (const item of pieces) {
      const { name, fragStart, piece, span } = item.walk ?? item.moved
      const key = pieceKey(name, fragStart, '')
      const line = lines.get(key) ?? []
      lines.set(key, line)
      line.push({ piece, on: onOver(span), item })
    }
    const inOrder = [...lines.values()].map(line =>
      line.sort((a, b) => a.piece - b.piece),
    )
    const chosen = new Set(betweenDrawn(inOrder).map(held => held.item))
    for (const item of contained && context > 0 ? beforeDrawn(inOrder) : []) {
      chosen.add(item)
    }
    for (const item of pieces) {
      const { name, hapOffset } = item.walk ?? item.moved
      if (ownOf.has(name) && !chosen.has(item)) {
        const bp = item.walk
          ? tally.walk(item.unit, item.walk, false)
          : item.moved.hapBp
        if (holdsOwn(name, hapOffset, hapOffset + bp)) {
          chosen.add(item)
        }
      }
    }
    const rowSteps = parsed.flatMap(unit =>
      unit.walks.map(({ n, interior, name }) => ({
        n,
        interior,
        name,
        chunkStart: unit.start,
      })),
    )
    const tooManyRead = countStepsError(
      rowSteps,
      stepBudget,
      READ_STEPS_PER_KEPT,
      region,
      header.tile,
      opts.budgetNames,
    )
    if (tooManyRead) {
      throw tooManyRead
    }
    const choice = new InFullChoice({
      asked: opts.unabridged,
      budgets: {
        stepBudget,
        byteBudget,
        readPerKept: READ_STEPS_PER_KEPT,
        inFullSteps: opts.unabridgedStepBudget,
      },
      fallback: WALK_BUDGETS,
      drawn,
      baseOf: () => inFullBase(tiles, read.slice(0, tiles.length), undefined),
      tries,
    })
    // the detail units of the pieces the choice reads in full, each with the
    // pieces it gives; the rest stay unloaded
    const detailsOf = (
      wanted: { unit: CountUnit; tile?: WalkUnit; moved: AbridgedPiece }[],
    ) => {
      const reading = choice.choose(
        wanted.map(({ moved, tile }) => ({
          name: moved.name,
          steps: moved.abridged.steps,
          detail: detailUnits.get(moved.abridged.detail.name),
          tile,
        })),
      )
      const details = new Map<
        string,
        { unit: WalkUnit; tile: CountUnit; pieces: Map<string, AbridgedPiece> }
      >()
      for (const { unit, moved: abridged } of wanted) {
        const { name } = abridged.abridged.detail
        const detail = detailUnits.get(name)
        if (detail && reading.has(abridged.name)) {
          const held = details.get(name) ?? {
            unit: detail,
            tile: unit,
            pieces: new Map<string, AbridgedPiece>(),
          }
          details.set(name, held)
          held.pieces.set(keyOf(abridged), abridged)
        }
      }
      return [...details.values()]
    }
    const namesIn = (details: ReturnType<typeof detailsOf>) => [
      ...new Set(
        details.flatMap(({ pieces: given }) =>
          Array.from(given.values(), piece => piece.name),
        ),
      ),
    ]
    const readDetails = (details: ReturnType<typeof detailsOf>) =>
      readDetailUnits(
        this.container,
        details.map(detail => ({
          unit: detail.unit,
          names: namesIn([detail]),
        })),
        signal,
      )
    const countDetails = (
      details: ReturnType<typeof detailsOf>,
      unitLines: string[][],
    ) => {
      details.forEach((detail, k) => {
        const { unit, tile, pieces: given } = detail
        try {
          const held = tally.detail(split(unitLines[k]!), tile)
          const taken = held.walks.filter(walk => given.has(keyOf(walk)))
          if (taken.length !== given.size) {
            throw new WalkFormatError(
              `${refName}'s detail unit ${unit.name} holds walk rows for ${taken.length} of the ${given.size} pieces that the counts read from it`,
            )
          }
          for (const walk of taken) {
            const bp = tally.walk(held, walk, true)
            const hapBp = given.get(keyOf(walk))!.hapBp
            if (bp !== hapBp) {
              throw new WalkFormatError(
                `${refName}'s detail unit ${unit.name} holds ${bp} bp of steps for piece ${walk.piece} of ${walk.name}, and its abridged row states a hapBp of ${hapBp}`,
              )
            }
          }
        } catch (error) {
          throw new DetailUnread(namesIn([detail]), error)
        }
      })
      return new Set(
        details.flatMap(({ pieces: given }) => [...given.values()]),
      )
    }
    const abridgedChosen = pieces.flatMap(item =>
      item.moved && chosen.has(item)
        ? [{ unit: item.unit, tile: item.tile, moved: item.moved }]
        : [],
    )
    const details = detailsOf(abridgedChosen)
    const expanded = new Set(
      details.flatMap(({ pieces: given }) => [...given.values()]),
    )
    const fromBlocks = abridgedChosen.filter(item => !expanded.has(item.moved))
    const blocksWanted =
      asked === 'none'
        ? []
        : blocksOf([...new Set(fromBlocks.map(item => item.tile))])
    checkBytes(blocksWanted)
    signal?.throwIfAborted()
    const [more, blocksLines] = await Promise.all([
      readDetails(details),
      this.container.read(
        blocksWanted.map(x => x.unit),
        signal,
      ),
    ])
    blocksWanted.forEach((x, k) => {
      listed.set(x.unit, blocksLines[k]!)
    })
    const starts = new Map<string, number>()
    for (const item of pieces) {
      const held = item.walk ?? item.moved
      starts.set(keyOf(held), held.hapOffset)
    }
    for (const { moved: abridged, tile } of pieces.flatMap(item =>
      item.moved ? [{ moved: item.moved, tile: item.tile }] : [],
    )) {
      const next = starts.get(
        pieceKey(abridged.name, abridged.fragStart, abridged.piece + 1),
      )
      const pieceEnd = abridged.hapOffset + abridged.hapBp
      if (next !== undefined && next !== pieceEnd) {
        throw new WalkFormatError(
          `${refName}'s abridged row of ${abridged.name}, piece ${abridged.piece} in tile ${tile.name}, ends at ${pieceEnd} on its contig, and the line's next piece starts at ${next}`,
        )
      }
    }
    for (const unit of parsed) {
      for (const reference of unit.references) {
        if (
          reference.to > reference.from &&
          onOver({
            start: unit.r.path.starts[reference.from]!,
            end: unit.r.path.end(reference.to - 1),
          })
        ) {
          tally.countReference(unit, reference)
        }
      }
    }
    for (const item of pieces) {
      if (item.walk && chosen.has(item)) {
        tally.walk(item.unit, item.walk, true)
      }
    }
    countDetails(details, more)
    const blocksRows = new Map<WalkUnit, Map<string, string[]>>()
    for (const { moved: abridged, tile, unit } of fromBlocks) {
      const blocksUnit = blocksUnits.get(tile.name)
      const byPiece =
        blocksRows.get(tile) ??
        new Map(
          split(blocksUnit ? (listed.get(blocksUnit) ?? []) : []).map(cols => [
            pieceKey(cols[4] ?? '', cols[5] ?? '', cols[6] ?? ''),
            cols,
          ]),
        )
      blocksRows.set(tile, byPiece)
      const cols = byPiece.get(keyOf(abridged))
      if (!cols) {
        throw new WalkFormatError(
          `${refName}'s blocks unit ${tile.name} holds no row for piece ${abridged.piece} of ${abridged.name}, which its tile abridges`,
        )
      }
      const blocks = parseBlocks(cols)
      const listBp = blocks.before + blocks.bp + blocks.after
      if (listBp !== abridged.hapBp) {
        throw new WalkFormatError(
          `${refName}'s blocks row of ${abridged.name}, piece ${abridged.piece} in tile ${tile.name}, adds up to ${listBp} bp, and its abridged row states a hapBp of ${abridged.hapBp}`,
        )
      }
      tally.blocks(unit, abridged, blocks)
    }
    const windowTiles = new Set(tiles.map(u => u.name))
    const tileUnits = new Map(
      units
        .filter(u => u.kind === 'tile' && u.length > 0)
        .map(u => [Number(u.name), u]),
    )
    const fetches = new Map<WalkUnit, { names: Set<string>; from: number }>()
    for (const d of attached) {
      const from = Math.min(d.leavePos, d.rejoinPos, region.end + context - 1)
      for (const unit of (ownTiles.get(d) ?? []).flatMap(start => {
        const held = tileUnits.get(start)
        return held ? [held] : []
      })) {
        if (!windowTiles.has(unit.name)) {
          const wanting = fetches.get(unit)
          fetches.set(unit, {
            names: (wanting?.names ?? new Set()).add(d.name),
            from: Math.min(wanting?.from ?? from, from),
          })
        }
      }
    }
    const fetching = [...fetches].map(([unit, { from }]) => ({ unit, from }))
    checkBytes(fetching, true)
    signal?.throwIfAborted()
    const fetched = await this.container.read(
      fetching.map(x => x.unit),
      signal,
    )
    const owned = [...fetches.values()].flatMap(({ names }, k) => {
      const unit = tally.tile(
        split(fetched[k]!),
        Number(fetching[k]!.unit.name),
        false,
      )
      for (const walk of unit.walks) {
        if (
          names.has(walk.name) &&
          holdsOwn(
            walk.name,
            walk.hapOffset,
            walk.hapOffset + tally.walk(unit, walk, false),
          )
        ) {
          tally.walk(unit, walk, true)
        }
      }
      return unit.abridged
        .filter(
          abridged =>
            names.has(abridged.name) &&
            holdsOwn(
              abridged.name,
              abridged.hapOffset,
              abridged.hapOffset + abridged.hapBp,
            ),
        )
        .map(moved => ({ unit, moved }))
    })
    const ownDetails = detailsOf(owned)
    signal?.throwIfAborted()
    const loaded = countDetails(ownDetails, await readDetails(ownDetails))
    for (const { moved } of owned) {
      if (!loaded.has(moved)) {
        tally.unread(moved)
      }
    }
    tally.departures(records)
    return tally.result()
  }

  /**
   * The graph under the range as tables: the reference sample's sequence
   * over it, with `context` bp either side, and the walks of the haplotypes
   * asked for, every one by default; `refName` names the sequence as the
   * file does, `sequences` holds the nodes' bases when asked for, and `holes`
   * are the stretches of the sequence that no line of the reference covers.
   */
  async getGraphForRange(
    refName: string,
    start: number,
    end: number,
    opts: GraphForRangeOptions = {},
  ) {
    const { haplotypes, ...rest } = opts
    const sequence = await this.resolve(refName, opts)
    const cut = await this.cut(
      sequence.refName,
      { start, end },
      { ...rest, keep: walksKept(haplotypes, sequence.refName) },
    )
    const { holes } = await this.getHeader(opts)
    return {
      tables: cut.tables(),
      refName: sequence.refName,
      sample: sequence.sample,
      sequences: opts.sequences === true ? cut.graph.sequences : undefined,
      abridged: cut.abridged,
      holes: holesOf(holes, sequence.refName),
    }
  }

  /**
   * The walks of a cut of the range, with the same `context`, `contained`,
   * `attachBp` and `unabridged`, as runs (walkRuns.ts), read from the rows
   * without decoding a step: each walk row's route choices, each abridged
   * piece of a walk read in full from its detail unit and any other's blocks
   * row, from the tiles and departure blocks over the window and its context,
   * those tiles' blocks units and the detail units, with no attach tile. It
   * chooses the walks it reads in full as a cut does before it reads a detail
   * unit, and `abridged` states what it left hollow. Its walks are the
   * reference's and those of the `haplotypes` asked for, every one by
   * default. It refuses a file whose
   * header does not state revisited:i:0 with a RunsRefusedError, so its
   * `revisited` is always 0, and a window past the byte budgets as a cut
   * does; it never refuses on a step budget, node limit or placeholder
   * limit.
   */
  async getRunsForRange(
    refName: string,
    start: number,
    end: number,
    opts: RunsForRangeOptions = {},
  ) {
    const { haplotypes, ...rest } = opts
    const sequence = await this.resolve(refName, opts)
    return withTries(opts.signal, tries =>
      this.runs(
        sequence.refName,
        { start, end },
        { ...rest, keep: walksKept(haplotypes, sequence.refName) },
        tries,
      ),
    )
  }

  private async runs(
    refName: string,
    region: { start: number; end: number },
    opts: WalkRunsOptions,
    tries: InFullTries,
  ) {
    const {
      signal,
      keep,
      context = WALK_CONTEXT,
      contained = false,
      attachBp = ATTACH_BP,
      stepBudget = WALK_BUDGETS.stepBudget,
      byteBudget = WALK_BUDGETS.byteBudget,
      departureByteBudget = WALK_BUDGETS.departureByteBudget,
      threshold,
    } = opts
    checkRange(refName, region.start, region.end)
    if (threshold !== undefined && !(threshold >= 1)) {
      throw new RangeError(
        `threshold is ${threshold}, and it is the bp a fold draws changes from, 1 or more`,
      )
    }
    checkSameAs(opts.unabridged, {
      refName,
      ...region,
      context,
      contained,
      attachBp,
    })
    const [header, units] = await Promise.all([
      this.getHeader({ signal }),
      this.getUnits(refName, { signal }),
    ])
    const refused = refuseRevisited(header.revisited)
    if (refused) {
      throw refused
    }
    const drawn = drawnSpan(region, context)
    const { tiles, departureBlocks } = windowUnits(units, drawn)
    const tileBytesTo = (end: number) =>
      bytesOf(tiles.filter(u => u.start < end + context))
    const checkBytes = (bytesTo: (end: number) => number) => {
      const tooLarge = Number.isFinite(byteBudget)
        ? byteBudgetError(
            bytesTo,
            byteBudget,
            region,
            header.tile,
            opts.budgetNames,
          )
        : undefined
      if (tooLarge) {
        throw tooLarge
      }
    }
    checkBytes(tileBytesTo)
    checkDepartureBytes(departureBlocks, departureByteBudget)
    const folding =
      threshold === undefined
        ? undefined
        : { threshold, changes: new FoldedChanges() }
    const { decoded, departureLines, base, takeDetails } = folding
      ? await readFolded(this.container, {
          refName,
          tiles,
          departureBlocks,
          keep,
          signal,
          folding,
          window: {
            start: region.start - context,
            end: region.end + context,
          },
        })
      : await readRuns(this.container, {
          tiles,
          departureBlocks,
          keep,
          signal,
        })
    const { records } = departureRecords(departureLines, drawn, keep)
    const blocksUnits = new Map(
      units.filter(u => u.kind === 'blocks').map(u => [u.name, u]),
    )
    // the drawn stretch as far as the reference's passes over it reach, and
    // the window and its context as walkCut widens them
    const over = { ...drawn }
    const bounds = {
      start: region.start - context,
      end: region.end + context,
    }
    const window = { ...bounds }
    for (const { path } of decoded) {
      const hull = path.hull(drawn)
      over.start = Math.min(over.start, hull?.start ?? over.start)
      over.end = Math.max(over.end, hull?.end ?? over.end)
      const reach = path.hull(bounds)
      window.start = Math.min(window.start, reach?.start ?? window.start)
      window.end = Math.max(window.end, reach?.end ?? window.end)
    }
    const onOver = (span: { start: number; end: number }) =>
      span.start < over.end && span.end > over.start
    const abridged = decoded.flatMap((tile, k) =>
      tile.abridged.map(piece => ({ piece, k })),
    )
    const lines = new Map<string, LinePiece<AbridgedPiece>[]>()
    for (const { piece } of abridged) {
      const key = `${piece.name}\t${piece.fragStart}`
      const line = lines.get(key) ?? []
      lines.set(key, line)
      line.push({ piece: piece.piece, on: onOver(piece.span), item: piece })
    }
    for (const tile of decoded) {
      for (const piece of tile.pieces) {
        lines.get(`${piece.name}\t${piece.fragStart}`)?.push({
          piece: piece.piece,
          on: piece.span === undefined || onOver(piece.span),
        })
      }
    }
    const inOrder = [...lines.values()].map(line =>
      line.sort((a, b) => a.piece - b.piece),
    )
    const drawnPieces = new Set(betweenDrawn(inOrder).map(held => held.item))
    const reached = new Set(
      contained && context > 0 ? beforeDrawn(inOrder) : [],
    )
    const ownRecords = new Map<string, WalkDeparture[]>()
    for (const d of records) {
      if (d.ownBp > 0) {
        ownRecords.set(d.name, [...(ownRecords.get(d.name) ?? []), d])
      }
    }
    const built = (piece: AbridgedPiece) => {
      const runs = (ownRecords.get(piece.name) ?? []).flatMap(d => {
        const stretch = ownStretch(piece, d)
        return stretch
          ? [{ ...stretch, attached: attachesOwnSteps(d, drawn, attachBp) }]
          : []
      })
      return (
        drawnPieces.has(piece) ||
        runs.some(run => run.attached) ||
        (reached.has(piece) && runs.some(run => run.trailing))
      )
    }
    const detailUnits = new Map(
      units.filter(u => u.kind === 'detail').map(u => [u.name, u]),
    )
    const choice = new InFullChoice({
      asked: opts.unabridged,
      budgets: {
        stepBudget,
        byteBudget,
        readPerKept: READ_STEPS_PER_KEPT,
        inFullSteps: opts.unabridgedStepBudget,
      },
      fallback: WALK_BUDGETS,
      drawn,
      baseOf: base,
      tries,
    })
    const builtPieces = abridged.filter(({ piece }) => built(piece))
    const reading = choice.choose(
      builtPieces.map(({ piece, k }) => ({
        name: piece.name,
        steps: piece.abridged.steps,
        detail: detailUnits.get(piece.abridged.detail.name),
        tile: tiles[k],
      })),
    )
    const details = new Map<
      WalkUnit,
      { k: number; name: string; pieces: Map<string, AbridgedPiece> }
    >()
    for (const { piece, k } of builtPieces) {
      const unit = detailUnits.get(piece.abridged.detail.name)
      if (unit && reading.has(piece.name)) {
        const detail = details.get(unit) ?? {
          k,
          name: piece.name,
          pieces: new Map<string, AbridgedPiece>(),
        }
        details.set(unit, detail)
        detail.pieces.set(keyOf(piece), piece)
      }
    }
    const fromBlocks = new Set(
      builtPieces.flatMap(({ piece, k }) => (reading.has(piece.name) ? [] : k)),
    )
    const wanted = tiles.flatMap((tileUnit, k) => {
      const unit = blocksUnits.get(tileUnit.name)
      if (fromBlocks.has(k) && !unit) {
        throw new WalkFormatError(
          `${refName}'s unit table lists no blocks unit ${tileUnit.name}, which the abridged rows of that tile need`,
        )
      }
      return unit && fromBlocks.has(k)
        ? [{ unit, from: tileUnit.start, k }]
        : []
    })
    checkBytes(
      end =>
        tileBytesTo(end) +
        bytesOf(wanted.filter(x => x.from < end + context).map(x => x.unit)),
    )
    const [blocksRead, takenInFull] = await Promise.all([
      this.container.read(
        wanted.map(x => x.unit),
        signal,
      ),
      takeDetails(
        Array.from(details, ([unit, { k, name }]) => ({ unit, k, name })),
      ),
    ])
    const blocksRows = new Map<number, Map<string, string[]>>()
    wanted.forEach(({ k }, w) => {
      blocksRows.set(
        k,
        new Map(
          split(blocksRead[w]!).map(cols => [
            pieceKey(cols[4] ?? '', cols[5] ?? '', cols[6] ?? ''),
            cols,
          ]),
        ),
      )
    })
    const pieces: RunsPiece[] = decoded.flatMap(tile => tile.pieces)
    const inFull = new Set<AbridgedPiece>()
    Array.from(details).forEach(([unit, detail], d) => {
      const taken = takenInFull[d]!.filter(piece =>
        detail.pieces.has(keyOf(piece)),
      )
      if (taken.length !== detail.pieces.size) {
        throw new DetailUnread(
          [detail.name],
          new WalkFormatError(
            `${refName}'s detail unit ${unit.name} holds walk rows for ${taken.length} of the ${detail.pieces.size} pieces of ${detail.name} that the runs read from it`,
          ),
        )
      }
      for (const piece of taken) {
        pieces.push(piece)
      }
      for (const piece of detail.pieces.values()) {
        inFull.add(piece)
      }
    })
    for (const { piece, k } of abridged) {
      if (!inFull.has(piece)) {
        const cols = blocksRows.get(k)?.get(keyOf(piece))
        if (built(piece) && !cols) {
          throw new WalkFormatError(
            `${refName}'s blocks unit ${tiles[k]!.name} holds no row for piece ${piece.piece} of ${piece.name}, which its tile abridges`,
          )
        }
        pieces.push(
          cols && built(piece)
            ? blocksPiece(piece, cols, decoded[k]!.path)
            : skippedPiece(piece),
        )
      }
    }
    const runs = windowRuns({
      refName,
      pieces,
      records,
      window,
      contained,
      context,
      holes: header.holes,
      revisited: header.revisited ?? Number.NaN,
      folding,
    })
    const abridgedCut = choice.result(
      abridgedRuns(runs),
      // a walk that jumps the window is in the read too, as it is in a cut
      [...runs.walks.names, ...runs.departing.names].filter(
        name => name !== refName,
      ),
      { refName, ...region, context, contained, attachBp },
    )
    return { ...runs, abridged: abridgedCut }
  }

  /**
   * Every haplotype's departures over the range, for structuralForms, from
   * one cut without links that expands no walk. A haplotype the header names
   * with no walk in the cut is listed with nothing covered.
   */
  async getFormsForRange(
    refName: string,
    start: number,
    end: number,
    opts: FormsForRangeOptions = {},
  ) {
    return this.forms(refName, start, end, opts, 1)
  }

  // getFormsForRange, its progress counting it as the window's `read`th read
  private async forms(
    refName: string,
    start: number,
    end: number,
    opts: FormsForRangeOptions,
    read: number,
  ) {
    const {
      stepBudget = FORMS_STEP_BUDGET,
      byteBudget,
      departureByteBudget,
      lines,
      referenceGaps,
      signal,
      onProgress,
    } = opts
    const report = (phase: 'fetching' | 'cutting' | 'departures') => {
      onProgress?.({ phase, read, start, end })
    }
    const [header, sequence] = await Promise.all([
      this.getHeader({ signal }),
      this.resolve(refName, opts),
    ])
    const ofEvery = (haplotypes: HaplotypeDepartures[]) => {
      const seen = new Set(haplotypes.map(h => h.haplotype))
      return haplotypes.concat(
        header.haplotypes
          .filter(haplotype => !seen.has(haplotype))
          .map(haplotype => ({ haplotype, covered: [], departures: [] })),
      )
    }
    report('fetching')
    if (lines) {
      const held = await this.linesForForms(sequence.refName, lines, signal)
      report('departures')
      return ofEvery(
        chainsDepartures(
          lineChains(
            held,
            { start: start - LINES_CONTEXT, end: end + LINES_CONTEXT },
            { followBp: header.tile, referenceGaps },
          ),
          sequence.refName,
          { referenceGaps },
        ),
      )
    }
    const cut = await this.cut(
      sequence.refName,
      { start, end },
      {
        links: 'none',
        unabridged: 'none',
        stepBudget: Math.max(stepBudget, FORMS_STEP_BUDGET),
        byteBudget,
        departureByteBudget,
        signal,
      },
      {
        fetched: () => {
          report('cutting')
        },
      },
    )
    report('departures')
    return ofEvery(
      walkDepartures(
        {
          fragments: cut.fragments,
          departures: cut.departures,
          nodes: cut.graph.nodes,
        },
        sequence.refName,
        { referenceGaps },
      ),
    )
  }

  // A sequence's lines, where they hold every change that forms at `floorBp`
  // are made of
  private async linesForForms(
    refName: string,
    { floorBp }: { floorBp: number },
    signal?: AbortSignal,
  ) {
    const header = await this.lines.header(signal)
    if (header && !(floorBp >= header.floor)) {
      throw new RangeError(
        `The events file's lines hold every change of ${header.floor} bp or more, so forms can be read from them for a floorBp of ${header.floor} or more, not ${String(floorBp)}`,
      )
    }
    if (header && header.apart < STRUCTURAL_BP) {
      throw new RangeError(
        `The events file's lines keep or leave out together the changes under ${header.apart} bp apart, and forms join those under ${STRUCTURAL_BP} bp apart`,
      )
    }
    const held = await this.lines.read(refName, { signal })
    if (held.holes.spans.length > 0) {
      throw new NoLinesError(
        `No line of the reference covers some of ${held.refName}. A skip over that is folded away in the events file's lines by its length without it, and forms count it, so they are read from the walk file`,
      )
    }
    return held
  }

  /**
   * getFormsForRange's departures over a window that holds whole every change
   * touching the range: past an edge a haplotype's change crosses, the read
   * widens to the change's far end and WHOLE_FORMS_PAD_BP more, its departures
   * joined as structuralForms joins them (crossedSpan), and on until no
   * change crosses either edge. The departure records' ends give the first
   * widening and each read's departures confirm it. A departure over contig
   * the read did not load widens it too, so that the wider read loads it,
   * unless that window would be wider than `maxBp`: it then widens nothing,
   * and its haplotype has no call where it lies. `start` and `end` are
   * the window read, to pass structuralForms as its `window`. Where that
   * window would be wider than `maxBp`, or past a budget, the read is the
   * range alone and `whole` is false: a change running past its edge states
   * nothing there.
   */
  async getWholeFormsForRange(
    refName: string,
    start: number,
    end: number,
    opts: WholeFormsOptions = {},
  ) {
    const { maxBp = WHOLE_FORMS_BP, exclude = [], ...formsOpts } = opts
    const sequence = await this.resolve(refName, opts)
    const reference = panSNHaplotypeOrSample(sequence.refName)
    const widens = (name: string) => {
      const haplotype = panSNHaplotypeOrSample(name)
      return (
        haplotype !== reference &&
        name !== sequence.refName &&
        !exclude.some(prefix => panSNMatchesPrefix(haplotype, prefix))
      )
    }
    const fits = (w: { start: number; end: number }) => w.end - w.start <= maxBp
    let reads = 0
    const read = (w: { start: number; end: number }) =>
      this.forms(refName, w.start, w.end, formsOpts, ++reads)
    const asked = { start, end }
    let askedRead: HaplotypeDepartures[] | undefined
    const close = async (window: {
      start: number
      end: number
    }): Promise<WholeForms | undefined> => {
      const haplotypes = await read(window)
      askedRead = window === asked ? haplotypes : askedRead
      const reach = crossedSpan(haplotypes, window, { exclude })
      // lines hold changes as loaded that are megabases wide, which a cut mostly
      // has not loaded. One that no read can hold keeps no other from being whole
      const fitting = (h: HaplotypeDepartures) => ({
        ...h,
        departures: h.departures.filter(({ refStart, refEnd }) =>
          fits(reachOf([{ refStart, refEnd }], window)),
        ),
      })
      const crossed = fits(padded(reach, window))
        ? reach
        : crossedSpan(
            formsOpts.lines ? haplotypes.map(fitting) : haplotypes,
            window,
            { exclude, loadedOnly: true },
          )
      const next = padded(crossed, window)
      return within(crossed, window)
        ? { ...window, whole: true, haplotypes }
        : fits(next) && reads < WHOLE_FORMS_READS
          ? close(next)
          : undefined
    }
    const hinted = async (hint: {
      start: number
      end: number
    }): Promise<{ start: number; end: number }> => {
      opts.onProgress?.({ phase: 'records', ...hint })
      const next = await this.recordsSpan(sequence.refName, hint, widens, opts)
      return !fits(next)
        ? asked
        : within(next, hint)
          ? hint
          : hinted(padded(next, hint))
    }
    const whole = await hinted(asked)
      .then(close)
      .catch((e: unknown) => {
        if (!budgetError(e)) {
          throw e
        }
        return undefined
      })
    return (
      whole ?? {
        ...asked,
        whole: false,
        haplotypes: askedRead ?? (await read(asked)),
      }
    )
  }

  // `window` widened to the far ends of the departure records touching it
  // of the paths `widens` keeps, or of the changes of their lines
  private async recordsSpan(
    refName: string,
    window: { start: number; end: number },
    widens: (name: string) => boolean,
    opts: WholeFormsOptions,
  ) {
    const {
      signal,
      lines,
      departureByteBudget = WALK_BUDGETS.departureByteBudget,
    } = opts
    if (lines) {
      const held = await this.linesForForms(refName, lines, signal)
      return recordsReach(
        changesAcross(held, window, widens),
        window,
        opts.referenceGaps,
      )
    }
    const units = await this.getUnits(refName, { signal })
    const { departureBlocks } = windowUnits(units, window)
    checkDepartureBytes(departureBlocks, departureByteBudget)
    const { records } = departureRecords(
      (await this.container.read(departureBlocks, signal)).flat(),
      window,
      widens,
    )
    return recordsReach(records, window, opts.referenceGaps)
  }
}

export type CutForRange = Awaited<ReturnType<WalkFile['getCutForRange']>>

export type WholeFormsForRange = Awaited<
  ReturnType<WalkFile['getWholeFormsForRange']>
>

export type GraphForRange = Awaited<ReturnType<WalkFile['getGraphForRange']>>

export type RunsForRange = Awaited<ReturnType<WalkFile['getRunsForRange']>>
