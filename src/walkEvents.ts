import { WalkFormatError } from './walkContainer.ts'

/**
 * Events files (gfa-to-tabix's docs/events-format.md, ADR 0019): beside a
 * walk file, `<walk file>.events.gz` and its directory `.events.gz.idx`, in
 * the walk file's container. Per reference sequence a `coarse` unit of its
 * `cover` rows and its `event` rows of 100 kb or more, then a `fine` unit
 * of its other `event` rows where it has any
 */

// An events file whose `walks:Z:` is not the hash of the walk directory the
// reader holds: it was built from another walk file, or the walk file has
// changed since
export class EventsPairingError extends Error {
  override name = 'EventsPairingError'
}

/**
 * Which units `getEvents` reads: `coarse` alone, which a whole-chromosome
 * view needs, or `all`, coarse and fine, for a window that draws events
 * under 100 kb
 */
export type EventsLevel = 'coarse' | 'all'

/**
 * A run of consecutive tiles with the same haplotypes stepping the
 * reference: `haps` are numbers of the walk file's `#haplotype` lines,
 * counted from 0, ascending; empty where no haplotype is in the tiles. A
 * bound, not a count: a haplotype here steps some reference node in each
 * tile, not every base
 */
export interface EventCover {
  start: number
  end: number
  haps: number[]
}

/**
 * A place paths leave the sequence and rejoin it, by 1,000 bp or more or on
 * the other strand, stated the way round with the lesser `leavePos`.
 * `start end` is `leavePos - 1` to `rejoinPos + 1`, clipped to the
 * sequence. `haps` are the haplotypes that take it, ascending, and
 * `times[k]` how many times `haps[k]` does
 */
export interface WalkEvent {
  start: number
  end: number
  leavePos: number
  leaveStrand: '+' | '-'
  rejoinPos: number
  rejoinStrand: '+' | '-'
  ownBp: number
  missingBp: number
  haps: number[]
  times: number[]
}

export interface WalkEvents {
  length: number
  cover: EventCover[]
  events: WalkEvent[]
}

/**
 * FNV-1a 64 over `bytes`, as 16 lowercase hex digits: offset basis
 * cbf29ce484222325, prime 100000001b3, computed in two 32-bit halves
 */
export function fnv1a64(bytes: Uint8Array) {
  let hi = 0xcbf29ce4
  let lo = 0x84222325
  for (const byte of bytes) {
    lo = (lo ^ byte) >>> 0
    // (hi·2³² + lo) · (2⁴⁰ + 0x1b3), mod 2⁶⁴
    const low = lo * 0x1b3
    const carry = Math.floor(low / 0x1_0000_0000)
    hi = (Math.imul(hi, 0x1b3) + carry + (lo << 8)) >>> 0
    lo = low >>> 0
  }
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0')
}

/**
 * The `walks:Z:` of an events file's header line, checked against the
 * walk directory's bytes
 */
export function checkPairing(headerLine: string, walkDirectory: Uint8Array) {
  const fields = headerLine.split('\t')
  const stated = fields
    .find(field => field.startsWith('walks:Z:'))
    ?.slice('walks:Z:'.length)
  const hash = fnv1a64(walkDirectory)
  if (stated !== hash) {
    throw new EventsPairingError(
      stated === undefined
        ? `The events file's header line states no walks:Z:: ${JSON.stringify(headerLine.slice(0, 80))}`
        : `The events file was built from another walk file, or the walk file has changed since: it states walks:Z:${stated}, and the walk directory hashes to ${hash}`,
    )
  }
}

const TAG = /^[A-Za-z][A-Za-z0-9]*:[A-Za-z]:/

const FIXED = { cover: 5, event: 11 } as const

function decimal(text: string | undefined) {
  const value = Number(text)
  return text !== undefined && /^\d+$/.test(text) && Number.isSafeInteger(value)
    ? value
    : undefined
}

function strand(text: string | undefined) {
  return text === '+' || text === '-' ? text : undefined
}

// `haps` of a row: `.` for none, where `empty` allows it, else ascending
// numbers below `count`, each `i` or, where `repeats` allows it, `i*k` with
// k above 1
function parseHaps(
  text: string,
  count: number,
  { empty, repeats }: { empty: boolean; repeats: boolean },
) {
  const haps: number[] = []
  const times: number[] = []
  if (text === '.' && empty) {
    return { haps, times }
  }
  for (const item of text.split(',')) {
    const star = repeats ? item.indexOf('*') : -1
    const hap = decimal(star < 0 ? item : item.slice(0, star))
    const k = star < 0 ? 1 : decimal(item.slice(star + 1))
    const last = haps.at(-1)
    if (
      hap === undefined ||
      k === undefined ||
      (star >= 0 && k < 2) ||
      hap >= count ||
      (last !== undefined && hap <= last)
    ) {
      return undefined
    }
    haps.push(hap)
    times.push(k)
  }
  return { haps, times }
}

export interface EventRow {
  event: WalkEvent
  line: string
}

/**
 * The rows of one unit of `refName`, `length` bp, whose walk file has
 * `haplotypes` haplotypes. Rows of a kind other than `cover` and `event`
 * are ignored, and so are tags after a row's fixed columns. A `cover` row
 * is only in a `coarse` unit, before its event rows; event rows are in
 * order of start, end, then bytes
 */
