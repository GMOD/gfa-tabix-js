import { unzip } from '@gmod/bgzf-filehandle'
import { SharedReadCache } from '@gmod/shared-read-cache'

import { WalkRowError } from './walkChunk.ts'

import type { Budget } from '@gmod/shared-read-cache'
import type { GenericFilehandle } from 'generic-filehandle2'

/**
 * Walk format 8 (gfa-to-tabix's ADRs 0010 and 0012): `<prefix>.<sample>.walks.gz`, a
 * series of gzip units, and its directory `<prefix>.<sample>.walks.gz.idx`.
 * The directory's first line is the data's `#walks` line plus
 * `bytes:i:<data length>`, then `#header 0 <length>` and one
 * `seq <offset> <length>` line per reference sequence, giving the unit that
 * lists the sequence's units: `#entry seq start end kind name offset length`.
 * A later file follows each with `#length seq <bp>`, the length the table's
 * own `#unit seq 0 <bp> table .` line states.
 */
export const WALK_FORMAT = 8

// What the reader needs of a file: generic-filehandle2's handles are ones,
// and `stat` gives the data's length, from Content-Range on a RemoteFile's
// first read. Where it gives 0, as a RemoteFile does when CORS hides
// Content-Range, the reader skips checking the directory's `bytes`
export type WalkFilehandle = Pick<
  GenericFilehandle,
  'read' | 'readFile' | 'stat' | 'source'
>

// A walk file the reader refuses: one in a format other than 8, or one whose
// units do not hold what its directory and tables say
export class WalkFormatError extends Error {
  override name = 'WalkFormatError'
}

/**
 * One unit of a sequence's table: `start end` is a tile's true extent, a
 * departure block's span, a detail record's pieces' span on the reference,
 * or the span of a tile's abridged pieces' blocks; `name` a tile's nominal
 * start, a detail's `tile:detail`, a `blocks` unit's tile, or `.` for a
 * departure block; `offset length` its compressed bytes in the data file
 */
export interface WalkUnit {
  refName: string
  start: number
  end: number
  kind: string
  name: string
  offset: number
  length: number
}

interface Directory {
  walks: string[]
  bytes: number | undefined
  header: { offset: number; length: number }
  tables: Map<string, { offset: number; length: number }>
  lengths: Map<string, number>
}

export const DEFAULT_MAX_CACHE_BYTES = 64 * 1024 * 1024

export const DEFAULT_CACHE_IDLE_TIMEOUT_MS = 3 * 60 * 1000

/**
 * The bounds on the units a walk file keeps once read, each as its compressed
 * bytes: `maxCacheBytes` for this file, `cacheIdleTimeoutMs` for how long a
 * unit nothing reads is kept, 0 for until evicted, and `cacheBudget`, a
 * `SharedBudget` of bytes this file's units share with other files' caches
 */
export interface WalkCacheOptions {
  maxCacheBytes?: number
  cacheIdleTimeoutMs?: number
  cacheBudget?: Budget
}

const decoder = new TextDecoder()

// The row kinds each unit kind holds; a unit kind not here is a later
// addition, whose rows a reader never reads
const ROW_KINDS = new Map([
  ['tile', ['ref', 'nodes', 'route', 'walk', 'abridged']],
  ['departures', ['departure']],
  ['detail', ['nodes', 'route', 'walk']],
  ['blocks', ['blocks']],
])

async function unitText(bytes: Uint8Array, unit: string) {
  const text = await unzip(bytes).then(
    unzipped => decoder.decode(unzipped),
    (error: unknown) => {
      throw new WalkFormatError(`${unit} is not whole gzip members`, {
        cause: error,
      })
    },
  )
  if (!text.endsWith('\n')) {
    throw new WalkFormatError(
      `${unit} ends partway through a line: ${JSON.stringify(text.slice(-40))}`,
    )
  }
  return text
}

const linesOf = (text: string) => text.split('\n').filter(line => line !== '')

export const unitLines = async (bytes: Uint8Array, unit: string) =>
  linesOf(await unitText(bytes, unit))

const unitHead = (unit: WalkUnit) =>
  ['#unit', unit.refName, unit.start, unit.end, unit.kind, unit.name].join('\t')

