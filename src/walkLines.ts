import { SharedReadCache } from '@gmod/shared-read-cache'

import {
  MissingSequenceError,
  refNameLookup,
  resolveRefName,
} from './refNames.ts'
import { panSNHaplotypeOrSample, panSNMatchesPrefix } from './util.ts'
import {
  DEFAULT_CACHE_IDLE_TIMEOUT_MS,
  DEFAULT_MAX_CACHE_BYTES,
  WalkFormatError,
  once,
  raceAbort,
} from './walkContainer.ts'
import { checkPairing } from './walkEvents.ts'
import { walkHeader, walksKept } from './walkRows.ts'
import { refuseRevisited } from './walkRuns.ts'

import type {
  WalkCacheOptions,
  WalkContainer,
  WalkUnit,
} from './walkContainer.ts'
import type { Hole } from './walkDeparture.ts'

/**
 * The `changes` and `lines` units of an events file (gfa-to-tabix's
 * docs/events-format.md, "Lines"): each line of the walk file without its
 * small changes, as the numbers of the changes it takes. This module reads
 * and decodes them. lineRuns.ts makes a window's runs of them
 */

// There is no events file, or it has no lines: it was written before events
// files had them, or without. A caller reads the walk file instead
export class NoLinesError extends Error {
  override name = 'NoLinesError'
}

export interface LinesHeader {
  // the bp from which every change of a line is there, and so the least
  // threshold its runs can be folded at
  floor: number
  // changes with fewer than this many bp of reference between them were kept
  // or folded away together, so a fold has to join changes by the same distance
  apart: number
  // how many runs of N in the assemblies the walk file's lines were ended at.
  // Absent where the walk file was built with no list of them, and a change can
  // then be a gap in the assembly
  nRuns?: number
}

/** Each change of a sequence that a line takes, by number, the lesser
 * `leavePos` first: `strands` has bit 0 set where the leave is on `-` and bit
 * 1 where the rejoin is */
export interface LineChanges {
  leave: Float64Array
  rejoin: Float64Array
  own: Float64Array
  strands: Uint8Array
}

/**
 * A haplotype's lines on a sequence, by `names`, their paths, and then `start`.
 * Line r takes changes `taken[takenAt[r]]` up to `taken[takenAt[r + 1]]`, each
 * twice its number, plus 1 where it takes it the other way round. Entries
 * `foldedAt[r]` up to `foldedAt[r + 1]` are what was folded away in it, each in
 * the stretch after `foldedIn` changes. `low` and `high` bound the reference it
 * steps, jumps over or is broken across from the line before it.
 */
export interface HaplotypeLines {
  names: string[]
  start: Float64Array
  end: Float64Array
  // NaN on a contig's first line of the sequence
  missing: Float64Array
  n: Float64Array
  lead: Float64Array
  tail: Float64Array
  enter: Float64Array
  against: Uint8Array
  exit: Float64Array
  // 1 where its last stretch is read against the reference
  lastAgainst: Uint8Array
  low: Float64Array
  high: Float64Array
  takenAt: Uint32Array
  taken: Uint32Array
  foldedAt: Uint32Array
  foldedIn: Uint32Array
  foldedAdded: Float64Array
  foldedSkipped: Float64Array
}

// A sequence's holes, by start
export interface Holes {
  spans: { start: number; end: number }[]
  // the bp of the holes that lie between two places
  between: (from: number, to: number) => number
}

export function holesOn(holes: Hole[], refName: string): Holes {
  const spans = holes
    .filter(hole => hole.refName === refName)
    .map(({ start, end }) => ({ start, end }))
    .sort((a, b) => a.start - b.start)
  const before = (pos: number) => {
    let bp = 0
    for (const { start, end } of spans) {
      if (end > pos) {
        break
      }
      bp += end - start
    }
    return bp
  }
  return {
    spans,
    between: (from, to) =>
      spans.length === 0
        ? 0
        : before(Math.max(from, to)) - before(Math.min(from, to)),
  }
}

