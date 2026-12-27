import { idOf } from './walkChunk.ts'
import { TAG } from './walkContainer.ts'
import { runsTile } from './walkRuns.ts'

import type { RefPath } from './walkChunk.ts'
import type { Item, RunsPiece } from './walkRuns.ts'

// A tile's or a detail unit's text read as runs for a caller that folds them:
// runsTile's items without the small changes, each of which is listed apart
// and the stretch it lies in carried on over it.

/**
 * The bp of reference read between two changes of a walk from which on they
 * are two and not pieces of one, @jbrowse/graph-fold's APART_BP
 */
export const APART_BP = 50

const COLUMNS = new Map([
  ['ref', 12],
  ['nodes', 6],
  ['route', 7],
  ['walk', 11],
  ['abridged', 11],
])

// A growing Int32Array
class Ints {
  private held = new Int32Array(1024)
  length = 0

  push(value: number) {
    if (this.length === this.held.length) {
      const more = new Int32Array(2 * this.held.length)
      more.set(this.held)
      this.held = more
    }
    this.held[this.length++] = value
  }

  at(k: number) {
    return this.held[k]!
  }

  clear() {
    this.length = 0
  }
}

/**
 * The changes a read folds away, each once for its tile: where it leaves the
 * reference, the bp it skips and the bp of its own; and `order`, their numbers
 * in the order the pieces take them
 */
export class FoldedChanges {
  readonly starts: number[] = []
  readonly skippedBp: number[] = []
  readonly addedBp: number[] = []
  readonly order = new Ints()

  add(start: number, skippedBp: number, addedBp: number) {
    this.starts.push(start)
    this.skippedBp.push(skippedBp)
    this.addedBp.push(addedBp)
    return this.starts.length - 1
  }
}

// Numbers by node id. The ids of a tile lie close together in most files, and
// an array over them is read faster than a map
class ById {
  private readonly base: number
  private readonly dense: Int32Array | undefined
  private readonly sparse = new Map<number, number>()
  repeats = false

  constructor(ids: number[], values: (k: number) => number) {
    let low = Infinity
    let high = -Infinity
    for (const id of ids) {
      low = Math.min(low, id)
      high = Math.max(high, id)
    }
    this.base = low
    if (ids.length > 0 && high - low < 16 * ids.length + 4096) {
      this.dense = new Int32Array(high - low + 1).fill(-1)
    }
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k]!
      this.repeats ||= this.get(id) !== undefined
      if (this.dense) {
        this.dense[id - low] = values(k)
      } else {
        this.sparse.set(id, values(k))
      }
    }
  }

  // adds each number to `into`, by its id
  addTo(into: Map<number, number>) {
    this.dense?.forEach((value, k) => {
      if (value >= 0) {
        into.set(this.base + k, value)
      }
    })
    for (const [id, value] of this.sparse) {
      into.set(id, value)
    }
  }

  get(id: number) {
    if (this.dense) {
      const value = this.dense[id - this.base]
      return value === undefined || value < 0 ? undefined : value
    }
    return this.sparse.get(id)
  }
}

export interface FoldedTileRef {
  path: RefPath
  placeOf: ById
  lengths: ById[]
}

// The node lengths of a tile as runsTile takes them
export function lengthsById({ lengths }: FoldedTileRef) {
  const byId = new Map<number, number>()
  for (const held of lengths.toReversed()) {
    held.addTo(byId)
  }
  return byId
}

export interface FoldedTileOptions {
  refName: string
  tileStart: number
  // a walk's name as the read holds it, undefined for a walk it leaves out
  nameOf: (name: string) => string | undefined
  threshold: number
  // only a change wholly inside is folded away, so that a stretch the read
  // cuts at its window is cut where the walk reads the reference
  window: { start: number; end: number }
  changes: FoldedChanges
  // the tile a detail unit is read against
  ref?: FoldedTileRef
}

interface Rows {
  ref: string[]
  abridged: string[]
  nodes: string[]
  // three columns of each route, and the columns of each walk row, by where
  // they start in the text and the last by where it ends
  routes: Ints
  walks: Ints
}

