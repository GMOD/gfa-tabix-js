import { createHash } from 'node:crypto'
import { crc32, deflateRawSync } from 'node:zlib'

import { BlobFile } from 'generic-filehandle2'

import { ownRuns } from './ownRuns.ts'
import { departureStretch } from './walkDeparture.ts'
import { WalkFile } from './walkFile.ts'
import { GAP_KINDS } from './walkGaps.ts'
import { isPlaceholder, runName } from './walkRows.ts'
import { END_KINDS } from './walkRuns.ts'

import type { DepartureTable, GraphTables } from './util.ts'
import type { WalkFilehandle, WalkUnit } from './walkContainer.ts'
import type {
  CountsForRangeOptions,
  CutForRangeOptions,
  GraphForRangeOptions,
  RunsForRangeOptions,
} from './walkFile.ts'
import type { WalkRuns } from './walkRuns.ts'
import type { FilehandleOptions } from 'generic-filehandle2'
import type { Hash } from 'node:crypto'

type Cut = Awaited<ReturnType<WalkFile['getCutForRange']>>

// A WalkFile that reads no walk in full unless a call says which, for the
// tests of what a read builds from abridged rows
export class HollowWalkFile extends WalkFile {
  override getCutForRange(
    refName: string,
    start: number,
    end: number,
    opts: CutForRangeOptions = {},
  ) {
    return super.getCutForRange(refName, start, end, {
      ...opts,
      unabridged: opts.unabridged ?? 'none',
    })
  }

  override getGraphForRange(
    refName: string,
    start: number,
    end: number,
    opts: GraphForRangeOptions = {},
  ) {
    return super.getGraphForRange(refName, start, end, {
      ...opts,
      unabridged: opts.unabridged ?? 'none',
    })
  }

  override getCountsForRange(
    refName: string,
    start: number,
    end: number,
    opts: CountsForRangeOptions = {},
  ) {
    return super.getCountsForRange(refName, start, end, {
      ...opts,
      unabridged: opts.unabridged ?? 'none',
    })
  }

  override getRunsForRange(
    refName: string,
    start: number,
    end: number,
    opts: RunsForRangeOptions = {},
  ) {
    return super.getRunsForRange(refName, start, end, {
      ...opts,
      unabridged: opts.unabridged ?? 'none',
    })
  }
}

// Every read `data` makes from here on, as its byte range
export function readsOf(data: WalkFilehandle) {
  const read = data.read.bind(data)
  const reads: { position: number; length: number }[] = []
  data.read = (length, position, opts) => {
    reads.push({ position, length })
    return read(length, position, opts)
  }
  return reads
}

// The units of a sequence's table that `reads` fetched, each as often as read
export const unitsRead = (
  units: WalkUnit[],
  reads: { position: number; length: number }[],
) =>
  reads.flatMap(({ position, length }) =>
    units.filter(u => u.offset >= position && u.offset < position + length),
  )

export const bytesRead = (reads: { length: number }[]) =>
  reads.reduce((sum, read) => sum + read.length, 0)

// The byte ranges `reads` cover, merged where they touch or overlap
export function rangesRead(reads: { position: number; length: number }[]) {
  const ranges: { start: number; end: number }[] = []
  for (const { position, length } of [...reads].sort(
    (a, b) => a.position - b.position,
  )) {
    const last = ranges.at(-1)
    if (last && position <= last.end) {
      last.end = Math.max(last.end, position + length)
    } else {
      ranges.push({ start: position, end: position + length })
    }
  }
  return ranges
}

// Each placeholder of a cut as its id and its run's name: a node flagged one
// by the stretch it states, and a placeholder step of a fragment by where the
// fragment walks it
export function placeholderRuns(cut: Cut) {
  const runs: [number, string][] = []
  for (const [id, node] of cut.graph.nodes) {
    if (node.placeholder) {
      runs.push([id, runName(node.refName, node.start, node.end)])
    }
  }
  for (const f of cut.fragments) {
    let at = f.hapStart
    for (const id of f.ids) {
      const node = cut.graph.nodes.get(id)
      const end = at + (node ? node.end - node.start : Number.NaN)
      if (isPlaceholder(id) && !Number.isNaN(end)) {
        runs.push([id, runName(f.name, at, end)])
      }
      at = end
    }
  }
  return runs
}

