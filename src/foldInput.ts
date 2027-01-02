import { panSNHaplotypeOrSample } from './util.ts'
import { fragmentRuns, refuseRevisited } from './walkRuns.ts'

import type { GraphTables } from './util.ts'
import type { WalkEnds, WalkRuns } from './walkRuns.ts'

const notContained = (name: string) =>
  new Error(
    `${name} goes on to reference outside the range, which a fold would take for sequence of its own; read the range with contained: true`,
  )

/**
 * A read of getGraphForRange as `@jbrowse/graph-fold`'s `foldGraph` takes it:
 * `foldGraph(nodes, tracks, { ...options, threshold })`. The read needs
 * `contained: true`. Throws where a walk has a step on the reference that the
 * reference's walk does not make, and where a hole in the reference breaks its
 * walk in two, since a fold of either is wrong and does not say so.
 * A hole past the range is taken out of `ends`, and so out of a branch's
 * `beyond`: no walk skips it.
 *
 * A placeholder is not marked `lengthOnly`. A fold tells alleles apart by their
 * length, which a placeholder has, and keeps each node so marked to the walks
 * that step it, so the haplotypes of one insertion would be counted apart.
 */
export function foldGraphInput({
  tables,
  refName,
  holes,
}: {
  tables: GraphTables
  refName: string
  holes: WalkRuns['holes']
}) {
  const { nodes, walks, revisited } = tables
  const { names, offsets, steps, reversed, starts, refStarts } = walks
  if (!refStarts) {
    throw new Error(
      'The tables have no walks.refStarts, without which a fold misses what crosses the edge of the range',
    )
  }
  // foldGraph refuses such a graph and says why
  const refusedByFold = revisited > 0
  const pieces = names.filter(name => name === names[0]).length
  if (pieces > 1 && !refusedByFold) {
    throw new Error(
      `${refName} is in ${pieces} pieces over the range, as it is where it has a hole, and a fold needs it in one; read a range that lies, with its context, on one side of the hole`,
    )
  }
  const onReference = new Uint8Array(nodes.names.length)
  for (let k = 0; k < (offsets[1] ?? 0); k++) {
    onReference[steps[k]!] = 1
  }
  const tracks = names.map((name, w) => {
    const sequence: string[] = []
    for (let k = offsets[w]!; k < offsets[w + 1]!; k++) {
      const node = steps[k]!
      if (
        !refusedByFold &&
        onReference[node] === 0 &&
        !Number.isNaN(refStarts[k]!)
      ) {
        throw notContained(name)
      }
      sequence.push(`${reversed[k] === 1 ? '-' : ''}${nodes.names[node]}`)
    }
    return {
      name,
      haplotype: panSNHaplotypeOrSample(name),
      indexOfFirstBase: starts[w]!,
      sequence,
    }
  })
  const runs = fragmentRuns(
    tables,
    refName,
    holes.map(hole => ({ ...hole, refName })),
  )
  return {
    nodes: nodes.names.map((name, i) => ({
      name,
      sequenceLength: nodes.lengths[i]!,
    })),
    tracks,
    options: {
      referenceRevisits: revisited,
      ends: {
        before: withoutHoles(runs.walks.before, runs),
        after: withoutHoles(runs.walks.after, runs),
      },
    },
  }
}

// The ends with each far breakpoint moved towards the drawn stretch by the bp of
// the holes between the two. graph-fold counts the reference from the one to the
// other as deleted
function withoutHoles(
  ends: WalkEnds,
  { drawn, holes }: Pick<WalkRuns, 'drawn' | 'holes'>,
): WalkEnds {
  const between = (from: number, to: number) =>
    holes.reduce(
      (bp, { start, end }) =>
        bp + Math.max(0, Math.min(end, to) - Math.max(start, from)),
      0,
    )
  return {
    ...ends,
    pos: ends.pos.map(pos =>
      pos > drawn.end
        ? pos - between(drawn.end, pos)
        : pos < drawn.start
          ? pos + between(pos, drawn.start)
          : pos,
    ),
  }
}

const trackOf = (name: string) => ({
  name,
  haplotype: panSNHaplotypeOrSample(name),
})

// foldRuns takes the reference apart from the other walks, and the columns of
// `walks` have it first
const pastReference = (ends: WalkEnds) => ({
  kinds: ends.kinds.subarray(1),
  pos: ends.pos.subarray(1),
  reversed: ends.reversed.subarray(1),
  ownBp: ends.ownBp.subarray(1),
  missingBp: ends.missingBp.subarray(1),
})

/**
 * A read of getRunsForRange or getLineRunsForRange as `@jbrowse/graph-fold`'s
 * `foldRuns` takes it: `foldRuns(foldRunsInput(runs), { threshold })`. The read
 * needs `contained: true`. Throws where a stretch lies off the reference's
 * nodes. foldRuns itself refuses a reference with a hole in it.
 */
export function foldRunsInput<F>(
  runs: Omit<WalkRuns, 'foldedAway'> & { foldedAway?: F },
) {
  const { walks, stretches, reference, drawn, revisited, foldedAway } = runs
  const refused = refuseRevisited(revisited)
  if (refused) {
    throw refused
  }
  walks.names.forEach((name, w) => {
    for (let k = walks.offsets[w]!; k < walks.offsets[w + 1]!; k++) {
      const start = stretches.starts[k]!
      if (start < drawn.start || start + stretches.bp[k]! > drawn.end) {
        throw notContained(name)
      }
    }
  })
  // absent and not undefined, for a caller with exactOptionalPropertyTypes
  const held: { foldedAway?: F } =
    foldedAway === undefined ? {} : { foldedAway }
  return {
    reference: {
      track: trackOf(walks.names[0] ?? runs.refName),
      nodes: reference.names.map((name, i) => ({
        name,
        sequenceLength: reference.lengths[i]!,
      })),
      starts: reference.starts,
    },
    tracks: walks.names.slice(1).map(trackOf),
    offsets: walks.offsets.subarray(1),
    leadBp: walks.leadBp.subarray(1),
    tailBp: walks.tailBp.subarray(1),
    ends: {
      before: pastReference(withoutHoles(walks.before, runs)),
      after: pastReference(withoutHoles(walks.after, runs)),
    },
    stretches,
    ...held,
  }
}
