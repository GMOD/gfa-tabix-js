import { APART_BP } from './foldedTile.ts'

import type { FoldedChanges } from './foldedTile.ts'
import type { Fragment } from './walkRuns.ts'

/**
 * What a read of runs with a `threshold` folded away, as
 * `@jbrowse/graph-fold`'s `foldRuns` takes it. `threshold` is the read's, and
 * `apart` the bp of reference read that part two changes, by which a fold
 * refuses runs it can't read. Change `c` leaves the reference
 * at `starts[c]`, skips `skippedBp[c]` of it and adds `addedBp[c]`. `order`
 * holds the numbers of the changes inside stretch `k`, in the walk's order, at
 * `from[k]` up to `to[k]`
 */
export interface RunsFoldedAway {
  kind: 'changes'
  threshold: number
  apart: number
  from: Int32Array
  to: Int32Array
  order: Int32Array
  starts: Float64Array
  skippedBp: Float64Array
  addedBp: Float64Array
}

export interface Folding {
  threshold: number
  changes: FoldedChanges
}

/**
 * What `fragments`' stretches fold away, the changes no stretch holds left out
 */
export function foldedColumns(
  fragments: Fragment[],
  { threshold, changes }: Folding,
): RunsFoldedAway {
  let stretches = 0
  let held = 0
  for (const f of fragments) {
    stretches += f.stretches.length
    for (const s of f.stretches) {
      for (const range of s.folded) {
        held += range.to - range.from
      }
    }
  }
  const from = new Int32Array(stretches)
  const to = new Int32Array(stretches)
  const order = new Int32Array(held)
  const numberOf = new Int32Array(changes.starts.length).fill(-1)
  let k = 0
  let at = 0
  for (const f of fragments) {
    for (const s of f.stretches) {
      from[k] = at
      for (const range of s.folded) {
        for (let i = range.from; i < range.to; i++) {
          const c = changes.order.at(i)
          numberOf[c] = 0
          order[at++] = c
        }
      }
      to[k++] = at
    }
  }
  let listed = 0
  for (let c = 0; c < numberOf.length; c++) {
    if (numberOf[c] === 0) {
      numberOf[c] = listed++
    }
  }
  for (let i = 0; i < held; i++) {
    order[i] = numberOf[order[i]!]!
  }
  const column = (values: number[]) => {
    const out = new Float64Array(listed)
    for (let c = 0; c < values.length; c++) {
      if (numberOf[c]! >= 0) {
        out[numberOf[c]!] = values[c]!
      }
    }
    return out
  }
  return {
    kind: 'changes',
    threshold,
    apart: APART_BP,
    from,
    to,
    order,
    starts: column(changes.starts),
    skippedBp: column(changes.skippedBp),
    addedBp: column(changes.addedBp),
  }
}

/**
 * Where the reference's nodes may be joined, for a read that folds: not at
 * `changes`, where a change folded away starts or ends, and no node that
 * touches one of `ends`, where a stretch does. A fold names what it draws after
 * the nodes beside a stretch's end, so those keep their own names. Both are
 * sorted.
 */
export interface Breakpoints {
  changes: Float64Array
  ends: Float64Array
}

export function breakpointsOf(
  fragments: Fragment[],
  { starts, skippedBp }: RunsFoldedAway,
): Breakpoints {
  const n = fragments.reduce((sum, f) => sum + f.stretches.length, 0)
  const ends = new Float64Array(2 * n)
  let at = 0
  for (const f of fragments) {
    for (const { lo, hi } of f.stretches) {
      ends[at++] = lo
      ends[at++] = hi
    }
  }
  const changes = new Float64Array(2 * starts.length)
  starts.forEach((start, c) => {
    changes[2 * c] = start
    changes[2 * c + 1] = start + skippedBp[c]!
  })
  return { changes: changes.sort(), ends: ends.sort() }
}