// The placeholders whose id stands for another run too, or whose run has
// another id too
export function idsNotOneToOne(runs: [number, string][]) {
  const runOf = new Map<number, string>()
  const idOf = new Map<string, number>()
  const out = new Set<string>()
  for (const [id, run] of runs) {
    const heldRun = runOf.get(id) ?? run
    const heldId = idOf.get(run) ?? id
    if (heldRun !== run || heldId !== id) {
      out.add(`${id} ${run}, beside ${heldId} ${heldRun}`)
    }
    runOf.set(id, heldRun)
    idOf.set(run, heldId)
  }
  return [...out]
}

// What a cut returns and the tables it makes
export function cutFacts(
  cut: Cut,
  tables = cut.graph.tables(cut.kept, cut.fragments, cut.departures, cut.gaps),
) {
  return {
    tables,
    kept: [...cut.kept],
    nodes: [...cut.graph.nodes],
    fragments: cut.fragments,
    departures: cut.departures,
    gaps: cut.gaps,
    placeholders: cut.placeholders,
  }
}

function hashInto(hash: Hash, value: unknown) {
  if (ArrayBuffer.isView(value)) {
    hash.update(`${value.constructor.name} ${value.byteLength}:`)
    hash.update(
      new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
    )
  } else if (Array.isArray(value)) {
    hash.update(`[${value.length}:`)
    for (const item of value) {
      hashInto(hash, item)
    }
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      hash.update(`{${key}:`)
      hashInto(hash, item)
    }
    hash.update('}')
  } else {
    hash.update(`${typeof value} ${String(value)};`)
  }
}

// The same for two values only where they are the same, byte for byte
export function digestOf(value: unknown) {
  const hash = createHash('sha256')
  hashInto(hash, value)
  return hash.digest('hex')
}

// Each walk of a cut's tables, its name and then each step as its node's name
// and where the step lies on the reference
export const walkPlaces = ({ nodes, walks }: GraphTables) =>
  walks.names.map((name, p) => {
    const from = walks.offsets[p]!
    const steps = Array.from(
      walks.steps.subarray(from, walks.offsets[p + 1]),
      (node, k) => `${nodes.names[node]}@${walks.refStarts![from + k]}`,
    )
    return `${name} ${steps.join(' ')}`
  })

// The GFA a cut's tables stand for, as @jbrowse/bandage-core writes it
export function graphTablesGFA({ nodes, links, walks }: GraphTables) {
  const { names } = nodes
  const lines = ['H\tVN:Z:1.1']
  for (let i = 0; i < nodes.lengths.length; i++) {
    const ref = nodes.refs[i]!
    const stable =
      ref < 0
        ? ''
        : `\tSN:Z:${nodes.refNames[ref]}\tSO:i:${nodes.starts[i]}\tSR:i:${nodes.ranks[i]}`
    lines.push(`S\t${names[i]}\t*\tLN:i:${nodes.lengths[i]}${stable}`)
  }
  for (let i = 0; i < links.from.length; i++) {
    const strands = links.strands[i]!
    lines.push(
      `L\t${names[links.from[i]!]}\t${strands & 1 ? '-' : '+'}\t${names[links.to[i]!]}\t${strands & 2 ? '-' : '+'}\t0M`,
    )
  }
  for (let p = 0; p < walks.names.length; p++) {
    const [sample, haplotype, ...contig] = walks.names[p]!.split('#')
    let body = ''
    for (let s = walks.offsets[p]!; s < walks.offsets[p + 1]!; s++) {
      body += (walks.reversed[s]! !== 0 ? '<' : '>') + names[walks.steps[s]!]
    }
    lines.push(
      `W\t${sample}\t${haplotype}\t${contig.join('#')}\t${walks.starts[p]}\t${walks.ends[p]}\t${body}`,
    )
  }
  return lines.join('\n')
}

const BGZF_BLOCK = 0xff00
const hex = (text: string) =>
  Uint8Array.from(text.match(/../g) ?? [], byte => parseInt(byte, 16))
const BGZF_HEADER = hex('1f8b08040000000000ff060042430200')
const BGZF_EOF = hex('1f8b08040000000000ff0600424302001b0003000000000000000000')

// `text` as BGZF blocks, as gfa-to-tabix writes a unit
export function bgzf(text: string) {
  const data = new TextEncoder().encode(text)
  const blocks: Uint8Array<ArrayBuffer>[] = []
  for (let at = 0; at < data.length; at += BGZF_BLOCK) {
    const piece = data.subarray(at, at + BGZF_BLOCK)
    const deflated = deflateRawSync(piece)
    const block = new Uint8Array(26 + deflated.length)
    block.set(BGZF_HEADER)
    block.set(deflated, 18)
    const view = new DataView(block.buffer)
    view.setUint16(16, block.length - 1, true)
    view.setUint32(18 + deflated.length, crc32(piece), true)
    view.setUint32(22 + deflated.length, piece.length, true)
    blocks.push(block)
  }
  return blocks
}

