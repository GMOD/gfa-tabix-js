/** The fewest shared bp a chain has, unless asked otherwise */
const MIN_SHARED_BP = 100

/** The gap, on either walk, that ends a run of a chain */
const RUN_GAP_BP = 10_000

/**
 * Above this many passes by one walk times passes by the other, summed over
 * nodes, the nodes with the most pair their passes in order from each end
 */
export const ANCHOR_BUDGET = 1_000_000

const IN_ORDER_PAIRS = 4

/**
 * A walk as the matcher reads it, an entry a step. `strands` is 1 forward, -1
 * reversed and 0 where the source does not state it. `starts` and `ends` place
 * each step along the walk, so a stretch no step covers is a gap between one
 * step's end and the next one's start.
 */
export interface PairedWalk {
  ids: Int32Array
  strands: Int8Array
  starts: Float64Array
  ends: Float64Array
}

/**
 * Steps of two walks paired in one direction. `first[k]` pairs with
 * `second[k]`: `first` ascends, and `second` ascends on strand 1 and descends
 * on -1. `sharedBp` is the first walk's bp over its paired steps.
 */
export interface WalkChain {
  strand: 1 | -1
  first: Int32Array
  second: Int32Array
  sharedBp: number
}

export interface PairWalksOptions {
  /** The fewest shared bp a chain, or a run of one, has; 100 unless set */
  minSharedBp?: number
  /**
   * `runs`, the default, cuts a chain at a gap of 10 kb and at one wider than
   * the bp it shares on either side; `chains` leaves each chain whole
   */
  cut?: 'runs' | 'chains'
  /**
   * The most chains to look for, heaviest first. Unset, walks that share many
   * nodes in no common order take time in the square of their steps.
   */
  maxChains?: number
}

// Every pair of a step of each walk on one node, in the first walk's order and
// in the second's within a step. `turn` is 1 where both pass the node the same
// way, -1 where they pass it opposite ways and 0 where either states no strand.
interface Anchors {
  first: Int32Array
  second: Int32Array
  weight: Float64Array
  turn: Int8Array
}

function passesOf(ids: Int32Array) {
  const passes = new Map<number, number>()
  for (const id of ids) {
    passes.set(id, (passes.get(id) ?? 0) + 1)
  }
  return passes
}

function stepsByNode(ids: Int32Array) {
  const steps = new Map<number, number[]>()
  ids.forEach((id, j) => {
    const on = steps.get(id)
    if (on === undefined) {
      steps.set(id, [j])
    } else {
      on.push(j)
    }
  })
  return steps
}

function nodesPairedInOrder(
  passes: Map<number, number>,
  stepsOn: Map<number, number[]>,
) {
  const products: { id: number; product: number; inOrder: number }[] = []
  let total = 0
  for (const [id, count] of passes) {
    const others = stepsOn.get(id)?.length ?? 0
    const product = count * others
    total += product
    products.push({
      id,
      product,
      inOrder: count * Math.min(IN_ORDER_PAIRS, others),
    })
  }
  const inOrder = new Set<number>()
  if (total > ANCHOR_BUDGET) {
    products.sort((a, b) => b.product - a.product)
    for (const { id, product, inOrder: count } of products) {
      if (total > ANCHOR_BUDGET) {
        inOrder.add(id)
        total -= product - count
      }
    }
  }
  return inOrder
}

// The passes in the place of pass `rank`, counted from either end of either
// walk
function endRanks(rank: number, passes: number, others: number) {
  return [
    ...new Set([
      rank,
      rank + others - passes,
      others - 1 - rank,
      passes - 1 - rank,
    ]),
  ]
    .filter(r => r >= 0 && r < others)
    .sort((a, b) => a - b)
}

function anchorsOf(first: PairedWalk, second: PairedWalk): Anchors {
  const stepsOn = stepsByNode(second.ids)
  const passes = passesOf(first.ids)
  const inOrder = nodesPairedInOrder(passes, stepsOn)
  const ranks = new Map<number, number>()
  const a: number[] = []
  const b: number[] = []
  first.ids.forEach((id, i) => {
    const rank = ranks.get(id) ?? 0
    ranks.set(id, rank + 1)
    if (first.ends[i]! > first.starts[i]!) {
      const steps = stepsOn.get(id) ?? []
      const paired = inOrder.has(id)
        ? endRanks(rank, passes.get(id) ?? 0, steps.length).map(r => steps[r]!)
        : steps
      for (const j of paired) {
        a.push(i)
        b.push(j)
      }
    }
  })
  return {
    first: Int32Array.from(a),
    second: Int32Array.from(b),
    weight: Float64Array.from(a, i => first.ends[i]! - first.starts[i]!),
    turn: Int8Array.from(
      a,
      (i, k) => first.strands[i]! * second.strands[b[k]!]!,
    ),
  }
}

function keepAnchors(anchors: Anchors, keep: (k: number) => boolean): Anchors {
  const kept: number[] = []
  for (let k = 0; k < anchors.first.length; k++) {
    if (keep(k)) {
      kept.push(k)
    }
  }
  return {
    first: Int32Array.from(kept, k => anchors.first[k]!),
    second: Int32Array.from(kept, k => anchors.second[k]!),
    weight: Float64Array.from(kept, k => anchors.weight[k]!),
    turn: Int8Array.from(kept, k => anchors.turn[k]!),
  }
}

/** The bp between two steps of a walk, in either order */
export function stepGap({ starts, ends }: PairedWalk, i: number, j: number) {
  return starts[Math.max(i, j)]! - ends[Math.min(i, j)]!
}