function unitName(unit: WalkUnit) {
  return `The unit at byte ${unit.offset} of the walk file, ${unit.refName}'s ${unit.kind} ${unit.name} over [${unit.start}, ${unit.end}) as its table lists it,`
}

function endOfTableBefore(
  { header, tables }: Directory,
  table: { offset: number },
) {
  let start = header.offset + header.length
  for (const { offset, length } of tables.values()) {
    if (offset < table.offset) {
      start = Math.max(start, offset + length)
    }
  }
  return start
}

// A count written in decimal, as a length is
function decimal(text: string | undefined) {
  const value = Number(text)
  return text !== undefined && /^\d+$/.test(text) && Number.isSafeInteger(value)
    ? value
    : undefined
}

function tableLength(head: string, refName: string) {
  const [tag, seq, start, end, kind, name, ...more] = head.split('\t')
  const length = decimal(end)
  return more.length === 0 &&
    length !== undefined &&
    [tag, seq, start, kind, name].join('\t') ===
      ['#unit', refName, '0', 'table', '.'].join('\t')
    ? length
    : undefined
}

// The columns each row kind holds; any after them are tags, `NAME:T:value`
const FIXED_COLUMNS = new Map([
  ['ref', 12],
  ['nodes', 6],
  ['route', 7],
  ['walk', 11],
  ['abridged', 11],
  ['blocks', 8],
  ['departure', 15],
])

export const TAG = /^[A-Za-z][A-Za-z0-9]*:[A-Za-z]:/

// A column after a row's fixed ones that is no tag
function untagged(row: string) {
  const fixed = FIXED_COLUMNS.get(row.split('\t', 4)[3] ?? '') ?? Infinity
  let at = -1
  let found = 0
  while (found < fixed) {
    at = row.indexOf('\t', at + 1)
    found = at < 0 ? Infinity : found + 1
  }
  return found === fixed
    ? row
        .slice(at + 1)
        .split('\t')
        .find(col => !TAG.test(col))
    : undefined
}

// The fixed columns a row's kind holds, where the row holds fewer
function lacking(row: string) {
  const fixed = FIXED_COLUMNS.get(row.split('\t', 4)[3] ?? '')
  return fixed !== undefined && row.split('\t', fixed).length < fixed
    ? fixed
    : undefined
}

function checkUnit(unit: WalkUnit, head: string | undefined, rows: string[]) {
  const stated = unitHead(unit)
  const kinds = ROW_KINDS.get(unit.kind)
  let stray: string | undefined
  let extra: string | undefined
  let short: string | undefined
  if (kinds !== undefined) {
    for (const row of rows) {
      const cols = row.split('\t')
      const kind = cols[3] ?? ''
      const fixed = FIXED_COLUMNS.get(kind)
      if (
        stray === undefined &&
        (cols[0] !== unit.refName || !kinds.includes(kind))
      ) {
        stray = row
      }
      if (fixed !== undefined && cols.length !== fixed) {
        if (cols.length < fixed) {
          short ??= row
        } else if (extra === undefined) {
          for (let k = fixed; k < cols.length; k++) {
            if (!TAG.test(cols[k]!)) {
              extra = row
            }
          }
        }
      }
    }
  }
  if (head !== stated) {
    throw new WalkFormatError(
      `${unitName(unit)} starts ${JSON.stringify(head?.slice(0, 80) ?? '')}`,
    )
  } else if (stray !== undefined) {
    throw new WalkFormatError(
      `${unitName(unit)} holds a row that is not one of ${unit.refName}'s ${kinds?.join(', ')} rows: ${JSON.stringify(stray.slice(0, 80))}`,
    )
  } else if (extra !== undefined) {
    throw new WalkFormatError(
      `${unitName(unit)} holds a row with a column after its fixed ones that is no tag, ${JSON.stringify(untagged(extra)?.slice(0, 40))}: ${JSON.stringify(extra.slice(0, 80))}`,
    )
  } else if (short !== undefined) {
    throw new WalkRowError(
      `${unitName(unit)} holds a row of fewer columns than the ${lacking(short)} its kind holds: ${JSON.stringify(short.slice(0, 80))}`,
    )
  }
}

function integerTag(fields: string[], tag: string) {
  const field = fields.find(f => f.startsWith(`${tag}:i:`))
  return field === undefined ? undefined : +field.slice(tag.length + 3)
}