const lengthOf = (blocks: Uint8Array[]) =>
  blocks.reduce((sum, block) => sum + block.length, 0)

// A file whose bytes past `from` lie `gap` further on than the blob holds them
class GappedFile extends BlobFile {
  private readonly from: number
  private readonly gap: number

  constructor(blob: Blob, from: number, gap: number) {
    super(blob)
    this.from = from
    this.gap = gap
  }

  override read(length: number, position: number, opts?: FilehandleOptions) {
    return super.read(
      length,
      position < this.from ? position : position - this.gap,
      opts,
    )
  }

  override async stat() {
    const { size } = await super.stat()
    return { size: size + this.gap }
  }
}

// A detail or blocks unit's key, `kind name`, as its kind, its name, its
// tile's start and its detail number, a blocks unit after its tile's details
function movedUnit(key: string) {
  const [kind = '', name = ''] = key.split(' ')
  const [tileStart, detail = Infinity] = name.split(':').map(Number)
  return { kind, name, tileStart: tileStart ?? 0, detail }
}

const spanOf = (cols: string[]) =>
  (cols[9] ?? '').split(',').reduce((end, n) => end + Number(n), +cols[5]!)

/**
 * A format 8 walk file in memory from `lines`, each space-separated: the
 * header's `#` lines; tile rows as `seq tile kind ...`, a tile's rows from
 * `kind` on under its nominal start; and departure lines as the file holds
 * them, `seq start end departure ...`, each filed in every block of the
 * tile size it overlaps; a detail unit's rows as `seq tile:detail start end
 * kind ...`; and a blocks unit's as `seq tile start end blocks ...`. A
 * tile's extent is its ref rows' span, and each of its lines states that
 * extent, but an abridged row its blocks row's span; every inline tile has
 * ref rows. A detail or blocks unit's extent
 * is its rows' span, and its units follow the sequence's tiles and
 * departure blocks. `reversed` writes a sequence's tiles and departure
 * blocks last first, `gap` puts that many bytes the file never reads
 * between the header and the first unit, and `apart` a unit of a kind no
 * reader knows after each detail unit, so no two of them touch.
 */
// A WalkFile of a walk file's data and directory, as walkFileOf makes them
export const walkFileFrom = ({
  data,
  directory,
}: {
  data: WalkFilehandle
  directory: WalkFilehandle
}) => new HollowWalkFile({ walksFilehandle: data, idxFilehandle: directory })