const CHANGES_COLUMNS = 4
const LINES_COLUMNS = 15

// The most a Uint32Array holds, for the numbers of a line's changes
const MAX_UINT32 = 0xffffffff

const TAG = /^[A-Za-z][A-Za-z0-9]*:[A-Za-z]:/

const COMMA = 44
const MINUS = 45
const DOT = 46

// The number in decimal over [from, to) of `text`, NaN where it is not one
function decimalAt(text: string, from: number, to: number) {
  let value = 0
  for (let i = from; i < to; i++) {
    const digit = text.charCodeAt(i) - 48
    if (digit < 0 || digit > 9) {
      return Number.NaN
    }
    value = value * 10 + digit
  }
  return to > from && Number.isSafeInteger(value) ? value : Number.NaN
}

// Where the first `count` columns of a row start, and where the last ends plus
// one; `into` is reused from row to row. False for a row of fewer, or with a
// column after them that is no tag
function columnsOf(row: string, count: number, into: number[]) {
  into[0] = 0
  let at = -1
  for (let c = 1; c <= count; c++) {
    at = row.indexOf('\t', at + 1)
    if (at < 0) {
      if (c < count) {
        return false
      }
      at = row.length
    }
    into[c] = at + 1
  }
  return (
    at >= row.length ||
    row
      .slice(at + 1)
      .split('\t')
      .every(column => TAG.test(column))
  )
}

const refusal = (refName: string, kind: string, row: string, why: string) =>
  new WalkFormatError(
    `${refName}'s ${kind} unit of the events file holds a row ${why}: ${JSON.stringify(row.slice(0, 120))}`,
  )

export function parseChanges(
  rows: string[],
  { refName, length }: { refName: string; length: number },
): LineChanges {
  const n = rows.length
  const leave = new Float64Array(n)
  const rejoin = new Float64Array(n)
  const own = new Float64Array(n)
  const strands = new Uint8Array(n)
  const columns: number[] = []
  let pos = 0
  for (let k = 0; k < n; k++) {
    const row = rows[k]!
    const whole = columnsOf(row, CHANGES_COLUMNS, columns)
    const [, c1 = 0, c2 = 0, c3 = 0, c4 = 0] = columns
    const strand = whole ? row.slice(c1, c2 - 1) : ''
    const [leaves, rejoins] = [strand.charCodeAt(0), strand.charCodeAt(1)]
    pos += decimalAt(row, 0, c1 - 1)
    leave[k] = pos
    rejoin[k] = pos + decimalAt(row, c2, c3 - 1)
    own[k] = decimalAt(row, c3, c4 - 1)
    strands[k] = (leaves === MINUS ? 1 : 0) | (rejoins === MINUS ? 2 : 0)
    if (
      !/^[+-][+-]$/.test(strand) ||
      !(rejoin[k]! <= length) ||
      Number.isNaN(own[k])
    ) {
      throw refusal(
        refName,
        'changes',
        row,
        `that is not a change within [0, ${length}]`,
      )
    }
  }
  return { leave, rejoin, own, strands }
}

