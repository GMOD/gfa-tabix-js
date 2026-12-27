import { END_KINDS } from './walkRuns.ts'

import type { LineRuns } from './lineRuns.ts'
import type { WalkRuns } from './walkRuns.ts'

const rejoining = (kind: number) => kind <= END_KINDS.indexOf('elsewhere')

interface OwnRow {
  hapStart: number
  own: number
  missing: number
  n: number
  leave: number
  leaveAgainst: number
  rejoin: number
  rejoinAgainst: number
}

/**
 * Where a window's walks leave the reference for sequence of their own, as
 * rows of the cut's departure table, in fragment order: for each fragment
 * one row per stretch past its first with `offBefore` over 0, then its
 * `after` end where it rejoins the reference, the departure to the walk's
 * next fragment or past the window. `hapStarts` is where the own sequence
 * starts on the walk's contig: for a run, the fragment's start, its lead,
 * and the bp of the stretches and runs before it; for an end, the
 * fragment's end less its tail. A stretch is left at its end, or its start
 * where the walk takes it against the reference, and rejoined at its start,
 * or its end where taken against it; an end's rejoin, own bp, missing bp and
 * `nBp` are the end's. A run's `missingBp` is 0, since a fragment lies on one
 * W line. Runs read with a `threshold` give no row for a change folded away.
 */
export function ownRuns({
  walks,
  stretches,
  holes = [],
  foldedAway,
}: Pick<WalkRuns, 'walks'> & {
  // which a stretch of a LineRuns goes on over
  holes?: WalkRuns['holes']
  // `hapStarts` is a LineRuns', which has no place for what was folded away
  stretches: WalkRuns['stretches'] & { hapStarts?: Float64Array }
  foldedAway?: WalkRuns['foldedAway'] | LineRuns['foldedAway']
}): WalkRuns['departing'] {
  const names: string[] = []
  const hapStarts: number[] = []
  const ownBp: number[] = []
  const missingBp: number[] = []
  const nBp: number[] = []
  const leavePos: number[] = []
  const leaveReversed: number[] = []
  const rejoinPos: number[] = []
  const rejoinReversed: number[] = []
  const push = (name: string, row: OwnRow) => {
    names.push(name)
    hapStarts.push(row.hapStart)
    ownBp.push(row.own)
    missingBp.push(row.missing)
    nBp.push(row.n)
    leavePos.push(row.leave)
    leaveReversed.push(row.leaveAgainst)
    rejoinPos.push(row.rejoin)
    rejoinReversed.push(row.rejoinAgainst)
  }
  const highOf = (k: number) => {
    const start = stretches.starts[k]!
    let end = start + stretches.bp[k]!
    for (const hole of holes) {
      end += hole.start >= start && hole.start < end ? hole.end - hole.start : 0
    }
    return end
  }
  const leaveOf = (k: number) =>
    stretches.against[k] === 1 ? stretches.starts[k]! : highOf(k)
  const rejoinOf = (k: number) =>
    stretches.against[k] === 1 ? highOf(k) : stretches.starts[k]!
  // a stretch's bp of the walk, which adds and skips what was folded away in it
  const walkedBp = (k: number) => {
    let bp = stretches.bp[k]!
    if (foldedAway?.kind === 'changes') {
      const { order } = foldedAway
      const end = foldedAway.to[k]!
      for (let i = foldedAway.from[k]!; i < end; i++) {
        bp += foldedAway.addedBp[order[i]!]! - foldedAway.skippedBp[order[i]!]!
      }
    }
    return bp
  }
  walks.names.forEach((name, p) => {
    const first = walks.offsets[p]!
    const last = walks.offsets[p + 1]! - 1
    const lead = walks.starts[p]! + walks.leadBp[p]!
    const { after } = walks
    let at = lead + (last >= first ? walkedBp(first) : 0)
    for (let k = first + 1; k <= last; k++) {
      const own = stretches.offBefore[k]!
      if (own > 0) {
        push(name, {
          hapStart: stretches.hapStarts ? stretches.hapStarts[k]! - own : at,
          own,
          missing: 0,
          n: 0,
          leave: leaveOf(k - 1),
          leaveAgainst: stretches.against[k - 1]!,
          rejoin: rejoinOf(k),
          rejoinAgainst: stretches.against[k]!,
        })
      }
      at += own + walkedBp(k)
    }
    if (last >= first && rejoining(after.kinds[p]!)) {
      push(name, {
        hapStart: walks.ends[p]! - walks.tailBp[p]!,
        own: after.ownBp[p]!,
        missing: after.missingBp[p]!,
        n: after.nBp?.[p] ?? 0,
        leave: leaveOf(last),
        leaveAgainst: stretches.against[last]!,
        rejoin: after.pos[p]!,
        rejoinAgainst: after.reversed[p]!,
      })
    }
  })
  return {
    names,
    hapStarts: Float64Array.from(hapStarts),
    ownBp: Float64Array.from(ownBp),
    missingBp: Float64Array.from(missingBp),
    nBp: Float64Array.from(nBp),
    leavePos: Float64Array.from(leavePos),
    leaveReversed: Uint8Array.from(leaveReversed),
    rejoinPos: Float64Array.from(rejoinPos),
    rejoinReversed: Uint8Array.from(rejoinReversed),
  }
}