export function walkFileOf(
  lines: string[],
  { reversed = false, gap = 0, apart = false } = {},
) {
  const rows = lines.map(line => line.split(' '))
  const header = rows.filter(r => r[0]!.startsWith('#')).map(r => r.join('\t'))
  const tile = Number(/tile:i:(\d+)/.exec(header[0] ?? '')?.[1] ?? 65536)
  const body = rows.filter(r => !r[0]!.startsWith('#'))
  const sequences = [...new Set(body.map(r => r[0]!))]
  const parts = bgzf(`${header.join('\n')}\n`)
  const headerLength = lengthOf(parts)
  let offset = headerLength + gap
  const directory = [`#header\t0\t${headerLength}`]
  const units: WalkUnit[] = []
  const write = (text: string) => {
    const blocks = bgzf(text)
    const length = lengthOf(blocks)
    for (const block of blocks) {
      parts.push(block)
    }
    offset += length
    return { offset: offset - length, length }
  }
  for (const seq of sequences) {
    const items: { start: number; order: number; unit: () => WalkUnit }[] = []
    const tiles = new Map<number, string[][]>()
    const blocks = new Map<number, string[]>()
    // the rows of each detail and blocks unit, by kind and name
    const moved = new Map<string, string[][]>()
    for (const r of body.filter(row => row[0] === seq)) {
      if (r[1]!.includes(':') || r[4] === 'blocks') {
        const key = `${r[4] === 'blocks' ? 'blocks' : 'detail'} ${r[1]}`
        moved.set(key, [...(moved.get(key) ?? []), [seq, ...r.slice(2)]])
      } else if (Number.isNaN(Number(r[2]))) {
        tiles.set(+r[1]!, [...(tiles.get(+r[1]!) ?? []), r])
      } else {
        for (
          let at = Math.floor(+r[1]! / tile) * tile;
          at < +r[2]!;
          at += tile
        ) {
          blocks.set(at, [...(blocks.get(at) ?? []), r.join('\t')])
        }
      }
    }
    // an abridged row states its piece's span, which its blocks row gives
    const spans = new Map(
      body
        .filter(r => r[0] === seq && r[4] === 'blocks')
        .map(r => [[r[5], r[6], r[7]].join(' '), [r[2]!, r[3]!]]),
    )
    for (const [start, tileRows] of tiles) {
      const refs = tileRows.filter(r => r[2] === 'ref')
      const lo = refs.reduce((at, r) => Math.min(at, +r[5]!), Infinity)
      const hi = refs.reduce((at, r) => Math.max(at, spanOf(r)), -Infinity)
      items.push({
        start,
        order: 0,
        unit: () => {
          const text = [
            ['#unit', seq, lo, hi, 'tile', start],
            ...tileRows.map(r => [
              seq,
              ...(r[2] === 'abridged'
                ? (spans.get([r[3], r[4], r[6]].join(' ')) ?? [lo, hi])
                : [lo, hi]),
              ...r.slice(2),
            ]),
          ]
          const at = write(`${text.map(c => c.join('\t')).join('\n')}\n`)
          const unit = { refName: seq, start: lo, end: hi, kind: 'tile' }
          return { ...unit, name: String(start), ...at }
        },
      })
    }
    for (const [start, blockLines] of blocks) {
      items.push({
        start,
        order: 1,
        unit: () => {
          const head = ['#unit', seq, start, start + tile, 'departures', '.']
          const at = write(`${[head.join('\t'), ...blockLines].join('\n')}\n`)
          const unit = { refName: seq, start, end: start + tile }
          return { ...unit, kind: 'departures', name: '.', ...at }
        },
      })
    }
    items.sort((a, b) =>
      reversed
        ? b.start - a.start || b.order - a.order
        : a.start - b.start || a.order - b.order,
    )
    const held = items.map(item => item.unit())
    for (const [key, unitRows] of [...moved].sort(
      ([a], [b]) =>
        movedUnit(a).tileStart - movedUnit(b).tileStart ||
        movedUnit(a).detail - movedUnit(b).detail,
    )) {
      const { kind, name } = movedUnit(key)
      const lo = unitRows.reduce((at, r) => Math.min(at, +r[1]!), Infinity)
      const hi = unitRows.reduce((at, r) => Math.max(at, +r[2]!), -Infinity)
      const text = [['#unit', seq, lo, hi, kind, name], ...unitRows]
      const at = write(`${text.map(c => c.join('\t')).join('\n')}\n`)
      held.push({ refName: seq, start: lo, end: hi, kind, name, ...at })
      if (apart && kind === 'detail') {
        const filler = write(`#unit\t${seq}\t${lo}\t${hi}\tfiller\t${name}\n`)
        held.push({
          refName: seq,
          start: lo,
          end: hi,
          ...filler,
          kind: 'filler',
          name,
        })
      }
    }
    for (const unit of held) {
      units.push(unit)
    }
    const end = held.reduce((at, u) => Math.max(at, u.end), 0)
    const table = write(
      `${[
        ['#unit', seq, 0, end, 'table', '.'],
        ...(gap > 0 && seq === sequences[0]
          ? [['#entry', seq, 0, 0, 'filler', '.', headerLength, gap]]
          : []),
        ...held.map(u => [
          '#entry',
          seq,
          u.start,
          u.end,
          u.kind,
          u.name,
          u.offset,
          u.length,
        ]),
      ]
        .map(c => c.join('\t'))
        .join('\n')}\n`,
    )
    directory.push(`${seq}\t${table.offset}\t${table.length}`)
  }
  parts.push(BGZF_EOF)
  const index = `${header[0]}\tbytes:i:${lengthOf(parts) + gap}\n${directory.join('\n')}\n`
  return {
    data: new GappedFile(new Blob(parts), headerLength, gap),
    directory: new BlobFile(new Blob([index])),
    units,
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isList = (value: unknown): value is unknown[] => Array.isArray(value)

const listOf = (value: unknown) =>
  isList(value)
    ? value
    : value instanceof Float64Array ||
        value instanceof Int32Array ||
        value instanceof Uint8Array
      ? Array.from(value)
      : undefined

// The first place two values differ, as a path and the two values there
export function firstDifference(
  a: unknown,
  b: unknown,
  path = '',
): string | undefined {
  const listA = listOf(a)
  const listB = listOf(b)
  let found: string | undefined
  if (listA && listB) {
    for (
      let k = 0;
      found === undefined && k < Math.max(listA.length, listB.length);
      k++
    ) {
      found = firstDifference(listA[k], listB[k], `${path}[${k}]`)
    }
  } else if (isObject(a) && isObject(b) && !listA && !listB) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      found ??= firstDifference(a[key], b[key], `${path}.${key}`)
    }
  } else if (!Object.is(a, b)) {
    found = `${path}: ${JSON.stringify(a)} against ${JSON.stringify(b)}`
  }
  return found
}