function formatError(format: number) {
  return new WalkFormatError(
    format > WALK_FORMAT
      ? `This walk file is format ${format}; this version of @gmod/gfa-tabix reads format ${WALK_FORMAT}, so update the viewer, or @gmod/gfa-tabix, to one that reads format ${format}`
      : `This walk file is format ${format}; @gmod/gfa-tabix reads format ${WALK_FORMAT}, so rebuild it with gfa-to-tabix 5.0 or later`,
  )
}

/**
 * What a container's directory starts with: `#walks` for a walk file, whose
 * format the reader checks, or `#events` for an events file beside one,
 * which shares the walk file's container and states no format
 */
export type ContainerKind = '#walks' | '#events'

function parseDirectory(text: string, kind: ContainerKind): Directory {
  const [first = '', ...rest] = text.split('\n').filter(line => line !== '')
  const fields = first.split('\t')
  if (fields[0] !== kind) {
    throw new WalkFormatError(
      kind === '#walks'
        ? `This is not a walk file's directory: its first line starts ${JSON.stringify(first.slice(0, 40))}, not #walks`
        : `This is not an events file's directory: its first line starts ${JSON.stringify(first.slice(0, 40))}, not #events`,
    )
  }
  const format = integerTag(fields, 'format') ?? 1
  if (kind === '#walks' && format !== WALK_FORMAT) {
    throw formatError(format)
  }
  let header: Directory['header'] | undefined
  const tables = new Map<string, { offset: number; length: number }>()
  const lengths = new Map<string, number>()
  // a line whose first word starts with # and is none of these is a later
  // addition; a #length line is read wherever it stands, and only for a
  // sequence the directory lists
  for (const line of rest) {
    const [name = '', offset, length, ...more] = line.split('\t')
    const range = { offset: Number(offset), length: Number(length) }
    const known = name === '#header' || !name.startsWith('#')
    if (name === '#length') {
      const [, sequence = '', bp, ...after] = line.split('\t')
      const stated = decimal(bp)
      if (after.length > 0 || sequence === '' || stated === undefined) {
        throw new WalkFormatError(
          `A walk file directory #length line holds other than a sequence and its length in decimal: ${line}`,
        )
      }
      lengths.set(sequence, stated)
    } else if (
      known &&
      (more.length > 0 ||
        !Number.isSafeInteger(range.offset) ||
        !Number.isSafeInteger(range.length))
    ) {
      throw new WalkFormatError(
        `A walk file directory line holds no byte range, or more than one: ${line}`,
      )
    }
    if (name === '#header') {
      header = range
    } else if (known) {
      tables.set(name, range)
    }
  }
  if (!header) {
    throw new WalkFormatError('The walk file directory has no #header line')
  }
  return {
    walks: fields.filter(f => !f.startsWith('bytes:i:')),
    bytes: integerTag(fields, 'bytes'),
    header,
    tables,
    lengths: new Map([...lengths].filter(([sequence]) => tables.has(sequence))),
  }
}

// A read shared by every caller, tried again by the next caller once it fails
export function once<T>(read: () => Promise<T>) {
  let held: Promise<T> | undefined
  return () => {
    if (!held) {
      const started = read()
      started.catch(() => {
        if (held === started) {
          held = undefined
        }
      })
      held = started
    }
    return held
  }
}

// Settles like `promise` unless `signal` aborts first
export function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal) {
  return signal
    ? new Promise<T>((resolve, reject) => {
        const onAbort = () => {
          reject(
            signal.reason instanceof Error
              ? signal.reason
              : new Error(String(signal.reason)),
          )
        }
        // first, so that a promise failing after its caller left is handled
        promise.then(resolve, reject).finally(() => {
          signal.removeEventListener('abort', onAbort)
        })
        signal.throwIfAborted()
        signal.addEventListener('abort', onAbort, { once: true })
      })
    : promise
}

const NEAR_BYTES = 64 * 1024

const RUN_BYTES = 4 * 1024 * 1024

function nearRanges<T extends { offset: number; length: number }>(ranges: T[]) {
  const runs: { start: number; end: number; ranges: T[] }[] = []
  for (const range of [...ranges].sort((a, b) => a.offset - b.offset)) {
    const run = runs.at(-1)
    const end = range.offset + range.length
    if (
      run &&
      range.offset - run.end <= NEAR_BYTES &&
      end - run.start <= RUN_BYTES
    ) {
      run.ranges.push(range)
      run.end = Math.max(run.end, end)
    } else {
      runs.push({ start: range.offset, end, ranges: [range] })
    }
  }
  return runs
}