// Where the rows of `text` from `at` on lie; undefined where one is not as the
// format lists its kind's columns
function rowsOf(text: string, at: number, refName: string): Rows | undefined {
  const rows: Rows = {
    ref: [],
    abridged: [],
    nodes: [],
    routes: new Ints(),
    walks: new Ints(),
  }
  const head = `${refName}\t`
  const n = text.length
  for (let from = at; from < n;) {
    const newline = text.indexOf('\n', from)
    const end = newline < 0 ? n : newline
    if (end > from) {
      if (!text.startsWith(head, from)) {
        return undefined
      }
      const second = text.indexOf('\t', from + head.length)
      const third = text.indexOf('\t', second + 1)
      const kindEnd = text.indexOf('\t', third + 1)
      if (second < 0 || third < 0 || kindEnd < 0 || kindEnd > end) {
        return undefined
      }
      const kind = text.slice(third + 1, kindEnd)
      const columns = COLUMNS.get(kind)
      if (columns === undefined) {
        return undefined
      } else if (kind === 'walk' || kind === 'route') {
        const into = kind === 'walk' ? rows.walks : rows.routes
        if (kind === 'walk') {
          into.push(from + head.length)
          into.push(second + 1)
        }
        let start = kindEnd + 1
        for (let k = 4; k < columns - 1; k++) {
          into.push(start)
          start = text.indexOf('\t', start) + 1
          if (start === 0 || start > end) {
            return undefined
          }
        }
        const past = text.indexOf('\t', start)
        into.push(start)
        into.push(end)
        if (past >= 0 && past < end) {
          return undefined
        }
      } else {
        const row = text.slice(from, end)
        const cols = row.split('\t')
        if (
          cols.length < columns ||
          cols.slice(columns).some(col => !TAG.test(col))
        ) {
          return undefined
        }
        const into =
          kind === 'ref'
            ? rows.ref
            : kind === 'nodes'
              ? rows.nodes
              : rows.abridged
        into.push(row)
      }
    }
    from = end + 1
  }
  return rows
}

// The integers of a list from `at` to `end`; false where one is not
function integers(text: string, at: number, end: number, out: Ints) {
  if (end - at === 1 && text.charCodeAt(at) === 46) {
    return true
  }
  let value = 0
  let negative = false
  let digits = 0
  for (let p = at; p <= end; p++) {
    const ch = p < end ? text.charCodeAt(p) : 44
    if (ch >= 48 && ch <= 57) {
      value = value * 10 + ch - 48
      digits++
    } else if (ch === 44 && digits > 0 && digits < 11) {
      out.push(negative ? -value : value)
      value = 0
      negative = false
      digits = 0
    } else if (ch === 45 && digits === 0 && !negative) {
      negative = true
    } else {
      return false
    }
  }
  return true
}

const integer = (text: string, at: number, end: number) =>
  Number(text.slice(at, end))

// graph-fold's score of a group of changes: of the stretches of it that
// nowhere fall by APART_BP, the most bp changed less the reference read
// between. `count` changes, by `changed` and the reference `matched` before
// each, along the reference
function bestScore(
  count: number,
  changed: (k: number) => number,
  matched: (k: number) => number,
) {
  let score = 0
  let peak = 0
  let best = 0
  for (let k = 0; k < count; k++) {
    const left = k === 0 ? 0 : score - matched(k)
    if (left <= 0 || left <= peak - APART_BP) {
      score = changed(k)
      peak = score
    } else {
      score = left + changed(k)
      peak = Math.max(peak, score)
    }
    best = Math.max(best, score)
  }
  return best
}

const OPEN = -1