// The numbers of a comma-separated list over [from, to) of `text` pushed to
// `into`, none for `.`; false where one is not a number
function pushList(text: string, from: number, to: number, into: number[]) {
  if (to - from === 1 && text.charCodeAt(from) === DOT) {
    return true
  }
  let value = 0
  let digits = 0
  let negative = false
  for (let i = from; i <= to; i++) {
    const code = i < to ? text.charCodeAt(i) : COMMA
    if (code === COMMA) {
      if (digits === 0) {
        return false
      }
      into.push(negative ? -value : value)
      value = 0
      digits = 0
      negative = false
    } else if (code === MINUS && digits === 0 && !negative) {
      negative = true
    } else if (code >= 48 && code <= 57) {
      value = value * 10 + code - 48
      digits++
    } else {
      return false
    }
  }
  return true
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// A string with bytes of its own. A slice of a row keeps the text of the whole
// unit in memory for as long as it is held
const copied = (text: string) => decoder.decode(encoder.encode(text))

const NUMBERS = [
  'start',
  'end',
  'missing',
  'n',
  'lead',
  'tail',
  'enter',
  'exit',
] as const

// The column each of NUMBERS is in, from 0
const COLUMN_OF = [2, 3, 4, 5, 6, 7, 8, 10] as const

/**
 * A haplotype's rows of a `lines` unit, decoded and followed from one end to
 * the other: each change leaves where and how the line reads the reference, and
 * the bp add up to the row's `end`. A row that does not is refused
 */
export function parseLines(
  rows: string[],
  {
    refName,
    changes,
    holes,
  }: { refName: string; changes: LineChanges; holes: Holes },
): HaplotypeLines {
  const refuse = (row: string, why: string) =>
    refusal(refName, 'lines', row, why)
  const n = rows.length
  const parsed = rows.map(row => {
    const columns: number[] = []
    if (!columnsOf(row, LINES_COLUMNS, columns)) {
      throw refuse(
        row,
        `of fewer columns than the ${LINES_COLUMNS} it holds, or with one after them that is no tag`,
      )
    }
    const at = (c: number) => decimalAt(row, columns[c]!, columns[c + 1]! - 1)
    return { row, columns, name: row.slice(0, columns[1]! - 1), start: at(2) }
  })
  parsed.sort(
    (a, b) =>
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || a.start - b.start,
  )
  const numbers = {
    start: new Float64Array(n),
    end: new Float64Array(n),
    missing: new Float64Array(n),
    n: new Float64Array(n),
    lead: new Float64Array(n),
    tail: new Float64Array(n),
    enter: new Float64Array(n),
    exit: new Float64Array(n),
    low: new Float64Array(n),
    high: new Float64Array(n),
  }
  const against = new Uint8Array(n)
  const lastAgainst = new Uint8Array(n)
  const takenAt = new Uint32Array(n + 1)
  const foldedAt = new Uint32Array(n + 1)
  const taken: number[] = []
  const foldedIn: number[] = []
  const added: number[] = []
  const skipped: number[] = []
  parsed.forEach(({ row, columns, name }, r) => {
    const from = (c: number) => columns[c]!
    const to = (c: number) => columns[c + 1]! - 1
    NUMBERS.forEach((key, i) => {
      const c = COLUMN_OF[i]!
      const none =
        (key === 'missing' || key === 'n') && row.slice(from(c), to(c)) === '.'
      const value = none ? Number.NaN : decimalAt(row, from(c), to(c))
      if (Number.isNaN(value) && !none) {
        throw refuse(row, `whose ${key} is not a number`)
      }
      numbers[key][r] = value
    })
    const strand = row.slice(from(9), to(9))
    if (strand !== '+' && strand !== '-') {
      throw refuse(row, 'whose strand is not + or -')
    }
    against[r] = strand === '-' ? 1 : 0
    const later = parsed[r - 1]?.name === name
    if (Number.isNaN(numbers.missing[r]) === later) {
      throw refuse(
        row,
        later
          ? "that states no missingBp, and is not its contig's first"
          : "that states a missingBp, and is its contig's first",
      )
    }
    const firstTaken = taken.length
    const firstFolded = foldedIn.length
    if (
      !pushList(row, from(11), to(11), taken) ||
      !pushList(row, from(12), to(12), foldedIn) ||
      !pushList(row, from(13), to(13), added) ||
      !pushList(row, from(14), to(14), skipped) ||
      added.length !== foldedIn.length ||
      skipped.length !== foldedIn.length
    ) {
      throw refuse(row, 'whose lists are not numbers, or not of one length')
    }
    follow(r, firstTaken, firstFolded, row)
    takenAt[r + 1] = taken.length
    foldedAt[r + 1] = foldedIn.length
  })
  // the line of `row` from its `start` to its `end`, its changes and folded
  // places made absolute
  function follow(
    r: number,
    firstTaken: number,
    firstFolded: number,
    row: string,
  ) {
    const places = foldedIn.length
    for (let f = firstFolded; f < places; f++) {
      const before = f > firstFolded ? foldedIn[f - 1]! : 0
      if (!(foldedIn[f]! >= (f > firstFolded ? 1 : 0))) {
        throw refuse(row, 'whose foldedAt is out of order')
      }
      foldedIn[f] = foldedIn[f]! + before
    }
    if (
      places > firstFolded &&
      foldedIn[places - 1]! > taken.length - firstTaken
    ) {
      throw refuse(row, 'with bp folded away past its last stretch')
    }
    let pos = numbers.enter[r]!
    let reads = against[r]!
    let hap = numbers.start[r]! + numbers.lead[r]!
    let low = pos
    let high = pos
    let f = firstFolded
    let number = 0
    const stretch = (k: number, to: number) => {
      const bp = (reads === 1 ? pos - to : to - pos) - holes.between(pos, to)
      if (!(bp > 0)) {
        throw refuse(row, `whose stretch ${k} ends where it starts, or before`)
      }
      hap += bp
      if (f < places && foldedIn[f] === k) {
        hap += added[f]! - skipped[f]!
        f++
      }
      low = Math.min(low, to)
      high = Math.max(high, to)
    }
    for (let t = firstTaken; t < taken.length; t++) {
      const item = taken[t]!
      const turned = item & 1
      number += (item - turned) / 2
      if (!(number >= 0 && number < changes.leave.length)) {
        throw refuse(row, 'that takes a change the changes unit does not hold')
      }
      taken[t] = number * 2 + turned
      const strands = changes.strands[number]!
      const leaves = turned ? changes.rejoin[number]! : changes.leave[number]!
      const leavesOn = turned ? 1 - (strands >> 1) : strands & 1
      if (leavesOn !== reads) {
        throw refuse(
          row,
          `whose change ${t - firstTaken} leaves on the strand it does not read`,
        )
      }
      stretch(t - firstTaken, leaves)
      pos = turned ? changes.leave[number]! : changes.rejoin[number]!
      reads = turned ? 1 - (strands & 1) : strands >> 1
      hap += changes.own[number]!
      low = Math.min(low, pos)
      high = Math.max(high, pos)
    }
    stretch(taken.length - firstTaken, numbers.exit[r]!)
    lastAgainst[r] = reads
    if (hap + numbers.tail[r]! !== numbers.end[r]) {
      throw refuse(
        row,
        `whose bp come to ${hap + numbers.tail[r]!} on the contig, not to its end`,
      )
    }
    if (!Number.isNaN(numbers.missing[r])) {
      const own =
        numbers.start[r]! +
        numbers.lead[r]! -
        (numbers.end[r - 1]! - numbers.tail[r - 1]!)
      if (!(
        own >= numbers.missing[r]! && numbers.missing[r]! >= numbers.n[r]!
      )) {
        throw refuse(
          row,
          'with more bp missing before it than lie between it and the row before',
        )
      }
      low = Math.min(low, numbers.exit[r - 1]!)
      high = Math.max(high, numbers.exit[r - 1]!)
    }
    numbers.low[r] = low
    numbers.high[r] = high
  }
  if (2 * changes.leave.length > MAX_UINT32) {
    throw new WalkFormatError(
      `${refName}'s changes unit of the events file holds ${changes.leave.length} rows, more than this reader numbers`,
    )
  }
  return {
    names: parsed.map(({ name }) => copied(name)),
    ...numbers,
    against,
    lastAgainst,
    takenAt,
    taken: Uint32Array.from(taken),
    foldedAt,
    foldedIn: Uint32Array.from(foldedIn),
    foldedAdded: Float64Array.from(added),
    foldedSkipped: Float64Array.from(skipped),
  }
}

/**
 * An events file's `floor:i:`, `apart:i:` and `nRuns:i:`, or undefined where its
 * header line states no `floor:i:` and it has no lines
 */
export function linesHeader(line: string): LinesHeader | undefined {
  const fields = line.split('\t')
  const stated = (tag: string) => {
    const text = fields
      .find(field => field.startsWith(`${tag}:i:`))
      ?.slice(tag.length + 3)
    const value =
      text === undefined ? undefined : decimalAt(text, 0, text.length)
    if (Number.isNaN(value)) {
      throw new WalkFormatError(
        `The events file's header line states ${tag}:i:${text}, which is not a count: ${line}`,
      )
    }
    return value
  }
  const floor = stated('floor')
  const apart = stated('apart')
  const nRuns = stated('nRuns')
  if (floor === undefined) {
    return undefined
  } else if (apart === undefined) {
    throw new WalkFormatError(
      `The events file's header line states a floor:i: and no apart:i:: ${line}`,
    )
  }
  return { floor, apart, ...(nRuns === undefined ? {} : { nRuns }) }
}

// What an array holds beside its numbers, and a path's name with its place in
// the list, about, by the heap that 22 sequences of HPRC free
const ARRAY_BYTES = 200
const NAME_BYTES = 64

// What a decoded unit or haplotype holds in memory, about
export function bytesOf(held: LineChanges | HaplotypeLines) {
  let bytes = 'names' in held ? NAME_BYTES * held.names.length : 0
  for (const column of Object.values(held) as unknown[]) {
    bytes += ARRAY_BYTES + (ArrayBuffer.isView(column) ? column.byteLength : 0)
  }
  return bytes
}

interface LinesOpened {
  header: LinesHeader | undefined
  references: string[]
  haplotypes: string[]
  holes: Hole[]
  sequences: string[]
}

interface LinesText {
  changes: LineChanges
  byHaplotype: Map<string, string[]>
}

export interface SequenceLines {
  header: LinesHeader
  refName: string
  length: number
  holes: Holes
  changes: LineChanges
  lines: HaplotypeLines[]
  keep: ((name: string) => boolean) | undefined
}

/**
 * Reads the lines of an events file. A sequence's two units are fetched by one
 * request and kept decoded, the changes and each haplotype apart, within the
 * bounds of the cache options, as their compressed bytes are. A haplotype not
 * asked for is not decoded. It makes no stat() call
 */
export class LinesReader {
  private readonly walks: WalkContainer
  private readonly events: WalkContainer | undefined
  private readonly changes: SharedReadCache<string, LineChanges>
  private readonly haplotypes: SharedReadCache<string, HaplotypeLines>
  // the text of a sequence's units, let go once the calls that need it have it
  private readonly texts = new SharedReadCache<string, LinesText>()

  constructor(
    walks: WalkContainer,
    events: WalkContainer | undefined,
    {
      maxCacheBytes = DEFAULT_MAX_CACHE_BYTES,
      cacheIdleTimeoutMs = DEFAULT_CACHE_IDLE_TIMEOUT_MS,
      cacheBudget,
    }: WalkCacheOptions,
  ) {
    this.walks = walks
    this.events = events
    const bounds = {
      sizeOf: bytesOf,
      maxSize: maxCacheBytes,
      idleTimeoutMs: typeof setInterval === 'function' ? cacheIdleTimeoutMs : 0,
      budget: cacheBudget,
    }
    this.changes = new SharedReadCache<string, LineChanges>(bounds)
    this.haplotypes = new SharedReadCache<string, HaplotypeLines>(bounds)
  }

  clearCache() {
    this.changes.clear()
    this.haplotypes.clear()
  }

  // Both files' directories and headers, once they are found to be a pair
  private readonly open = once(async (): Promise<LinesOpened> => {
    const [[line = ''], directory, walkLines, sequences] = await Promise.all([
      this.events!.headerLines(),
      this.walks.directoryBytes(),
      this.walks.headerLines(),
      this.walks.sequenceNames(),
    ])
    checkPairing(line, directory)
    const { references, haplotypes, holes, revisited } = walkHeader(walkLines)
    const refused = refuseRevisited(revisited)
    if (refused) {
      throw refused
    }
    return {
      header: linesHeader(line),
      references,
      haplotypes,
      holes,
      sequences,
    }
  })

  // The header's tags, or undefined where there is no events file or it has
  // no lines
  async header(signal?: AbortSignal) {
    return this.events
      ? (await raceAbort(this.open(), signal)).header
      : undefined
  }

  /**
   * The lines on a sequence of the haplotypes that `haplotypes` names by PanSN
   * prefix, of every one where it names none, with the changes they take
   */
  async read(
    refName: string,
    {
      haplotypes,
      referenceSample,
      signal,
    }: {
      haplotypes?: string[]
      referenceSample?: string
      signal?: AbortSignal
    },
  ): Promise<SequenceLines> {
    const { events } = this
    if (!events) {
      throw new NoLinesError(
        'The WalkFile was opened with no events file, whose lines these runs are read from',
      )
    }
    const opened = await raceAbort(this.open(), signal)
    const { header, sequences } = opened
    if (!header) {
      throw new NoLinesError(
        'The events file has no lines: its header states no floor:i:. gfa-to-tabix events writes them, from the version that added them on',
      )
    }
    const sample = referenceSample ?? opened.references[0] ?? ''
    const name = resolveRefName(refNameLookup(sequences), sample, refName)
    if (name === undefined) {
      throw new MissingSequenceError(refName, sample, sequences)
    }
    const { length, units } = await raceAbort(
      events.sequenceTable(name),
      signal,
    )
    const [changesUnit, linesUnit] = ['changes', 'lines'].map(kind =>
      units.find(unit => unit.kind === kind),
    )
    if (!changesUnit || !linesUnit) {
      throw new WalkFormatError(
        `The events file's header states a floor:i:, and it has no ${changesUnit ? 'lines' : 'changes'} unit for ${name}`,
      )
    }
    const holes = holesOn(opened.holes, name)
    const text = (reading: AbortSignal) =>
      this.texts.get(name, reading, fetching =>
        this.readText(events, [changesUnit, linesUnit], {
          refName: name,
          length,
          listed: opened.haplotypes,
          signal: fetching,
        }),
      )
    const keep = walksKept(haplotypes, name)
    const wanted = opened.haplotypes.filter(
      haplotype =>
        keep === undefined ||
        keep(haplotype) ||
        haplotypes?.some(prefix => panSNMatchesPrefix(prefix, haplotype)) ===
          true,
    )
    try {
      const [changes, ...lines] = await Promise.all([
        this.changes.get(
          name,
          signal,
          async reading => (await text(reading)).changes,
        ),
        ...wanted.map(haplotype =>
          this.haplotypes.get(
            `${name}\t${haplotype}`,
            signal,
            async reading => {
              const { changes: taken, byHaplotype } = await text(reading)
              try {
                return parseLines(byHaplotype.get(haplotype) ?? [], {
                  refName: name,
                  changes: taken,
                  holes,
                })
              } catch (error) {
                events.forget(linesUnit)
                throw error
              }
            },
          ),
        ),
      ])
      return { header, refName: name, length, holes, changes, lines, keep }
    } finally {
      this.texts.delete(name)
    }
  }

  private async readText(
    events: WalkContainer,
    units: [WalkUnit, WalkUnit],
    {
      refName,
      length,
      listed,
      signal,
    }: {
      refName: string
      length: number
      listed: string[]
      signal: AbortSignal
    },
  ): Promise<LinesText> {
    const [changesRows = [], linesRows = []] = await events.read(units, signal)
    try {
      const changes = parseChanges(changesRows, { refName, length })
      const byHaplotype = new Map(listed.map(name => [name, [] as string[]]))
      for (const row of linesRows) {
        const path = row.slice(0, Math.max(0, row.indexOf('\t')))
        const rows = byHaplotype.get(panSNHaplotypeOrSample(path))
        if (!rows) {
          throw refusal(
            refName,
            'lines',
            row,
            'of a path under no #haplotype line of the walk file',
          )
        }
        rows.push(row)
      }
      return { changes, byHaplotype }
    } catch (error) {
      for (const unit of units) {
        events.forget(unit)
      }
      throw error
    }
  }
}
