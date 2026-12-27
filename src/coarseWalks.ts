import { ContainerFile } from './containerFile.ts'
import { checkRange } from './tabixSource.ts'
import {
  WALK_FORMAT,
  WalkContainer,
  WalkFormatError,
  once,
  raceAbort,
} from './walkContainer.ts'
import {
  WALK_BUDGETS,
  WALK_CONTEXT,
  bytesOf,
  checkDepartureBytes,
  departureRecords,
  drawnSpan,
  openSources,
  split,
  windowUnits,
} from './walkFile.ts'
import { byteBudgetError, walkHeader, walksKept } from './walkRows.ts'
import { runsTile, windowRuns } from './walkRuns.ts'

import type { WalkCacheOptions, WalkFilehandle } from './walkContainer.ts'
import type {
  BytesForRangeOptions,
  RunsForRangeOptions,
  OneOf,
  WalkFile,
} from './walkFile.ts'
import type { WalkHeader } from './walkRows.ts'
import type { WalkRuns } from './walkRuns.ts'

/**
 * Coarse walk files (gfa-to-tabix's docs/coarse-walks-format.md, ADR 0026):
 * beside a walk file, `<walk file>.coarse.gz` and its directory
 * `.coarse.gz.idx`, in the walk file's container and rows. It holds the walk
 * file's lines without their changes under `floor` bp, and some of the
 * changes under `floor` that it does hold are made up. So a reader takes from
 * it runs to fold at `floor` or more, and no count, form or node
 */

// A coarse walk file whose `walks:Z:` is not the hash of the directory of the
// walk file the reader holds
export class CoarsePairingError extends Error {
  override name = 'CoarsePairingError'
}

export interface CoarseWalksHeader extends Pick<
  WalkHeader,
  'references' | 'haplotypes' | 'holes' | 'leftout'
> {
  // the bp of reference a tile holds
  tile: number
  // the least threshold its runs can be folded at
  floor: number
  // the writer took changes with fewer than this many bp of reference between
  // them as one, so a fold has to join changes by the same distance
  apart: number
  // how many runs of N in the assemblies the walks were ended at
  nRuns: number
  // the FNV-1a 64 of the directory of the walk file it was made from
  walks: string
}

type CoarseSource = OneOf<{
  coarseUrl: string
  coarsePath: string
  coarseFilehandle: WalkFilehandle
}>

type CoarseIdxSource = OneOf<{
  coarseIdxUrl: string
  coarseIdxPath: string
  coarseIdxFilehandle: WalkFilehandle
}>

type NoCoarseIdx = Partial<Record<keyof CoarseIdxSource, never>>

/**
 * Where the coarse walk file and its directory are: exactly one of
 * `coarseUrl`, `coarsePath` or `coarseFilehandle`, and at most one of
 * `coarseIdxUrl`, `coarseIdxPath` or `coarseIdxFilehandle`, which a
 * `coarseFilehandle` needs. The directory is otherwise `<coarse>.idx`, before
 * any query string or fragment of a URL
 */
export type CoarseWalksFileOptions = WalkCacheOptions &
  (
    | (Exclude<CoarseSource, { coarseFilehandle: WalkFilehandle }> &
        (CoarseIdxSource | NoCoarseIdx))
    | (Extract<CoarseSource, { coarseFilehandle: WalkFilehandle }> &
        CoarseIdxSource)
  ) & {
    // the walk file it should have been made from: with it, every call rejects
    // with a CoarsePairingError where it was made from another
    walks?: Pick<WalkFile, 'getDirectoryHash'>
  }

export interface CoarseRunsForRangeOptions extends Pick<
  RunsForRangeOptions,
  | 'signal'
  | 'haplotypes'
  | 'contained'
  | 'byteBudget'
  | 'departureByteBudget'
  | 'budgetNames'
  | 'referenceSample'
> {
  // the bp the caller folds the runs at, the header's `floor` or more
  threshold: number
  // bp of reference read past each end of the range, WALK_CONTEXT by default.
  // Under `floor`, the read can lie wholly inside a change that is made up, and
  // `departing` then lists a jump that the walk file lacks or gives other own
  // bp. A caller that shows `departing` needs `floor` or more
  context?: number
}