// A chain cut into runs. A run ends at a gap of RUN_GAP_BP on either walk, and
// at a gap wider than the bp the run shares on either side of it, so a few
// bases strung across a long stretch never make one run.
function runsOf(
  first: PairedWalk,
  second: PairedWalk,
  anchors: Anchors,
  chain: number[],
  minSharedBp: number,
) {
  const gaps = chain.map((k, n) => {
    const before = chain[n - 1]
    return before === undefined
      ? 0
      : Math.max(
          stepGap(first, anchors.first[before]!, anchors.first[k]!),
          stepGap(second, anchors.second[before]!, anchors.second[k]!),
        )
  })
  const weightTo = [0]
  let weight = 0
  for (const k of chain) {
    weight += anchors.weight[k]!
    weightTo.push(weight)
  }
  const weightOf = (from: number, to: number) => weightTo[to]! - weightTo[from]!
  const widestCut = (from: number, to: number) => {
    let widest = -1
    for (let n = from + 1; n < to; n++) {
      const gap = gaps[n]!
      if (
        (gap >= RUN_GAP_BP ||
          gap > Math.min(weightOf(from, n), weightOf(n, to))) &&
        (widest === -1 || gap > gaps[widest]!)
      ) {
        widest = n
      }
    }
    return widest
  }
  const runs: [number, number][] = []
  const pending: [number, number][] = [[0, chain.length]]
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [from, to] = next
    const cut = widestCut(from, to)
    if (cut === -1) {
      runs.push([from, to])
    } else {
      pending.push([cut, to], [from, cut])
    }
  }
  return runs
    .filter(([from, to]) => weightOf(from, to) >= minSharedBp)
    .map(([from, to]) => chain.slice(from, to))
}

// The heaviest chain of anchors that can run `strand`'s way, strictly
// ascending in the first walk's steps and in the second's, descending in the
// second's on -1: a prefix maximum over the second walk's steps, each first
// step's anchors taken so that none chains to another of its own step
function heaviestChain(anchors: Anchors, strand: 1 | -1, columns: number) {
  const { first, second, weight, turn } = anchors
  const count = first.length
  const score = new Float64Array(count)
  const previous = new Int32Array(count).fill(-1)
  const tree = new Int32Array(columns + 1).fill(-1)
  let end = -1
  let from = 0
  while (from < count) {
    let to = from
    while (to + 1 < count && first[to + 1] === first[from]) {
      to++
    }
    for (let n = 0; n <= to - from; n++) {
      const k = strand === -1 ? from + n : to - n
      if (turn[k] !== -strand) {
        const column = strand === -1 ? columns - 1 - second[k]! : second[k]!
        let before = -1
        for (let p = column; p > 0; p -= p & -p) {
          const best = tree[p]!
          if (best !== -1 && (before === -1 || score[best]! > score[before]!)) {
            before = best
          }
        }
        score[k] = weight[k]! + (before === -1 ? 0 : score[before]!)
        previous[k] = before
        for (let p = column + 1; p <= columns; p += p & -p) {
          const best = tree[p]!
          if (best === -1 || score[k] > score[best]!) {
            tree[p] = k
          }
        }
        if (end === -1 || score[k] > score[end]!) {
          end = k
        }
      }
    }
    from = to + 1
  }
  const chain: number[] = []
  for (let k = end; k !== -1; k = previous[k]!) {
    chain.push(k)
  }
  return {
    chain: chain.reverse(),
    weight: end === -1 ? 0 : score[end]!,
    strand,
  }
}

function heavierChain(anchors: Anchors, columns: number) {
  const forward = heaviestChain(anchors, 1, columns)
  const turned = heaviestChain(anchors, -1, columns)
  return turned.weight > forward.weight ? turned : forward
}

/**
 * Pairs the steps of two walks that pass the same node, as chains that run
 * the same way along both: the heaviest chain in whichever direction shares
 * more, then the heaviest of the steps still unpaired, until none shares
 * `minSharedBp`. Chains come in the order they are found, and `runs` cuts each
 * where it lies.
 *
 * Every step pairs at most once. A repeat's copies pair off while both walks
 * have one left. Which copy is left over can change when the walks are
 * swapped; the bp the first chain shares does not. A step with no stated
 * strand pairs either way, and a chain that could run both ways runs forward.
 */
export function pairWalks(
  first: PairedWalk,
  second: PairedWalk,
  {
    minSharedBp = MIN_SHARED_BP,
    cut = 'runs',
    maxChains = Infinity,
  }: PairWalksOptions = {},
) {
  const columns = second.ids.length
  const usedFirst = new Uint8Array(first.ids.length)
  const usedSecond = new Uint8Array(columns)
  const chains: WalkChain[] = []
  let anchors = anchorsOf(first, second)
  let best = heavierChain(anchors, columns)
  for (
    let found = 0;
    found < maxChains && best.weight > 0 && best.weight >= minSharedBp;
    found++
  ) {
    const live = anchors
    const runs =
      cut === 'runs'
        ? runsOf(first, second, live, best.chain, minSharedBp)
        : [best.chain]
    for (const run of runs) {
      const chain: WalkChain = {
        strand: best.strand,
        first: Int32Array.from(run, k => live.first[k]!),
        second: Int32Array.from(run, k => live.second[k]!),
        sharedBp: run.reduce((bp, k) => bp + live.weight[k]!, 0),
      }
      chains.push(chain)
      chain.first.forEach(i => (usedFirst[i] = 1))
      chain.second.forEach(j => (usedSecond[j] = 1))
    }
    // a chain with no run long enough leaves its steps free for other pairs
    const spent = new Set(runs.length > 0 ? [] : best.chain)
    anchors = keepAnchors(
      live,
      k =>
        !spent.has(k) &&
        usedFirst[live.first[k]!] === 0 &&
        usedSecond[live.second[k]!] === 0,
    )
    best = heavierChain(anchors, columns)
  }
  return chains
}