// `read`, made once for `takers` callers and let go once each has its bytes
function sharedRead(read: () => Promise<Uint8Array>, takers: number) {
  let held: Promise<Uint8Array> | undefined
  let left = takers
  return () => {
    const reading = held ?? read()
    left -= 1
    held = left > 0 ? reading : undefined
    return reading
  }
}

function touchingUnits(units: WalkUnit[]) {
  const runs: WalkUnit[][] = []
  for (const unit of [...units].sort((a, b) => a.offset - b.offset)) {
    const run = runs.at(-1)
    const last = run?.at(-1)
    if (run && last && last.offset + last.length === unit.offset) {
      run.push(unit)
    } else {
      runs.push([unit])
    }
  }
  return runs
}

/**
 * A format 8 walk file read by byte ranges: the directory and the header
 * once, each sequence's table once, tables asked for together and within
 * 64 KiB of each other by one read, and units as asked, the ranges of units
 * that touch merged into one single-range read. A unit's compressed bytes
 * are kept once read, within the cache options' bounds
 */
export class WalkContainer {
  private readonly data: WalkFilehandle
  private readonly directory: WalkFilehandle
  private readonly tableReads = new Map<
    string,
    () => Promise<{ length: number; units: WalkUnit[] }>
  >()
  private readonly unitBytes: SharedReadCache<WalkUnit, Uint8Array>
  private readonly kind: ContainerKind
  private readonly noun: string

  constructor(
    data: WalkFilehandle,
    directory: WalkFilehandle,
    {
      maxCacheBytes = DEFAULT_MAX_CACHE_BYTES,
      cacheIdleTimeoutMs = DEFAULT_CACHE_IDLE_TIMEOUT_MS,
      cacheBudget,
    }: WalkCacheOptions = {},
    kind: ContainerKind = '#walks',
  ) {
    this.data = data
    this.directory = directory
    this.kind = kind
    this.noun = kind === '#walks' ? 'walk file' : 'events file'
    this.unitBytes = new SharedReadCache<WalkUnit, Uint8Array>({
      cacheKey: unit => `${unit.offset}:${unit.length}`,
      sizeOf: bytes => bytes.byteLength,
      maxSize: maxCacheBytes,
      idleTimeoutMs: typeof setInterval === 'function' ? cacheIdleTimeoutMs : 0,
      budget: cacheBudget,
    })
  }

  clearCache() {
    this.unitBytes.clear()
  }

  // Drops a unit's bytes, as for one whose rows a reader refused
  forget(unit: WalkUnit) {
    this.unitBytes.delete(unit)
  }

  // The directory's bytes as stored, which an events file's walks:Z: hashes
  readonly directoryBytes = once(() => this.directory.readFile())

  private readonly readDirectory = once(async () =>
    parseDirectory(decoder.decode(await this.directoryBytes()), this.kind),
  )

  // The header unit's lines, once the directory and the data state the same
  // file. It makes no stat() call, which `header` makes
  readonly headerLines = once(async () => {
    const directory = await this.readDirectory()
    const { offset, length } = directory.header
    const header = await unitLines(
      await this.data.read(length, offset),
      'The header unit',
    )
    if (header[0] !== directory.walks.join('\t')) {
      throw new WalkFormatError(
        `The ${this.noun}'s directory does not match its data: the directory states ${directory.walks.join(' ')}, the data ${header[0] ?? `no ${this.kind} line`}`,
      )
    }
    return header
  })

  // The header unit's lines, once the directory and the data agree, their
  // length too
  readonly header = once(async () => {
    const header = await this.headerLines()
    const { bytes } = await this.readDirectory()
    const { size } = await this.data.stat()
    if (size > 0 && bytes !== size) {
      throw new WalkFormatError(
        `The ${this.noun}'s directory does not match its data: the directory states ${bytes ?? 'no'} bytes, the data holds ${size}`,
      )
    }
    return header
  })

  // The reference sequences, in the directory's order, once the directory
  // and the data agree
  async sequences() {
    await this.header()
    return this.sequenceNames()
  }

  // The same from the directory alone
  async sequenceNames() {
    return [...(await this.readDirectory()).tables.keys()]
  }