function openCoarseFile(opts: CoarseWalksFileOptions) {
  const opened = openSources({
    url: opts.coarseUrl,
    path: opts.coarsePath,
    filehandle: opts.coarseFilehandle,
    idxUrl: opts.coarseIdxUrl,
    idxPath: opts.coarseIdxPath,
    idxFilehandle: opts.coarseIdxFilehandle,
  })
  if (!opened) {
    throw new TypeError(
      'A CoarseWalksFile takes one of coarseUrl, coarsePath or coarseFilehandle, and at most one of coarseIdxUrl, coarseIdxPath or coarseIdxFilehandle, which a coarseFilehandle needs',
    )
  }
  return new WalkContainer(
    opened.data,
    opened.directory,
    opts,
    '#coarse-walks',
    () => {
      const held = opts.walks?.getDirectoryHash()
      // where the coarse file's own read fails first, nothing awaits this one
      held?.catch(() => undefined)
      return header => checkPaired(coarseHeader(header), held)
    },
  )
}

async function checkPaired(
  { walks: stated }: CoarseWalksHeader,
  hash: Promise<string> | undefined,
) {
  const held = await hash
  if (held !== undefined && held !== stated) {
    throw new CoarsePairingError(
      `The coarse walk file was made from another walk file, or the walk file has changed since: it states walks:Z:${stated}, and the walk file's directory hashes to ${held}`,
    )
  }
}

// What a reader can't do without, for the message that refuses a file
const REQUIRED = {
  rows: 'the format of its rows',
  tile: 'the bp of a tile',
  revisited: 'whether the reference passes a node twice',
  floor: 'the bp under which changes were taken out',
  apart: 'the bp within which changes were taken as one',
  nRuns: 'how many runs of N its walks were ended at',
} as const

export function coarseHeader(lines: string[]): CoarseWalksHeader {
  const [first = ''] = lines
  const tags = first.split('\t').slice(1)
  const stated = (tag: string) =>
    tags.find(field => field.startsWith(tag))?.slice(tag.length)
  const refuse = (what: string) =>
    new WalkFormatError(`The coarse walk file's first line ${what}: ${first}`)
  const integer = (tag: keyof typeof REQUIRED) => {
    const text = stated(`${tag}:i:`)
    if (text === undefined) {
      throw refuse(`states no ${tag}:i:, ${REQUIRED[tag]}`)
    } else if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) {
      throw refuse(`states ${tag}:i:${text}, which is not a count`)
    }
    return Number(text)
  }
  const rows = integer('rows')
  if (rows !== WALK_FORMAT) {
    throw refuse(
      `states rows:i:${rows}, and this version of @gmod/gfa-tabix reads rows of format ${WALK_FORMAT}`,
    )
  }
  const revisited = integer('revisited')
  if (revisited !== 0) {
    throw refuse(
      `states revisited:i:${revisited}, and runs are read only from a file stating revisited:i:0`,
    )
  }
  const header = {
    tile: integer('tile'),
    floor: integer('floor'),
    apart: integer('apart'),
    nRuns: integer('nRuns'),
  }
  const walks = stated('walks:Z:')
  if (walks === undefined || walks === '') {
    throw refuse('states no walks:Z:, the walk file it was made from')
  }
  const { references, haplotypes, holes } = walkHeader(lines)
  const leftout = stated('leftout:i:')
  return {
    ...header,
    walks,
    references,
    haplotypes,
    holes,
    ...(leftout === undefined ? {} : { leftout: Number(leftout) }),
  }
}

/**
 * A coarse walk file, read by byte ranges: its directory, header and each
 * sequence's table once, then a window's tiles and departure blocks. Its
 * range methods take `refName` as a WalkFile's do. It makes no `stat()` call
 * and no request to see whether the file exists: where there is none, every
 * call rejects with the error of the directory's own read
 */
export class CoarseWalksFile extends ContainerFile<CoarseWalksHeader> {
  constructor(opts: CoarseWalksFileOptions) {
    super(openCoarseFile(opts))
  }

  protected readonly readHeader = once(async () =>
    coarseHeader(await this.container.header()),
  )

  private async getUnits(refName: string, signal: AbortSignal | undefined) {
    const units = await raceAbort(this.container.units(refName), signal)
    const abridged = units.find(u => u.kind === 'detail' || u.kind === 'blocks')
    if (abridged) {
      throw new WalkFormatError(
        `${refName}'s unit table lists a ${abridged.kind} unit, and a coarse walk file abridges no walk`,
      )
    }
    return units
  }