// A fragment's first stretch's rejoin breakpoint and its last's leave
export function runsBreaks({ walks, stretches }: WalkRuns, p: number) {
  const first = walks.offsets[p]!
  const last = walks.offsets[p + 1]! - 1
  const end = (k: number) => stretches.starts[k]! + stretches.bp[k]!
  return {
    first:
      stretches.against[first] === 1 ? end(first) : stretches.starts[first]!,
    last: stretches.against[last] === 1 ? stretches.starts[last]! : end(last),
  }
}

interface Segment {
  kind: string
  start: number
  end: number
  missingBp: number
  before: number
  after: number
}

/**
 * Each fragment end of `runs` held to the cut's gap rows beside it: an end
 * that rejoins covers its own bp past the fragment with that row, every
 * `own` segment there of its missingBp, and where an `unread` segment
 * follows that bp, the row states the end's breakpoint there; an end where
 * the walk has no step on the reference has only bp the cut read and kept out past it; at the drawn
 * edge, an `unread` segment beside the fragment starts at its breakpoint
 */
export function endsAgainstGaps(runs: WalkRuns, tables: GraphTables) {
  const gaps = tables.gaps!
  const checked = new Map<string, number>()
  const mismatches: string[] = []
  const tally = (what: string, holds: boolean, where: string) => {
    checked.set(what, (checked.get(what) ?? 0) + 1)
    if (!holds) {
      mismatches.push(`${what}: ${where}`)
    }
  }
  const segmentsOf = (g: number) => {
    const out: Segment[] = []
    let at = gaps.starts[g]!
    for (
      let s = gaps.segmentOffsets[g]!;
      s < gaps.segmentOffsets[g + 1]!;
      s++
    ) {
      const bp = gaps.segments.bp[s]!
      out.push({
        kind: GAP_KINDS[gaps.segments.kinds[s]!]!,
        start: at,
        end: at + bp,
        missingBp: gaps.segments.missingBp[s]!,
        before: gaps.segments.before[s]!,
        after: gaps.segments.after[s]!,
      })
      at += bp
    }
    return out
  }
  const rowOf = (p: number, edge: (e: number) => boolean) => {
    const g = gaps.names.findIndex(
      (_, k) => gaps.walks[k] === p && edge(gaps.edges[k]!),
    )
    return g < 0 ? undefined : g
  }
  const { walks } = runs
  walks.names.forEach((name, p) => {
    if (name !== runs.refName) {
      const where = `${name} ${walks.starts[p]}-${walks.ends[p]}`
      const breaks = runsBreaks(runs, p)
      const firstOfWalk = p === 0 || walks.names[p - 1] !== name
      const rows = {
        after: rowOf(p, e => e === 0 || e === 2),
        before: firstOfWalk
          ? rowOf(p, e => e === 1)
          : rowOf(p - 1, e => e === 0),
      }
      for (const side of ['before', 'after'] as const) {
        const ends = walks[side]
        const kind = END_KINDS[ends.kinds[p]!]!
        const g = rows[side]
        const segments = g === undefined ? [] : segmentsOf(g)
        const after = side === 'after'
        const edge = after ? walks.ends[p]! : walks.starts[p]!
        const held = after ? walks.tailBp[p]! : walks.leadBp[p]!
        const trimmed = after ? walks.trimmedAfter[p]! : walks.trimmedBefore[p]!
        const label = `${side} ${kind} ${where}`
        if (kind === 'beyond' || kind === 'elsewhere') {
          const past = ends.ownBp[p]! - held
          const far = after ? edge + past : edge - past
          const lo = Math.min(edge, far)
          const hi = Math.max(edge, far)
          if (past > 0) {
            const neighbour = after ? p + 1 : p - 1
            const beside =
              walks.names[neighbour] === name ? neighbour : undefined
            const rowEdge =
              g === undefined ? edge : after ? gaps.ends[g]! : gaps.starts[g]!
            const reach =
              beside === undefined
                ? rowEdge
                : after
                  ? walks.starts[beside] === rowEdge
                    ? rowEdge + walks.leadBp[beside]!
                    : rowEdge
                  : walks.ends[beside] === rowEdge
                    ? rowEdge - walks.tailBp[beside]!
                    : rowEdge
            tally(
              'a rejoining end covered by its gap row and the next fragment’s lead or tail',
              (g === undefined ||
                (after ? gaps.starts[g] === edge : gaps.ends[g] === edge)) &&
                (after ? reach >= far : reach <= far),
              label,
            )
            const own = segments.filter(
              x => x.kind === 'own' && x.start < hi && x.end > lo,
            )
            if (own.length > 0) {
              tally(
                "a rejoining end's missingBp",
                own.every(x => x.missingBp === ends.missingBp[p]),
                label,
              )
            }
          }
          const unread = segments.find(
            x =>
              x.kind === 'unread' && (after ? x.start === far : x.end === far),
          )
          if (unread) {
            const stated = after ? unread.before : unread.after
            tally(
              "a rejoining end's breakpoint",
              ends.ownBp[p]! > 0
                ? stated === ends.pos[p]
                : stated === (after ? breaks.last : breaks.first),
              label,
            )
          }
        } else if (kind === 'nowhere') {
          tally(
            'an end with no step on the reference past it holds only bp read past it',
            ends.ownBp[p] === held + trimmed &&
              segments.every(x => x.kind === 'read') &&
              (trimmed === 0
                ? g === undefined
                : g !== undefined &&
                  (after
                    ? gaps.ends[g] === edge + trimmed
                    : gaps.starts[g] === edge - trimmed)),
            label,
          )
        } else {
          const beside = segments.find(x =>
            after ? x.start === edge : x.end === edge,
          )
          tally(
            'an end at the drawn edge has no own bp beside it',
            beside?.kind !== 'own',
            label,
          )
          if (beside?.kind === 'unread') {
            tally(
              'an end at the drawn edge leaves unread steps at its breakpoint',
              (after ? beside.before : beside.after) ===
                (after ? breaks.last : breaks.first),
              label,
            )
          }
        }
      }
    }
  })
  return { checked, mismatches }
}