  // A sequence's units in file order, once the directory and the data
  // agree; none for a sequence the file lacks
  async units(refName: string) {
    const table = this.sequenceTable(refName)
    // where the header fails too, its error is the one thrown
    table.catch(() => undefined)
    await this.header()
    return (await table).units
  }

  // A sequence's length and units by its table, with no stat() call; none and
  // 0 for a sequence the file lacks
  async sequenceTable(refName: string) {
    const [table] = await this.tables([refName])
    return table ?? { length: 0, units: [] }
  }

  // Each sequence's length, as the directory states it or else as its
  // table does, once the directory and the data agree; 0 for a sequence
  // the file lacks
  async lengths(refNames: string[]) {
    const { lengths } = await this.readDirectory()
    const unstated = refNames.filter(refName => !lengths.has(refName))
    const reading = this.tables(unstated)
    reading.catch(() => undefined)
    await this.header()
    const tables = await reading
    const read = new Map(unstated.map((refName, k) => [refName, tables[k]]))
    return refNames.map(
      refName => lengths.get(refName) ?? read.get(refName)?.length ?? 0,
    )
  }

  // Each sequence's table, where the tables not yet read that lie within
  // NEAR_BYTES of each other come in one read of at most RUN_BYTES
  private async tables(refNames: string[]) {
    const directory = await this.readDirectory()
    const tables = [...new Set(refNames)].flatMap(refName => {
      const range = directory.tables.get(refName)
      return range && !this.tableReads.has(refName)
        ? [{ refName, ...range }]
        : []
    })
    const fetches = new Map<string, () => Promise<Uint8Array>>()
    for (const { start, end, ranges } of nearRanges(tables)) {
      const fetched = sharedRead(
        () => this.data.read(end - start, start),
        ranges.length,
      )
      for (const { refName, offset, length } of ranges) {
        let taken = false
        fetches.set(refName, async () => {
          const first = !taken
          taken = true
          return first
            ? (await fetched()).subarray(
                offset - start,
                offset - start + length,
              )
            : await this.data.read(length, offset)
        })
      }
    }
    return Promise.all(
      refNames.map(refName =>
        this.tableRead(refName, directory, fetches.get(refName))(),
      ),
    )
  }

  private tableRead(
    refName: string,
    directory: Directory,
    fetch: (() => Promise<Uint8Array>) | undefined,
  ) {
    const range = directory.tables.get(refName)
    const read =
      this.tableReads.get(refName) ??
      once(async () => {
        const [checked, table] = await Promise.allSettled([
          this.headerLines(),
          range && fetch
            ? this.table(refName, directory, range, fetch)
            : { length: 0, units: [] },
        ])
        if (checked.status === 'rejected') {
          throw checked.reason
        } else if (table.status === 'rejected') {
          throw table.reason
        }
        return table.value
      })
    this.tableReads.set(refName, read)
    return read
  }

  private async table(
    refName: string,
    directory: Directory,
    range: { offset: number; length: number },
    fetch: () => Promise<Uint8Array>,
  ) {
    const { offset } = range
    const [head = '', ...entries] = await unitLines(
      await fetch(),
      `${refName}'s table`,
    )
    const length = tableLength(head, refName)
    const stated = directory.lengths.get(refName)
    if (length === undefined) {
      throw new WalkFormatError(
        `${refName}'s table, at byte ${offset} of the walk file, starts ${JSON.stringify(head.slice(0, 80))}`,
      )
    } else if (stated !== undefined && stated !== length) {
      throw new WalkFormatError(
        `The walk file's directory does not match its data: the directory states ${refName} is ${stated} bp, its table ${length} bp`,
      )
    }
    const units = entries.map(line => {
      const [
        tag,
        seq = '',
        start,
        end,
        kind = '',
        name = '',
        at,
        size,
        ...more
      ] = line.split('\t')
      const unit = {
        refName: seq,
        start: Number(start),
        end: Number(end),
        kind,
        name,
        offset: Number(at),
        length: Number(size),
      }
      if (
        tag !== '#entry' ||
        more.length > 0 ||
        seq !== refName ||
        ![unit.start, unit.end, unit.offset, unit.length].every(
          Number.isSafeInteger,
        )
      ) {
        throw new WalkFormatError(`${refName}'s unit table holds ${line}`)
      }
      return unit
    })
    let covered = endOfTableBefore(directory, range)
    for (const unit of units) {
      if (unit.offset !== covered) {
        throw new WalkFormatError(
          `${refName}'s unit table lists its ${unit.kind} ${unit.name} at byte ${unit.offset} of the walk file, where the bytes its entries cover so far end at byte ${covered}: a table's entries leave no gap and do not overlap`,
        )
      }
      covered = unit.offset + unit.length
    }
    if (covered !== offset) {
      throw new WalkFormatError(
        `${refName}'s unit table is at byte ${offset} of the walk file, where the bytes its entries cover end at byte ${covered}: a table's entries leave no gap and do not overlap`,
      )
    }
    return { length, units }
  }