export function parseEventsUnit(
  rows: string[],
  {
    refName,
    length,
    kind,
    haplotypes,
  }: {
    refName: string
    length: number
    kind: 'coarse' | 'fine'
    haplotypes: number
  },
) {
  const cover: EventCover[] = []
  const events: EventRow[] = []
  const refuse = (row: string, why: string) =>
    new WalkFormatError(
      `${refName}'s ${kind} unit of the events file holds a row ${why}: ${JSON.stringify(row.slice(0, 120))}`,
    )
  for (const row of rows) {
    const cols = row.split('\t')
    const rowKind = cols[3]
    if (rowKind !== 'cover' && rowKind !== 'event') {
      continue
    } else if (cols[0] !== refName) {
      throw refuse(row, `not of ${refName}`)
    }
    const fixed = FIXED[rowKind]
    if (cols.length < fixed) {
      throw refuse(
        row,
        `of fewer columns than the ${fixed} a ${rowKind} row holds`,
      )
    } else if (cols.slice(fixed).some(col => !TAG.test(col))) {
      throw refuse(row, 'with a column after its fixed ones that is no tag')
    }
    const start = decimal(cols[1])
    const end = decimal(cols[2])
    if (
      start === undefined ||
      end === undefined ||
      start > end ||
      end > length
    ) {
      throw refuse(row, `whose start and end are not within [0, ${length}]`)
    }
    if (rowKind === 'cover') {
      const parsed = parseHaps(cols[4]!, haplotypes, {
        empty: true,
        repeats: false,
      })
      const last = cover.at(-1)
      if (kind !== 'coarse' || events.length > 0) {
        throw refuse(
          row,
          'of cover where only a coarse unit holds them, before its event rows',
        )
      } else if (parsed === undefined) {
        throw refuse(
          row,
          `whose haps are not ascending haplotypes below ${haplotypes}, or .`,
        )
      } else if (start === end || (last && start < last.end)) {
        throw refuse(
          row,
          'of cover that is empty or starts before the row above it ends',
        )
      }
      cover.push({ start, end, haps: parsed.haps })
    } else {
      const leavePos = decimal(cols[4])
      const leaveStrand = strand(cols[5])
      const rejoinPos = decimal(cols[6])
      const rejoinStrand = strand(cols[7])
      const ownBp = decimal(cols[8])
      const missingBp = decimal(cols[9])
      const parsed = parseHaps(cols[10]!, haplotypes, {
        empty: false,
        repeats: true,
      })
      if (
        leavePos === undefined ||
        leaveStrand === undefined ||
        rejoinPos === undefined ||
        rejoinStrand === undefined ||
        ownBp === undefined ||
        missingBp === undefined ||
        missingBp > ownBp
      ) {
        throw refuse(
          row,
          'whose ends, strands or bp are not as an event row states them',
        )
      } else if (
        leavePos > rejoinPos ||
        (leavePos === rejoinPos && leaveStrand === '-' && rejoinStrand === '-')
      ) {
        throw refuse(row, 'not stated the way round with the lesser leavePos')
      } else if (
        start !== Math.max(leavePos - 1, 0) ||
        end !== Math.min(rejoinPos + 1, length)
      ) {
        throw refuse(
          row,
          'whose start and end are not leavePos - 1 to rejoinPos + 1',
        )
      } else if (parsed === undefined) {
        throw refuse(
          row,
          `whose haps are not ascending haplotypes below ${haplotypes}, each i or i*k`,
        )
      }
      const before = events.at(-1)
      if (
        before &&
        compareRows(
          {
            start: before.event.start,
            end: before.event.end,
            line: before.line,
          },
          { start, end, line: row },
        ) > 0
      ) {
        throw refuse(row, 'out of order of start, end and bytes')
      }
      events.push({
        event: {
          start,
          end,
          leavePos,
          leaveStrand,
          rejoinPos,
          rejoinStrand,
          ownBp,
          missingBp,
          ...parsed,
        },
        line: row,
      })
    }
  }
  return { cover, events }
}

// The order of event rows: start, end, then their bytes. Rows are ASCII but
// for the sequence name, which every row of a unit shares
function compareRows(
  a: { start: number; end: number; line: string },
  b: { start: number; end: number; line: string },
) {
  return (
    a.start - b.start ||
    a.end - b.end ||
    (a.line < b.line ? -1 : a.line > b.line ? 1 : 0)
  )
}

function eventOrder(a: EventRow, b: EventRow) {
  return compareRows(
    { start: a.event.start, end: a.event.end, line: a.line },
    { start: b.event.start, end: b.event.end, line: b.line },
  )
}

// Two units' event rows, each in row order, merged in row order
export function mergeEvents(a: EventRow[], b: EventRow[]) {
  const merged: WalkEvent[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const x = a[i]
    const y = b[j]
    if (x && (!y || eventOrder(x, y) <= 0)) {
      merged.push(x.event)
      i++
    } else if (y) {
      merged.push(y.event)
      j++
    }
  }
  return merged
}