// A departure table's row as one string of its columns
const rowKey = (table: WalkRuns['departing'], k: number) =>
  [
    table.names[k],
    table.hapStarts[k],
    table.ownBp[k],
    table.missingBp[k],
    table.leavePos[k],
    table.leaveReversed[k],
    table.rejoinPos[k],
    table.rejoinReversed[k],
  ].join(' ')

// ownRuns of a window's runs held to its cut's departure table: the rows
// over the drawn stretch missing from it, as the cut lists those alone, and
// its rows with own bp, none missing and both breakpoints inside the drawn
// stretch, of a walk with a fragment, missing from the rows; with how many
// rows lie off the drawn stretch, which only a plain cut's stretches off it
// give, and how many follow a lead, another run of the fragment, or a
// stretch taken against the reference, or rejoin one
export function ownAgainstCut(runs: WalkRuns, departures: DepartureTable) {
  const rows = ownRuns(runs)
  const inCut = new Set(departures.names.map((_, k) => rowKey(departures, k)))
  const own = new Set(rows.names.map((_, k) => rowKey(rows, k)))
  const fragmented = new Set(runs.walks.names)
  const { drawn } = runs
  const inside = (pos: number) => pos > drawn.start && pos < drawn.end
  const led = new Set(
    runs.walks.names.flatMap((name, p) =>
      runs.walks.leadBp[p]! > 0 ? [name] : [],
    ),
  )
  const seen = new Set<string>()
  const notInCut: string[] = []
  const notOwn: string[] = []
  const out = {
    rows: rows.names.length,
    offDrawn: 0,
    cutRows: 0,
    led: 0,
    afterOwn: 0,
    leavingAgainst: 0,
    rejoiningAgainst: 0,
    notInCut,
    notOwn,
  }
  rows.names.forEach((name, k) => {
    const key = rowKey(rows, k)
    const [lo, hi] = departureStretch({
      ownBp: rows.ownBp[k]!,
      leavePos: rows.leavePos[k]!,
      leaveReversed: rows.leaveReversed[k] === 1,
      rejoinPos: rows.rejoinPos[k]!,
      rejoinReversed: rows.rejoinReversed[k] === 1,
    })
    const overDrawn = lo < drawn.end && hi > drawn.start
    out.offDrawn += overDrawn ? 0 : 1
    out.led += led.has(name) ? 1 : 0
    out.afterOwn += seen.has(name) ? 1 : 0
    out.leavingAgainst += rows.leaveReversed[k]!
    out.rejoiningAgainst += rows.rejoinReversed[k]!
    seen.add(name)
    if (overDrawn && !inCut.has(key)) {
      notInCut.push(key)
    }
  })
  departures.names.forEach((name, k) => {
    if (
      fragmented.has(name) &&
      departures.ownBp[k]! > 0 &&
      departures.missingBp[k] === 0 &&
      inside(departures.leavePos[k]!) &&
      inside(departures.rejoinPos[k]!)
    ) {
      out.cutRows++
      const key = rowKey(departures, k)
      if (!own.has(key)) {
        notOwn.push(key)
      }
    }
  })
  return out
}