  // Each unit's bytes, by its offset. Units not held whose byte ranges touch
  // are fetched by one read, which stops once every caller of every unit of it
  // has aborted
  private bytesOf(units: WalkUnit[], signal?: AbortSignal) {
    const wanted = [...new Map(units.map(u => [u.offset, u])).values()].filter(
      u => u.length > 0,
    )
    const runOf = new Map<WalkUnit, WalkUnit[]>()
    for (const run of touchingUnits(
      wanted.filter(unit => !this.unitBytes.has(unit)),
    )) {
      for (const unit of run) {
        runOf.set(unit, run)
      }
    }
    const fetches = new SharedReadCache<WalkUnit[], Uint8Array>({
      cacheKey: run => String(run[0]?.offset),
    })
    return wanted.map(unit => {
      const run = runOf.get(unit) ?? [unit]
      const first = run[0] ?? unit
      const last = run.at(-1) ?? unit
      const bytes = this.unitBytes.get(unit, signal, async wantedBy => {
        const fetched = await fetches.get(run, wantedBy, reading =>
          this.data.read(
            last.offset + last.length - first.offset,
            first.offset,
            { signal: reading },
          ),
        )
        const at = unit.offset - first.offset
        return new Uint8Array(fetched.subarray(at, at + unit.length))
      })
      return { unit, bytes }
    })
  }

  /**
   * The lines of each unit, without its `#unit` line, in the order given.
   * Units are fetched as bytesOf does, and each is gunzipped on its own.
   */
  async read(units: WalkUnit[], signal?: AbortSignal) {
    const held = new Map<number, string[]>()
    await Promise.all(
      this.bytesOf(units, signal).map(async ({ unit, bytes }) => {
        const read = await bytes
        try {
          const [head, ...rest] = await unitLines(read, unitName(unit))
          checkUnit(unit, head, rest)
          held.set(unit.offset, rest)
        } catch (error) {
          this.unitBytes.delete(unit)
          throw error
        }
      }),
    )
    return units.map(unit => held.get(unit.offset) ?? [])
  }

  /**
   * Hands `use` each unit's text one after another, with where its rows start
   * past the `#unit` line, so that no more than one unit's is held. It makes
   * the requests `read` does. `lines` checks the rows and gives what `read`
   * gives, for a caller that does not check each row as it reads the text.
   */
  async each(
    units: WalkUnit[],
    signal: AbortSignal | undefined,
    use: (
      unit: WalkUnit,
      text: string,
      at: number,
      lines: () => string[],
    ) => void,
  ) {
    const reads: (Promise<Uint8Array> | undefined)[] = []
    const wanted = this.bytesOf(units, signal).map(({ unit, bytes }, k) => {
      reads[k] = bytes
      // a read that fails is thrown at its turn, or not where an earlier one is
      bytes.catch(() => {})
      return unit
    })
    for (const [k, unit] of wanted.entries()) {
      signal?.throwIfAborted()
      const bytes = await reads[k]!
      reads[k] = undefined
      const refuse = (error: unknown) => {
        this.unitBytes.delete(unit)
        throw error
      }
      const text = await unitText(bytes, unitName(unit)).catch(refuse)
      const head = `${unitHead(unit)}\n`
      const lines = () => {
        const [first, ...rest] = linesOf(text)
        try {
          checkUnit(unit, first, rest)
        } catch (error) {
          refuse(error)
        }
        return rest
      }
      if (text.startsWith(head)) {
        use(unit, text, head.length, lines)
      } else {
        use(unit, '', 0, lines)
      }
    }
  }
}