/**
 * runsTile of a tile's text from `at` on, past its `#unit` line, or of a
 * detail unit's against `ref`, with its small changes folded away. A change is
 * one route off the reference and back on, further on and the same way round.
 * It is folded away where it adds and skips less than `threshold` bp and
 * neither it, nor a change it lies less than APART_BP from, one after another,
 * is
 *
 * - part of a group that together adds or skips `threshold` bp or more, as
 *   graph-fold joins them
 * - next to one that is not folded away, to a turn or a jump, or to the
 *   piece's first or last step on the reference
 *
 * Undefined where runsTile has to read the rows: one it refuses, a tag, a
 * step that names its occurrence, or a reference with a hole or with a node
 * twice.
 */
export function foldedTile(
  text: string,
  at: number,
  options: FoldedTileOptions,
) {
  const { refName, tileStart, nameOf, threshold, window, changes } = options
  const rows = rowsOf(text, at, refName)
  if (!rows || (options.ref ? rows.ref.length > 0 : rows.ref.length !== 1)) {
    return undefined
  }
  const plain = options.ref
    ? undefined
    : runsTile(
        [...rows.ref, ...rows.abridged].map(row => {
          // names cut out of the text would keep the whole of it
          const [, from, to, kind, name = '', ...rest] = row.split('\t')
          return [refName, from!, to!, kind!, nameOf(name) ?? name, ...rest]
        }),
        tileStart,
        name => nameOf(name) !== undefined,
      )
  const path = options.ref?.path ?? plain!.path
  const { handles, before, starts } = path
  const steps = handles.length
  for (let i = 1; i < steps; i++) {
    if (starts[i] !== path.end(i - 1)) {
      return undefined
    }
  }
  const placeOf =
    options.ref?.placeOf ?? new ById(handles.map(idOf), position => position)
  if (placeOf.repeats) {
    return undefined
  }
  const own = lengthsOf(rows.nodes)
  if (!own) {
    return undefined
  }
  const lengths = [own, ...(options.ref?.lengths ?? [])]
  const lengthOf = (id: number) => {
    for (const held of lengths) {
      const bp = held.get(id)
      if (bp !== undefined) {
        return bp
      }
    }
    return 0
  }

  // each route: the places its entry and exit have on the reference, OPEN for
  // none, whether it runs along the reference there, its steps, the bp of
  // each, their sum, and where it goes on the same way the bp it skips
  const n = rows.routes.length / 4
  const entry = new Int32Array(n)
  const exit = new Int32Array(n)
  const entryAlong = new Uint8Array(n)
  const exitAlong = new Uint8Array(n)
  const insideFrom = new Int32Array(n + 1)
  const inside: number[] = []
  const ownBp = new Float64Array(n)
  const skippedBp = new Float64Array(n)
  const small = new Uint8Array(n)
  const numberOf = new Int32Array(n).fill(-1)
  const list = new Ints()
  let id = 0
  for (let r = 0; r < n; r++) {
    insideFrom[r] = inside.length
    for (let column = 0; column < 3; column++) {
      list.clear()
      const from = rows.routes.at(4 * r + column)
      const end = rows.routes.at(4 * r + column + 1) - (column < 2 ? 1 : 0)
      if (
        !integers(text, from, end, list) ||
        (column !== 1 && list.length > 1)
      ) {
        return undefined
      }
      let place = OPEN
      let along = 0
      for (let k = 0; k < list.length; k++) {
        const delta = list.at(k)
        const reversed = delta & 1
        id += (delta - reversed) / 2
        if (id < 0 || id >= 2 ** 31) {
          return undefined
        }
        if (column === 1) {
          const bp = lengthOf(id)
          inside.push(bp)
          ownBp[r]! += bp
        } else {
          const found = placeOf.get(id)
          if (found === undefined) {
            return undefined
          }
          place = found
          along = handles[found] === 2 * id + reversed ? 1 : 0
        }
      }
      if (column === 0) {
        entry[r] = place
        entryAlong[r] = along
      } else if (column === 2) {
        exit[r] = place
        exitAlong[r] = along
      }
    }
    const a = entry[r]!
    const b = exit[r]!
    const along = entryAlong[r]!
    if (
      a !== OPEN &&
      b !== OPEN &&
      along === exitAlong[r] &&
      (along ? b > a : b < a)
    ) {
      const low = Math.min(a, b)
      const high = Math.max(a, b)
      skippedBp[r] = before[high]! - before[low + 1]!
      small[r] =
        ownBp[r]! < threshold &&
        skippedBp[r]! < threshold &&
        starts[low]! >= window.start &&
        path.end(high) <= window.end
          ? 1
          : 0
    }
  }
  insideFrom[n] = inside.length

  const pieces: (RunsPiece & { span?: { start: number; end: number } })[] =
    plain ? plain.pieces : []
  const tally = {
    kept: 0,
    n: 0,
    interior: 0,
  }
  for (const piece of pieces) {
    for (const item of piece.items) {
      if (item.kind === 'on') {
        const held = Math.abs(item.b - item.a) + 1
        tally.kept += held
        tally.n += held
      }
    }
  }
  const { walks } = rows
  // the route of each of a walk's choices, and whether it takes it turned round
  const route = new Ints()
  const turned = new Ints()
  const group: number[] = []
  const apart: number[] = []
  for (let w = 0; w < walks.length; w += 10) {
    const column = (k: number) => walks.at(w + k)
    const field = (k: number) => integer(text, column(k), column(k + 1) - 1)
    const name = nameOf(text.slice(column(2), column(3) - 1))
    if (name === undefined) {
      continue
    }
    const piece = field(5)
    const count = field(6)
    const first = field(7)
    route.clear()
    turned.clear()
    list.clear()
    if (
      !Number.isInteger(first) ||
      !integers(text, column(8), column(9), list)
    ) {
      return undefined
    }
    let number = 0
    let interior = 0
    for (let k = 0; k < list.length; k++) {
      const delta = list.at(k)
      const flip = delta & 1
      number += (delta - flip) / 2
      if (number < 0 || number >= n) {
        return undefined
      }
      route.push(number)
      turned.push(flip)
      interior += insideFrom[number + 1]! - insideFrom[number]!
    }
    const leaves = (k: number) =>
      turned.at(k) ? exit[route.at(k)]! : entry[route.at(k)]!
    const rejoins = (k: number) =>
      turned.at(k) ? entry[route.at(k)]! : exit[route.at(k)]!
    const stepsIn = (k: number) =>
      insideFrom[route.at(k) + 1]! - insideFrom[route.at(k)]!
    const items: Item[] = []
    const off = (k: number) => {
      if (stepsIn(k) > 0) {
        const bp = inside.slice(
          insideFrom[route.at(k)],
          insideFrom[route.at(k) + 1],
        )
        items.push({
          kind: 'off',
          piece,
          bp: turned.at(k) ? bp.reverse() : bp,
          loaded: true,
        })
      }
    }
    const choices = route.length
    let k = 0
    let taken = 0
    let ends = 0
    if (choices > 0 && leaves(0) === OPEN) {
      off(0)
      taken = stepsIn(0)
      ends = taken
      k = 1
    }
    const start = placeOf.get(idOf(first))
    if (start === undefined) {
      return undefined
    }
    taken++
    // the walk is at `here`, going along the reference where `forward`, on a
    // stretch from `from` whose changes folded away so far are the last of
    // `order`, from `held`
    let here = start
    let forward = handles[start] === first
    let from = start
    let held = changes.order.length
    let netBp = 0
    // the choices of the group of small changes being read, the reference read
    // before each, where the walk last came back to it, and whether what lies
    // before the group is something the read keeps, less than APART_BP away
    group.length = 0
    apart.length = 0
    let rejoined = start
    let beside = true
    let addedBp = 0
    let missedBp = 0
    const stretch = (to: number) => {
      const on: Item = {
        kind: 'on',
        piece,
        path,
        a: from,
        b: to,
        against: !forward,
      }
      if (changes.order.length > held) {
        on.folded = {
          changes,
          from: held,
          to: changes.order.length,
          netBp,
        }
      }
      items.push(on)
      held = changes.order.length
      netBp = 0
    }
    const close = (kept: boolean) => {
      const size = group.length
      if (size === 0) {
        return
      }
      // graph-fold scores a group along the reference
      const member = (i: number) => group[forward ? i : size - 1 - i]!
      const between = (i: number) => apart[forward ? i : size - i]!
      const reaches = (changed: Float64Array) =>
        bestScore(size, i => changed[route.at(member(i))]!, between) >=
        threshold
      const joined =
        (addedBp >= threshold && reaches(ownBp)) ||
        (missedBp >= threshold && reaches(skippedBp))
      for (const c of group) {
        const r = route.at(c)
        if (kept || joined) {
          stretch(leaves(c))
          off(c)
          from = rejoins(c)
        } else {
          if (numberOf[r]! < 0) {
            const low = Math.min(entry[r]!, exit[r]!)
            numberOf[r] = changes.add(path.end(low), skippedBp[r]!, ownBp[r]!)
          }
          changes.order.push(numberOf[r]!)
          netBp += ownBp[r]! - skippedBp[r]!
        }
      }
      group.length = 0
      apart.length = 0
      addedBp = 0
      missedBp = 0
    }
    const readTo = (to: number) =>
      forward
        ? before[to + 1]! - before[rejoined]!
        : before[rejoined + 1]! - before[to]!
    let open = false
    for (; k < choices; k++) {
      const r = route.at(k)
      const leave = leaves(k)
      const back = rejoins(k)
      const along = turned.at(k) ? exitAlong[r] === 0 : entryAlong[r] === 1
      if (
        open ||
        leave === OPEN ||
        along !== forward ||
        (forward ? leave < here : leave > here)
      ) {
        return undefined
      }
      taken += Math.abs(leave - here) + stepsIn(k)
      const matched = readTo(leave)
      if (matched >= APART_BP) {
        close(beside)
        beside = false
      }
      if (small[r] === 1) {
        taken++
        // a link along the reference is no change
        if (stepsIn(k) > 0 || Math.abs(back - leave) > 1) {
          group.push(k)
          apart.push(matched)
          addedBp += ownBp[r]!
          missedBp += skippedBp[r]!
          rejoined = back
        }
      } else {
        close(true)
        stretch(leave)
        off(k)
        beside = true
        if (back === OPEN) {
          ends += stepsIn(k)
          open = true
        } else {
          taken++
          forward = turned.at(k) ? entryAlong[r] === 0 : exitAlong[r] === 1
          from = back
          rejoined = back
        }
      }
      here = back
    }
    const left = count - taken
    if (open) {
      // runsTile checks a row's count too
      if (left !== 0) {
        return undefined
      }
    } else {
      const last = here + (forward ? left : -left)
      if (!(left >= 0) || last < 0 || last >= steps) {
        return undefined
      }
      close(beside || readTo(last) < APART_BP)
      stretch(last)
    }
    tally.kept += count - ends
    tally.n += count
    tally.interior += interior
    pieces.push({
      name,
      fragStart: field(3),
      piece,
      hapOffset: field(4),
      items,
      span: {
        start: integer(text, column(0), column(1) - 1),
        end: integer(text, column(1), text.indexOf('\t', column(1))),
      },
    })
  }
  return {
    path,
    placeOf,
    lengths,
    pieces,
    abridged: plain ? plain.abridged : [],
    tally,
  }
}

// The lengths a tile's `nodes` rows state, a later row's first
function lengthsOf(rows: string[]) {
  const ids: number[] = []
  const lengths: number[] = []
  const list = new Ints()
  for (const row of rows) {
    const cols = row.split('\t')
    for (const [column, into] of [
      [cols[4]!, ids],
      [cols[5]!, lengths],
    ] as const) {
      list.clear()
      if (!integers(column, 0, column.length, list)) {
        return undefined
      }
      let id = 0
      for (let k = 0; k < list.length; k++) {
        id = into === ids ? id + list.at(k) : list.at(k)
        if (id < 0 || id >= 2 ** 31) {
          return undefined
        }
        into.push(id)
      }
    }
    if (ids.length !== lengths.length) {
      return undefined
    }
  }
  return new ById(ids, k => lengths[k]!)
}