interface RawStep {
  first: number
  final: number
  from: number
  to: number
}

/**
 * A walk on one strand of a contig as the runs of steps left once its visits
 * to far copies are taken out, each visit's runs apart from the walk's own:
 * the steps i+1 to j-1 are a visit where each lies further on R from where i
 * ends and j begins than the walk is long between them. Every pair is tried,
 * and the visit of the fewest bp goes first.
 */
function withoutVisits<T extends RawStep>(steps: T[]): T[][] {
  const off = (s: T, a: number, b: number) =>
    Math.max(
      Math.min(s.first, s.final) - Math.max(a, b),
      Math.min(a, b) - Math.max(s.first, s.final),
    ) - 1
  const visits = steps.flatMap((before, i) =>
    steps.flatMap((after, j) => {
      const bp = after.from - before.to
      return j > i + 1 &&
        steps.slice(i + 1, j).every(s => off(s, before.final, after.first) > bp)
        ? [{ i, j, bp }]
        : []
    }),
  )
  const [visit] = visits.toSorted((a, b) => a.bp - b.bp || a.i - b.i)
  if (!visit) {
    return [steps]
  }
  const { i, j, bp } = visit
  const copies: T[][] = []
  for (const s of steps.slice(i + 1, j)) {
    const copy = copies.at(-1)
    const last = copy?.at(-1)
    if (copy && last && off(s, last.final, last.final) <= bp) {
      copy.push(s)
    } else {
      copies.push([s])
    }
  }
  return [
    ...withoutVisits([...steps.slice(0, i + 1), ...steps.slice(j)]),
    ...copies,
  ]
}

/**
 * How many times a haplotype's walks cross a point of a reference contig,
 * read from a GFA's S and W lines alone: each step on the reference runs
 * from the first base it walks to the last, and each two of a walk's
 * consecutive reference steps join the one's last base to the other's
 * first, whatever lies between. A point `x` lies between bases x-1 and x,
 * and is crossed wherever a step has a base on either side of it, or a join
 * passes it in the direction its steps walk R, as a deletion does; a join
 * back, as at a tandem copy, crosses nothing, the steps it leads to walking
 * the R again. Nor does a join to a far copy or back (withoutVisits): the
 * steps before and after the visit join instead.
 * Segments of no length are left out.
 * A contig's W lines join in the order of their start. `ambiguous` lists
 * the contigs whose reference walks a segment more than once.
 */