  /**
   * The compressed bytes getRunsForRange reads for the range, whichever
   * haplotypes it is asked for, from the sequence's table alone
   */
  async getBytesForRange(
    refName: string,
    start: number,
    end: number,
    opts: Pick<
      BytesForRangeOptions,
      'context' | 'referenceSample' | 'signal'
    > = {},
  ) {
    const { context = WALK_CONTEXT, signal } = opts
    const { refName: name } = await this.resolve(refName, opts)
    checkRange(name, start, end)
    const { tiles, departureBlocks } = windowUnits(
      await this.getUnits(name, signal),
      drawnSpan({ start, end }, context),
    )
    return bytesOf(tiles) + bytesOf(departureBlocks)
  }

  /**
   * The runs of a range (walkRuns.ts), to fold at `threshold` bp or more, as
   * WalkFile.getRunsForRange gives them but for these:
   *
   * - A change under `threshold` may be made up, so none is to be drawn
   * - A place on a walk's contig is off by less than three times `floor`, but
   *   at a gap in the assembly, a turn or an end of the walk's line
   * - `reference.names` are ids of no node of the graph
   * - `leadBp` and `tailBp` of a contained read are at most `context`
   * - There is no `abridged`: every walk is read whole
   *
   * It rejects with a RangeError for a `threshold` under `floor`, and as
   * WalkFile does past a byte budget. It never throws the RunsRefusedError
   * that a caller answers by a cut of the window, which this file can't give
   */
  async getRunsForRange(
    refName: string,
    start: number,
    end: number,
    opts: CoarseRunsForRangeOptions,
  ): Promise<WalkRuns> {
    const {
      signal,
      threshold,
      haplotypes,
      context = WALK_CONTEXT,
      contained = false,
      byteBudget = WALK_BUDGETS.byteBudget,
      departureByteBudget = WALK_BUDGETS.departureByteBudget,
      budgetNames,
    } = checkedOptions(opts)
    const header = await this.getHeader({ signal })
    if (threshold < header.floor) {
      throw new RangeError(
        `The coarse walk file holds changes of ${header.floor.toLocaleString('en-US')} bp and over, so its runs can be folded at a threshold of ${header.floor} or more, not ${threshold}`,
      )
    }
    const { refName: name } = await this.resolve(refName, opts)
    const region = { start, end }
    checkRange(name, start, end)
    const drawn = drawnSpan(region, context)
    const { tiles, departureBlocks } = windowUnits(
      await this.getUnits(name, signal),
      drawn,
    )
    const tooLarge = Number.isFinite(byteBudget)
      ? byteBudgetError(
          to => bytesOf(tiles.filter(u => u.start < to + context)),
          byteBudget,
          region,
          header.tile,
          budgetNames,
        )
      : undefined
    if (tooLarge) {
      throw tooLarge
    }
    checkDepartureBytes(departureBlocks, departureByteBudget)
    const read = await this.container.read(
      [...tiles, ...departureBlocks],
      signal,
    )
    const keep = walksKept(haplotypes, name)
    const { records } = departureRecords(
      read.slice(tiles.length).flat(),
      drawn,
      keep,
    )
    const decoded = tiles.map((unit, k) => {
      const tile = runsTile(split(read[k]!), Number(unit.name), keep)
      if (tile.abridged.length > 0) {
        throw new WalkFormatError(
          `${name}'s tile ${unit.name} holds an abridged row, and a coarse walk file abridges no walk`,
        )
      }
      return tile
    })
    return windowRuns({
      refName: name,
      pieces: decoded.flatMap(tile => tile.pieces),
      records,
      window: { start: start - context, end: end + context },
      contained,
      context,
      holes: header.holes,
      revisited: 0,
      capped: true,
    })
  }
}

// a caller in plain JS can leave out `threshold`, or `opts` with it
function checkedOptions(opts: Partial<CoarseRunsForRangeOptions> | undefined) {
  const { threshold } = opts ?? {}
  if (typeof threshold !== 'number' || Number.isNaN(threshold)) {
    throw new TypeError(
      `getRunsForRange of a CoarseWalksFile needs threshold, the bp its runs are folded at, and was given ${String(threshold)}`,
    )
  }
  return { ...opts, threshold }
}