export function gfaCrossings(gfa: string, reference: string) {
  const lengths = new Map<string, number>()
  const walks: {
    haplotype: string
    path: string
    start: number
    steps: [string, boolean][]
  }[] = []
  for (const line of gfa.split('\n')) {
    const cols = line.split('\t')
    if (cols[0] === 'S') {
      const tag = cols.slice(3).find(c => c.startsWith('LN:i:'))
      lengths.set(
        cols[1]!,
        tag === undefined ? cols[2]!.length : Number(tag.slice(5)),
      )
    } else if (cols[0] === 'W') {
      const [, sample, hap, contig, start, , walk] = cols
      walks.push({
        haplotype: `${sample}#${hap}`,
        path: `${sample}#${hap}#${contig}`,
        start: Number(start),
        steps: [...walk!.matchAll(/([<>])([^<>]+)/g)].map(m => [
          m[2]!,
          m[1] === '<',
        ]),
      })
    }
  }
  type Placed = Map<string, { at: number; rev: boolean }>
  const placed = new Map<string, Placed>()
  const ambiguous = new Set<string>()
  const isReference = (haplotype: string) =>
    haplotype.startsWith(`${reference}#`)
  for (const w of walks.filter(r => isReference(r.haplotype))) {
    const contig = w.path.split('#')[2]!
    const nodes: Placed = placed.get(contig) ?? new Map()
    placed.set(contig, nodes)
    let at = w.start
    for (const [id, rev] of w.steps) {
      if (nodes.has(id)) {
        ambiguous.add(contig)
      }
      nodes.set(id, { at, rev })
      at += lengths.get(id)!
    }
  }
  const paths = new Map<string, typeof walks>()
  for (const w of walks.filter(r => !isReference(r.haplotype))) {
    paths.set(w.path, [...(paths.get(w.path) ?? []), w])
  }
  // each W line of a haplotype's on the contig as the bases its steps of
  // length there run from and to, by path
  const memo = new Map<string, ReturnType<typeof walkedOnce>>()
  const walked = (haplotype: string, contig: string) => {
    const key = `${haplotype}\t${contig}`
    const known = memo.get(key) ?? walkedOnce(haplotype, contig)
    memo.set(key, known)
    return known
  }
  const walkedOnce = (haplotype: string, contig: string) => {
    const nodes: Placed = placed.get(contig) ?? new Map()
    return [...paths.values()]
      .filter(lines => lines[0]!.haplotype === haplotype)
      .map(lines =>
        lines
          .toSorted((a, b) => a.start - b.start)
          .map(w => {
            let hap = w.start
            return w.steps.flatMap(([id, rev]) => {
              const node = nodes.get(id)
              const bp = lengths.get(id)!
              const along = rev === node?.rev
              const from = hap
              hap += bp
              return node && bp > 0
                ? [
                    {
                      along,
                      from,
                      to: hap,
                      first: along ? node.at : node.at + bp - 1,
                      final: along ? node.at + bp - 1 : node.at,
                    },
                  ]
                : []
            })
          }),
      )
  }
  const runsMemo = new Map<string, ReturnType<typeof walkedOnce>[number]>()
  const runs = (haplotype: string, contig: string) => {
    const key = `${haplotype}\t${contig}`
    const known =
      runsMemo.get(key) ??
      walked(haplotype, contig).flatMap(lines => withoutVisits(lines.flat()))
    runsMemo.set(key, known)
    return known
  }
  const crossings = (haplotype: string, contig: string, x: number) => {
    const side = (base: number) => (base < x ? 0 : 1)
    let count = 0
    for (const steps of runs(haplotype, contig)) {
      steps.forEach((step, k) => {
        const before = steps[k - 1]
        count += side(step.first) === side(step.final) ? 0 : 1
        const from = before && side(before.final)
        const to = side(step.first)
        count +=
          from !== undefined && (step.along ? from < to : from > to) ? 1 : 0
      })
    }
    return count
  }
  // whether a haplotype walks the contig on both strands, as through an
  // inversion or a hairpin, which this count does not read
  const bothStrands = (haplotype: string, contig: string) =>
    walked(haplotype, contig).some(lines => {
      const steps = lines.flat()
      return steps.some(step => step.along !== steps[0]!.along)
    })
  // the points each of a haplotype's W lines, and each copy a visit walks,
  // begins or ends at on the contig, and the ends of the stretch its walks, or one of those, reach there, where a
  // crossing has no meaning
  const walkEnds = (haplotype: string, contig: string) => {
    const lines = walked(haplotype, contig).flat()
    const copies = runs(haplotype, contig)
    return new Set(
      [...lines, ...(copies.length > 1 ? copies : [])]
        .flatMap(steps => {
          const head = steps[0]
          const tail = steps.at(-1)
          return head && tail
            ? [
                head.along ? head.first : head.first + 1,
                tail.along ? tail.final + 1 : tail.final,
              ]
            : []
        })
        .concat(
          [lines.flat(), ...copies].flatMap(steps => {
            const bases = steps.flatMap(step => [step.first, step.final])
            return [
              bases.reduce((low, b) => Math.min(low, b), Infinity),
              bases.reduce((high, b) => Math.max(high, b), -Infinity) + 1,
            ]
          }),
        ),
    )
  }
  const boundaries = (contig: string) =>
    [...(placed.get(contig)?.entries() ?? [])]
      .flatMap(([id, { at }]) => [at, at + lengths.get(id)!])
      .filter((b, i, all) => all.indexOf(b) === i)
      .sort((a, b) => a - b)
  return {
    crossings,
    bothStrands,
    walkEnds,
    boundaries,
    ambiguous,
    contigs: [...placed.keys()],
  }
}
