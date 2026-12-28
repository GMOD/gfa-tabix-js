import { readdirSync } from 'node:fs'

import { APART_BP } from './foldedTile.ts'
import { ownRuns } from './ownRuns.ts'
import {
  HollowWalkFile,
  firstDifference,
  readsOf,
  walkFileFrom,
  walkFileOf,
} from './testing.ts'
import { WalkContainer } from './walkContainer.ts'

import type { RunsForRange, RunsForRangeOptions } from './walkFile.ts'

const DATA = new URL('../test_data/', import.meta.url).pathname

const settle = <T>(promise: Promise<T>) =>
  promise.then(
    value => ({ value, error: undefined }),
    (error: unknown) => ({ value: undefined, error: String(error) }),
  )

// `runs` with each change folded away as the gap between two stretches it is
function opened({ stretches, walks, foldedAway, ...rest }: RunsForRange) {
  const { from, to, order, starts, skippedBp, addedBp } = foldedAway!
  const out = {
    starts: [] as number[],
    bp: [] as number[],
    against: [] as number[],
    offBefore: [] as number[],
    loaded: [] as number[],
  }
  const offsets = [0]
  for (let p = 0; p < walks.names.length; p++) {
    for (let k = walks.offsets[p]!; k < walks.offsets[p + 1]!; k++) {
      const against = stretches.against[k]!
      let low = stretches.starts[k]!
      let high = low + stretches.bp[k]!
      let own = stretches.offBefore[k]!
      let loaded = stretches.loaded[k]!
      const push = (start: number, end: number) => {
        out.starts.push(start)
        out.bp.push(end - start)
        out.against.push(against)
        out.offBefore.push(own)
        out.loaded.push(loaded)
      }
      for (let i = from[k]!; i < to[k]!; i++) {
        const c = order[i]!
        const left = starts[c]!
        const right = left + skippedBp[c]!
        if (against) {
          push(right, high)
          high = left
        } else {
          push(low, left)
          low = right
        }
        own = addedBp[c]!
        loaded = 1
      }
      push(low, high)
    }
    offsets.push(out.starts.length)
  }
  return {
    ...rest,
    walks: { ...walks, offsets: Int32Array.from(offsets) },
    stretches: {
      starts: Float64Array.from(out.starts),
      bp: Float64Array.from(out.bp),
      against: Uint8Array.from(out.against),
      offBefore: Float64Array.from(out.offBefore),
      loaded: Uint8Array.from(out.loaded),
    },
  }
}

// The nodes of `whole` joined as `joined` joins them
function joinedAs(
  whole: RunsForRange['reference'],
  joined: RunsForRange['reference'],
): RunsForRange['reference'] {
  const firsts = new Set(joined.starts)
  const names: string[][] = []
  const starts: number[] = []
  const lengths: number[] = []
  whole.names.forEach((name, i) => {
    if (firsts.has(whole.starts[i]!)) {
      names.push([])
      starts.push(whole.starts[i]!)
      lengths.push(0)
    }
    names.at(-1)!.push(name)
    lengths[lengths.length - 1]! += whole.lengths[i]!
  })
  return {
    names: names.map(held =>
      held.length === 1 ? held[0]! : `${held[0]}~${held.at(-1)}`,
    ),
    starts: Float64Array.from(starts),
    lengths: Int32Array.from(lengths),
  }
}

// What a read with a `threshold` breaks of what it promises beside the same
// read without
function broken(whole: RunsForRange, folded: RunsForRange, threshold: number) {
  const { foldedAway, stretches, walks, reference } = folded
  if (!foldedAway) {
    return 'no foldedAway'
  }
  const { order, starts, skippedBp, addedBp } = foldedAway
  const problems: string[] = []
  const places = new Set([
    ...reference.starts,
    ...Array.from(reference.starts, (s, i) => s + reference.lengths[i]!),
  ])
  for (let p = 0; p < walks.names.length; p++) {
    for (let k = walks.offsets[p]!; k < walks.offsets[p + 1]!; k++) {
      const from = stretches.starts[k]!
      const to = from + stretches.bp[k]!
      const inside = Array.from(
        order.subarray(foldedAway.from[k], foldedAway.to[k]),
      )
      const along = stretches.against[k] === 1 ? inside.reverse() : inside
      let reached = from
      let group: number[] = []
      const judge = () => {
        // a group no part of which reaches the threshold, by either sum
        for (const changed of [addedBp, skippedBp]) {
          for (let a = 0; a < group.length; a++) {
            let score = 0
            for (let b = a; b < group.length; b++) {
              const c = group[b]!
              const before = group[b - 1]
              score +=
                changed[c]! -
                (b === a
                  ? 0
                  : starts[c]! - starts[before!]! - skippedBp[before!]!)
              if (score >= threshold) {
                // a longer group may fall by APART_BP inside, which parts it
                problems.push(`a group at ${starts[c]} scores ${score}`)
              }
            }
          }
        }
        group = []
      }
      along.forEach((c, i) => {
        const read = starts[c]! - reached
        if (!(addedBp[c]! < threshold && skippedBp[c]! < threshold)) {
          problems.push(`a change of ${threshold} bp or more at ${starts[c]}`)
        }
        if (!(read > 0)) {
          problems.push(`a change at ${starts[c]} not past the one before`)
        }
        if (i === 0 && read < APART_BP && from > folded.drawn.start) {
          problems.push(`a change ${read} bp into its stretch`)
        }
        if (read >= APART_BP) {
          judge()
        }
        group.push(c)
        reached = starts[c]! + skippedBp[c]!
        if (!places.has(starts[c]!) || !places.has(reached)) {
          problems.push(`no reference node ends at ${starts[c]}`)
        }
      })
      judge()
      // the read's own edge is no end of the walk
      if (
        inside.length > 0 &&
        to - reached < APART_BP &&
        to < folded.drawn.end
      ) {
        problems.push(`a change ${to - reached} bp from its stretch's end`)
      }
      // a plain read's stretches can lie off the reference's nodes
      if (
        [from, to].some(
          bp =>
            bp >= folded.drawn.start &&
            bp <= folded.drawn.end &&
            !places.has(bp),
        )
      ) {
        problems.push(`no reference node ends with the stretch at ${from}`)
      }
    }
  }
  const difference = firstDifference(opened(folded), {
    ...whole,
    reference: joinedAs(whole.reference, reference),
  })
  return [
    ...problems.slice(0, 3),
    ...(difference === undefined ? [] : [difference]),
  ].join('; ')
}

const foldedCount = (runs: RunsForRange) => runs.foldedAway?.order.length ?? 0

const LIFTED = { byteBudget: Infinity, departureByteBudget: Infinity }

async function heldTo(
  file: HollowWalkFile,
  [refName, start, end]: [string, number, number],
  thresholds: number[],
  opts: RunsForRangeOptions,
) {
  const whole = await settle(file.getRunsForRange(refName, start, end, opts))
  const problems: string[] = []
  let folded = 0
  for (const threshold of thresholds) {
    const read = await settle(
      file.getRunsForRange(refName, start, end, { ...opts, threshold }),
    )
    const found =
      whole.value && read.value
        ? broken(whole.value, read.value, threshold)
        : whole.error === read.error
          ? ''
          : `${whole.error} against ${read.error}`
    if (found !== '') {
      problems.push(
        `${refName}:${start}-${end} ${JSON.stringify(opts)} at ${threshold}: ${found}`,
      )
    }
    folded += read.value ? foldedCount(read.value) : 0
  }
  return { problems, folded }
}

test('every fixture read with a threshold is its runs with changes folded away, contained or not, its walks read in full or not', async () => {
  const problems: string[] = []
  for (const name of readdirSync(DATA).filter(n => n.endsWith('.walks.gz'))) {
    const file = new HollowWalkFile({ walksPath: `${DATA}${name}` })
    const sequences = await settle(file.getReferenceSequences())
    for (const refName of sequences.value ?? []) {
      const length = await file.getSequenceLength(refName)
      const third = Math.ceil(length / 3)
      for (const [start, end] of [
        [0, length],
        [third, 2 * third],
      ] as const) {
        for (const contained of [false, true]) {
          for (const unabridged of ['all', 'none'] as const) {
            const held = await heldTo(
              file,
              [refName, start, end],
              [1, 10, 1000],
              {
                ...LIFTED,
                contained,
                unabridged,
                context: contained ? 7 : 0,
              },
            )
            problems.push(held.problems.map(p => `${name} ${p}`).join('\n'))
          }
        }
      }
    }
  }
  expect(problems.filter(Boolean)).toEqual([])
}, 1_000_000)

// Reference nodes 1 to n of the given lengths, a node of a walk's own past
// them by its bp, and walks as steps: a node's number, negative where the walk
// reads it reversed, or `+bp` for a node of its own
type Step = number | `+${number}`

interface Walk {
  name: string
  steps: Step[]
  // whether its pieces are moved to detail units
  abridged?: boolean
  // where its contig breaks: a step's index, the bp the assembly lacks there
  // and how many of them it states as N
  breakAt?: { step: number; missingBp: number; nBp: number }
}

const SEQ = 'R#0#c'

const least = (values: number[]) =>
  values.reduce((a, b) => Math.min(a, b), Infinity)

// Columns of handles as delta tokens, each from the last of the one before
const deltaTokens = () => {
  let previous = 0
  return (handles: number[]) =>
    handles
      .map(handle => {
        const id = handle >> 1
        const delta = 2 * (id - previous) + (handle & 1)
        previous = id
        return delta
      })
      .join(',') || '.'
}

// A walk file of them, its tiles `tile` bp, in the rows gfa-to-tabix writes
function walkLines(lengths: number[], tile: number, walks: Walk[]) {
  const starts = lengths.map((_, i) =>
    lengths.slice(0, i).reduce((sum, bp) => sum + bp, 0),
  )
  const tileOf = (node: number) => Math.floor(starts[node - 1]! / tile) * tile
  const endOf = (node: number) => starts[node - 1]! + lengths[node - 1]!
  const own = new Map<number, number>()
  const ownId = (bp: number) => {
    const id = lengths.length + bp
    own.set(id, bp)
    return id
  }
  const lines = [
    `#walks format:i:8 tile:i:${tile} revisited:i:0`,
    '#reference R',
    ...walks.map(({ name }) => `#haplotype ${name}`),
  ]
  const flip = (handle: number) => handle ^ 1
  // the routes of a tile or a detail unit, each kept the way round it was
  // first taken
  const routesOf = () => {
    const routes: number[][][] = []
    const numbers = new Map<string, number>()
    return {
      choose: (entry: number[], inside: number[], exit: number[]) => {
        const key = JSON.stringify([entry, inside, exit])
        const turned = JSON.stringify([
          exit.map(flip),
          inside.map(flip).reverse(),
          entry.map(flip),
        ])
        const flipped = !numbers.has(key) && numbers.has(turned)
        if (!numbers.has(key) && !flipped) {
          numbers.set(key, routes.length)
          routes.push([entry, inside, exit])
        }
        return { number: numbers.get(flipped ? turned : key)!, flipped }
      },
      rows: (at: string) => {
        const delta = deltaTokens()
        const nodes = [
          ...new Set(routes.flatMap(([, inside]) => inside!.map(h => h >> 1))),
        ].sort((a, b) => a - b)
        return [
          ...(nodes.length > 0
            ? [
                `${at} nodes ${nodes.map((id, k) => id - (nodes[k - 1] ?? 0)).join(',')} ${nodes.map(id => own.get(id)).join(',')}`,
              ]
            : []),
          ...routes.map(
            route => `${at} route ${route.map(part => delta(part)).join(' ')}`,
          ),
        ]
      },
    }
  }
  const tiles = new Map<
    number,
    {
      routes: ReturnType<typeof routesOf>
      walks: string[]
      details: string[][]
      blocks: string[]
    }
  >()
  lengths.forEach((_, i) => {
    const at = tileOf(i + 1)
    if (!tiles.has(at)) {
      tiles.set(at, { routes: routesOf(), walks: [], details: [], blocks: [] })
    }
  })
  const departures: string[] = []
  for (const { name, steps, abridged = false, breakAt } of walks) {
    const path = `${name}#w`
    let hapStart = 0
    let last: number | undefined
    const parts = breakAt
      ? [steps.slice(0, breakAt.step), steps.slice(breakAt.step)]
      : [steps]
    parts.forEach((part, w) => {
      const handles = part.map(step =>
        typeof step === 'number'
          ? step < 0
            ? -2 * step + 1
            : 2 * step
          : 2 * ownId(Number(step.slice(1))),
      )
      const isOn = (handle: number) => handle >> 1 <= lengths.length
      const bpOf = (handle: number) =>
        isOn(handle) ? lengths[(handle >> 1) - 1]! : own.get(handle >> 1)!
      const first = handles.findIndex(isOn)
      const begins = (handle: number) =>
        handle & 1 ? endOf(handle >> 1) : starts[(handle >> 1) - 1]!
      const leaves = (handle: number) =>
        handle & 1 ? starts[(handle >> 1) - 1]! : endOf(handle >> 1)
      if (w > 0 && breakAt && last !== undefined) {
        const [leave, rejoin] = [leaves(last), begins(handles[first]!)]
        const missing = breakAt.missingBp
        departures.push(
          `${SEQ} ${Math.min(leave, rejoin)} ${Math.max(leave, rejoin, Math.min(leave, rejoin) + 1)} departure ${path} ${hapStart} ${missing} ${missing} ${leave} ${last & 1 ? '-' : '+'} 1 ${rejoin} ${handles[first]! & 1 ? '-' : '+'} 1 .${breakAt.nBp > 0 ? ` nBp:i:${breakAt.nBp}` : ''}`,
        )
        hapStart += missing
      }
      const fragStart = hapStart
      let piece = 0
      let from = 0
      const close = (to: number) => {
        const held = handles.slice(from, to)
        const on = held.flatMap((h, k) => (isOn(h) ? [k] : []))
        const tileAt = tileOf(held[on[0]!]! >> 1)
        const at = tiles.get(tileAt)!
        const bp = held.reduce((sum, h) => sum + bpOf(h), 0)
        const routes = abridged ? routesOf() : at.routes
        const choices: { number: number; flipped: boolean }[] = []
        const blocks: string[] = []
        let reached = 0
        let block: { begin: number; bp: number; against: number } | undefined
        const endBlock = () => {
          if (block) {
            blocks.push(
              `${block.begin - reached}${block.against ? '-' : '+'}${block.bp}`,
            )
            reached = block.begin + (block.against ? -block.bp : block.bp)
          }
          block = undefined
        }
        on.forEach((k, i) => {
          const before = on[i - 1]
          const handle = held[k]!
          const inside = held.slice((before ?? -1) + 1, k)
          const follows =
            before !== undefined &&
            inside.length === 0 &&
            handle === held[before]! + (handle & 1 ? -2 : 2)
          if (!follows && (before !== undefined || k > 0)) {
            choices.push(
              routes.choose(
                before === undefined ? [] : [held[before]!],
                inside,
                [handle],
              ),
            )
          }
          if (!follows || !block) {
            endBlock()
            const off = inside.reduce((sum, h) => sum + bpOf(h), 0)
            if (off > 0) {
              blocks.push(String(off))
            }
            block = { begin: begins(handle), bp: 0, against: handle & 1 }
          }
          block.bp += bpOf(handle)
        })
        endBlock()
        const tail = held.slice(on.at(-1)! + 1)
        if (tail.length > 0) {
          choices.push(routes.choose([held[on.at(-1)!]!], tail, []))
          blocks.push(String(tail.reduce((sum, h) => sum + bpOf(h), 0)))
        }
        let number = 0
        const list =
          choices
            .map(choice => {
              const delta = 2 * (choice.number - number) + +choice.flipped
              number = choice.number
              return delta
            })
            .join(',') || '.'
        const id = `${path} ${fragStart} ${hapStart} ${piece} ${held.length}`
        const walk = `walk ${id} ${held[on[0]!]} ${list}`
        if (abridged) {
          const low = least(on.map(k => starts[(held[k]! >> 1) - 1]!))
          const high = -least(on.map(k => -endOf(held[k]! >> 1)))
          const detail = `${SEQ} ${tileAt}:${at.details.length} ${low} ${high}`
          at.walks.push(
            `${SEQ} ${tileAt} abridged ${id} ${bp} ${at.details.length}`,
          )
          at.details.push([...routes.rows(detail), `${detail} ${walk}`])
          at.blocks.push(
            `${SEQ} ${tileAt} ${low} ${high} blocks ${path} ${fragStart} ${piece} ${blocks.join(',')}`,
          )
        } else {
          at.walks.push(`${SEQ} ${tileAt} ${walk}`)
        }
        hapStart += bp
        piece++
        from = to
      }
      let tileAt = tileOf(handles[first]! >> 1)
      handles.forEach((handle, k) => {
        if (isOn(handle)) {
          if (tileOf(handle >> 1) !== tileAt) {
            close(k)
            tileAt = tileOf(handle >> 1)
          }
          last = handle
        }
      })
      close(handles.length)
    })
  }
  const inOrder = [...tiles].sort((a, b) => a[0] - b[0])
  for (const [piece, [at, held]] of inOrder.entries()) {
    const nodes = lengths.flatMap((_, i) =>
      tileOf(i + 1) === at ? [i + 1] : [],
    )
    for (const line of [
      `${SEQ} ${at} ref ${SEQ} 0 ${starts[nodes[0]! - 1]} ${piece} ${nodes.length} ${deltaTokens()(nodes.map(id => 2 * id))} ${nodes.map(id => lengths[id - 1]).join(',')} .`,
      ...held.routes.rows(`${SEQ} ${at}`),
      ...held.walks,
      ...held.details.flat(),
      ...held.blocks,
    ]) {
      lines.push(line)
    }
  }
  return [...lines, ...departures]
}

const range = (from: number, to: number): Step[] =>
  Array.from({ length: Math.abs(to - from) + 1 }, (_, k) =>
    to > from ? from + k : from - k,
  )

// [start, bp, against, own bp before] of each stretch of a haplotype, and the
// start, skipped and own bp of each change folded away in it
function shown(runs: RunsForRange, name: string) {
  const { walks, stretches, foldedAway } = runs
  const p = walks.names.indexOf(`${name}#w`)
  return Array.from(
    { length: walks.offsets[p + 1]! - walks.offsets[p]! },
    (_, i) => {
      const k = walks.offsets[p]! + i
      const { from, to, order, starts, skippedBp, addedBp } = foldedAway!
      return {
        on: [
          stretches.starts[k],
          stretches.bp[k],
          stretches.against[k],
          stretches.offBefore[k],
        ],
        folded: Array.from(order.subarray(from[k], to[k]), c => [
          starts[c],
          skippedBp[c],
          addedBp[c],
        ]),
      }
    },
  )
}

// Reference nodes of 60 bp but every third, of 10
const LENGTHS = Array.from({ length: 30 }, (_, i) => (i % 3 === 2 ? 10 : 60))
const at = (node: number) =>
  LENGTHS.slice(0, node - 1).reduce((sum, bp) => sum + bp, 0)
const END = at(31)

const read = async (
  walks: Walk[],
  opts: RunsForRangeOptions,
  tile = 100_000,
) => {
  const file = walkFileFrom(walkFileOf(walkLines(LENGTHS, tile, walks)))
  const { problems } = await heldTo(
    file,
    [SEQ, 0, END],
    [opts.threshold!, 20, 1],
    { ...opts, threshold: undefined },
  )
  expect(problems).toEqual([])
  return file.getRunsForRange(SEQ, 0, END, opts)
}

describe('a read with a threshold', () => {
  test('folds away the changes under it, and keeps the others and the bp of all', async () => {
    const steps = [
      ...range(1, 5),
      '+7',
      ...range(7, 12),
      '+300',
      ...range(13, 30),
    ]
    const runs = await read([{ name: 'A#1', steps: steps as Step[] }], {
      threshold: 100,
      contained: true,
    })
    expect(runs.foldedAway).toMatchObject({
      kind: 'changes',
      threshold: 100,
      apart: 50,
    })
    expect(shown(runs, 'A#1')).toEqual([
      { on: [0, at(13), 0, 0], folded: [[at(6), 10, 7]] },
      { on: [at(13), END - at(13), 0, 300], folded: [] },
    ])
    expect(runs.walks.ends[1]).toBe(END - 10 + 7 + 300)
    const own = ownRuns(runs)
    expect([own.hapStarts[0], own.ownBp[0]]).toEqual([at(13) - 3, 300])
  })

  test('keeps the pieces of one change, less than 50 bp apart, that together reach it, and folds the same pieces 60 bp apart', async () => {
    const near = [...range(1, 8), '+60', 9, '+60', ...range(10, 30)] as Step[]
    const apart = [...range(1, 7), '+60', 8, '+60', ...range(9, 30)] as Step[]
    const runs = await read(
      [
        { name: 'NEAR#1', steps: near },
        { name: 'BACK#1', steps: near.map(turned).reverse() },
        { name: 'APART#1', steps: apart },
      ],
      { threshold: 110 },
    )
    expect(shown(runs, 'NEAR#1').map(s => s.on)).toEqual([
      [0, at(9), 0, 0],
      [at(9), 10, 0, 60],
      [at(10), END - at(10), 0, 60],
    ])
    expect(shown(runs, 'BACK#1').map(s => s.on)).toEqual([
      [at(10), END - at(10), 1, 0],
      [at(9), 10, 1, 60],
      [0, at(9), 1, 60],
    ])
    expect(shown(runs, 'APART#1')).toEqual([
      {
        on: [0, END, 0, 0],
        folded: [
          [at(8), 0, 60],
          [at(9), 0, 60],
        ],
      },
    ])
  })

  test('scores a group along the reference whichever way the walk reads it, and parts it at 50 bp', async () => {
    // 60 bp added, 10 read, 60 added, 40 read, 5 added: the first two reach
    // 110 bp, and 40 bp read before the 60 would not
    const lengths = [200, 200, 10, 40, 200, 200]
    const steps: Step[] = [1, 2, '+60', 3, '+60', 4, '+5', 5, 6]
    const open = (sizes: number[], walks: Walk[]) =>
      walkFileFrom(walkFileOf(walkLines(sizes, 100_000, walks)))
    const uneven = await open(lengths, [
      { name: 'A#1', steps },
      { name: 'B#1', steps: steps.map(turned).reverse() },
    ]).getRunsForRange(SEQ, 0, 850, { threshold: 110 })
    expect(shown(uneven, 'A#1').map(s => s.on[3])).toEqual([0, 60, 60, 5])
    expect(shown(uneven, 'B#1').map(s => s.on[3])).toEqual([0, 5, 60, 60])
    for (const [between, kept] of [
      [49, 3],
      [50, 1],
    ] as const) {
      const runs = await open(
        [200, between, 200],
        [{ name: 'A#1', steps: [1, '+60', 2, '+60', 3] }],
      ).getRunsForRange(SEQ, 0, 400 + between, { threshold: 70 })
      expect(shown(runs, 'A#1')).toHaveLength(kept)
    }
  })

  test('takes a route along the reference with nothing off it for no change', async () => {
    const file = walkFileFrom(
      walkFileOf([
        '#walks format:i:8 tile:i:1000 revisited:i:0',
        '#reference R',
        '#haplotype A#1',
        `${SEQ} 0 ref ${SEQ} 0 0 0 3 2,2,2 200,200,200 .`,
        `${SEQ} 0 route 2 . 2`,
        `${SEQ} 0 walk A#1#w 0 0 0 3 2 0`,
      ]),
    )
    const { problems } = await heldTo(file, [SEQ, 0, 600], [100], {})
    expect(problems).toEqual([])
    const runs = await file.getRunsForRange(SEQ, 0, 600, { threshold: 100 })
    expect(shown(runs, 'A#1')).toEqual([{ on: [0, 600, 0, 0], folded: [] }])
  })

  test('keeps a change less than 50 bp from one it keeps, from a turn, from a jump and from where the walk ends', async () => {
    const runs = await read(
      [
        {
          name: 'BIG#1',
          steps: [...range(1, 8), '+500', 9, '+5', ...range(10, 30)] as Step[],
        },
        {
          name: 'TURN#1',
          steps: [
            ...range(1, 14),
            ...range(-20, -16),
            '+5',
            -15,
            ...range(21, 30),
          ] as Step[],
        },
        {
          name: 'END#1',
          steps: [...range(1, 26), '+5', 27] as Step[],
        },
      ],
      { threshold: 100 },
    )
    expect(shown(runs, 'BIG#1').map(s => s.on[3])).toEqual([0, 500, 5])
    expect(shown(runs, 'TURN#1').flatMap(s => s.folded)).toEqual([])
    expect(shown(runs, 'END#1').map(s => s.on[3])).toEqual([0, 5])
  })

  test('folds away the changes of an inversion and of each reading of a repeat, in the walk’s order', async () => {
    const runs = await read(
      [
        {
          name: 'INV#1',
          steps: [
            ...range(1, 10),
            ...range(-22, -20),
            '+7',
            ...range(-19, -14),
            '+9',
            ...range(-13, -11),
            ...range(23, 30),
          ] as Step[],
        },
        {
          name: 'TWICE#1',
          steps: [
            ...range(1, 10),
            '+7',
            ...range(11, 20),
            ...range(8, 10),
            '+7',
            ...range(11, 30),
          ] as Step[],
        },
      ],
      { threshold: 1000 },
    )
    expect(shown(runs, 'INV#1')).toEqual([
      { on: [0, at(11), 0, 0], folded: [] },
      {
        on: [at(11), at(23) - at(11), 1, 0],
        folded: [
          [at(20), 0, 7],
          [at(14), 0, 9],
        ],
      },
      { on: [at(23), END - at(23), 0, 0], folded: [] },
    ])
    expect(shown(runs, 'TWICE#1')).toEqual([
      { on: [0, at(21), 0, 0], folded: [[at(11), 0, 7]] },
      { on: [at(8), END - at(8), 0, 0], folded: [[at(11), 0, 7]] },
    ])
    expect(runs.foldedAway!.starts).toHaveLength(3)
  })

  test('judges a change at a tile’s edge with those of the next tile, and folds one away from it', async () => {
    const tile = at(10)
    const steps = [
      ...range(1, 8),
      '+60',
      9,
      ...range(10, 13),
      '+7',
      ...range(14, 30),
    ] as Step[]
    const runs = await read([{ name: 'A#1', steps }], { threshold: 100 }, tile)
    expect(shown(runs, 'A#1')).toEqual([
      { on: [0, at(9), 0, 0], folded: [] },
      { on: [at(9), END - at(9), 0, 60], folded: [[at(14), 0, 7]] },
    ])
  })

  test('keeps a break of the assembly with its missing bp and N, and the changes beside it', async () => {
    const steps = [
      ...range(1, 11),
      '+5',
      12,
      ...range(14, 20),
      '+7',
      ...range(21, 30),
    ] as Step[]
    const runs = await read(
      [
        {
          name: 'N#1',
          steps,
          breakAt: { step: 13, missingBp: 900, nBp: 400 },
        },
      ],
      { threshold: 100 },
    )
    const { after, names } = runs.walks
    const p = names.indexOf('N#1#w')
    expect([after.ownBp[p], after.missingBp[p], after.nBp![p]]).toEqual([
      900, 900, 400,
    ])
    expect(shown(runs, 'N#1')).toEqual([
      { on: [0, at(12), 0, 0], folded: [] },
      { on: [at(12), 10, 0, 5], folded: [] },
    ])
  })

  test('folds an abridged walk read in full as any other, and keeps every change of one left hollow', async () => {
    const steps = [...range(1, 5), '+7', ...range(7, 30)] as Step[]
    const walks = [{ name: 'A#1', steps, abridged: true }]
    const full = await read(walks, { threshold: 100, unabridged: 'all' })
    expect(shown(full, 'A#1')).toEqual([
      { on: [0, END, 0, 0], folded: [[at(6), 10, 7]] },
    ])
    const hollow = await read(walks, { threshold: 100, unabridged: 'none' })
    expect(shown(hollow, 'A#1').map(s => s.on)).toEqual([
      [0, at(6), 0, 0],
      [at(7), END - at(7), 0, 7],
    ])
    expect(hollow.stretches.loaded[2]).toBe(0)
    expect(hollow.abridged.walks[0]?.bp).toBe(7)
  })

  test('joins the reference’s nodes where nothing starts or ends between them, but for those beside a stretch’s end', async () => {
    const steps = [...range(1, 5), '+7', ...range(7, 30)] as Step[]
    const runs = await read([{ name: 'A#1', steps }], { threshold: 100 })
    expect(runs.reference).toEqual({
      names: ['1', '2~5', '6', '7~29', '30'],
      starts: Float64Array.of(0, at(2), at(6), at(7), at(30)),
      lengths: Int32Array.of(60, at(6) - at(2), 10, at(30) - at(7), 10),
    })
  })

  test('rejects one under 1 bp', async () => {
    const file = walkFileFrom(walkFileOf(walkLines(LENGTHS, 1000, [])))
    for (const threshold of [0, -5, Number.NaN]) {
      await expect(
        file.getRunsForRange(SEQ, 0, 100, { threshold }),
      ).rejects.toThrow(RangeError)
    }
  })

  test('makes the requests the read without one makes, and no stat() more', async () => {
    const walks = ['A#1', 'B#1', 'C#1'].map(name => ({
      name,
      steps: range(1, 30),
      abridged: name === 'C#1',
    }))
    const requests = async (threshold?: number) => {
      const { data, directory } = walkFileOf(walkLines(LENGTHS, 300, walks))
      let stats = 0
      const stat = data.stat.bind(data)
      data.stat = async () => {
        stats++
        return stat()
      }
      const reads = readsOf(data)
      await walkFileFrom({ data, directory }).getRunsForRange(SEQ, 0, END, {
        threshold,
      })
      return { stats, reads }
    }
    expect(await requests(100)).toEqual(await requests())
  })

  test('leaves hollow a walk whose detail unit cannot be read, as the read without one does', async () => {
    const lines = walkLines(LENGTHS, 100_000, [
      { name: 'A#1', steps: range(1, 30), abridged: true },
      { name: 'B#1', steps: range(1, 29), abridged: true },
    ])
    const { data, directory, units } = walkFileOf(lines, { apart: true })
    const torn = units.find(unit => unit.kind === 'detail')!
    const whole = data.read.bind(data)
    data.read = async (length, position, opts) => {
      if (position <= torn.offset && position + length > torn.offset) {
        throw new Error('no such bytes')
      }
      return whole(length, position, opts)
    }
    const { problems } = await heldTo(
      walkFileFrom({ data, directory }),
      [SEQ, 0, END],
      [100],
      { unabridged: 'all' },
    )
    expect(problems).toEqual([])
  })
})

const turned = (step: Step): Step => (typeof step === 'number' ? -step : step)

function seeded(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, below: (n: number) => Math.floor(next() * n) }
}

// A walk over `count` reference nodes with many small changes, some long ones,
// turns, jumps back and stretches read twice
function randomSteps(
  { next, below }: ReturnType<typeof seeded>,
  count: number,
) {
  const steps: Step[] = []
  const own = (): Step => `+${next() < 0.9 ? 1 + below(40) : 100 + below(900)}`
  let i = 1 + (next() < 0.7 ? 0 : below(count >> 1))
  const along = (to: number) => {
    for (; i <= Math.min(to, count); i++) {
      const roll = next()
      if (roll < 0.05) {
        steps.push(own())
      } else if (roll < 0.1) {
        steps.push(own())
        continue
      } else if (roll < 0.15) {
        continue
      }
      steps.push(i)
    }
  }
  steps.push(i++)
  while (i <= count) {
    along(i + 5 + below(40))
    const roll = next()
    const from = steps.length
    if (roll < 0.15) {
      along(i + below(20))
      for (const step of steps.splice(from).map(turned).reverse()) {
        steps.push(step)
      }
    } else if (roll < 0.25) {
      i = Math.max(1, i - below(30))
    } else if (roll < 0.35) {
      i += below(12)
    } else if (roll < 0.45) {
      const back = i
      i += below(8)
      along(i + below(8))
      i = back
    }
  }
  return next() < 0.2 ? steps.map(turned).reverse() : steps
}

const SEEDS = Number(process.env.SEEDS ?? 300)

test('random windows of random files read with a threshold are their runs with changes folded away', async () => {
  const problems: string[] = []
  let folded = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const random = seeded(seed * 7919)
    const { next, below } = random
    const count = 40 + below(160)
    const lengths = Array.from({ length: count }, () =>
      next() < 0.5 ? 1 + below(12) : 20 + below(90),
    )
    const length = lengths.reduce((sum, bp) => sum + bp, 0)
    const walks = Array.from({ length: 2 + below(5) }, (_, w): Walk => {
      const steps = randomSteps(random, count)
      const middle = 1 + below(steps.length - 1)
      const isOn = (step: Step) => typeof step === 'number'
      const breaks =
        next() < 0.2 &&
        steps.slice(0, middle).some(isOn) &&
        typeof steps[middle - 1] === 'number' &&
        typeof steps[middle] === 'number'
      return {
        name: `H${w}#1`,
        steps,
        abridged: next() < 0.25,
        ...(breaks
          ? { breakAt: { step: middle, missingBp: 700, nBp: 100 * below(3) } }
          : {}),
      }
    })
    const file = walkFileFrom(
      walkFileOf(walkLines(lengths, [300, 1000, 100_000][below(3)]!, walks)),
    )
    for (const [start, end] of [
      [0, length],
      [below(length >> 1), (length >> 1) + below(length >> 1) + 1],
    ] as const) {
      const held = await heldTo(file, [SEQ, start, end], [1, 30, 100, 500], {
        contained: next() < 0.5,
        context: [0, 40, 1000][below(3)]!,
        unabridged: (['all', 'none', 'auto'] as const)[below(3)]!,
      })
      problems.push(held.problems.map(p => `seed ${seed} ${p}`).join('\n'))
      folded += held.folded
    }
  }
  expect(problems.filter(Boolean).slice(0, 5)).toEqual([])
  expect(folded).toBeGreaterThan(100 * SEEDS)
}, 1_000_000)

test('each hands a caller the lines read gives, unit by unit, by the same requests', async () => {
  const path = `${DATA}abridged.R.walks.gz`
  const { LocalFile } = await import('generic-filehandle2')
  const open = () => {
    const data = new LocalFile(path)
    const reads = readsOf(data)
    return {
      reads,
      file: new WalkContainer(data, new LocalFile(`${path}.idx`)),
    }
  }
  const [a, b] = [open(), open()]
  const units = await a.file.units('R#0#chr')
  await b.file.units('R#0#chr')
  const lines: string[][] = []
  await a.file.each(units, undefined, (unit, text, from, linesOf) => {
    lines[units.indexOf(unit)] = linesOf()
    expect(text.slice(from).split('\n').slice(0, -1)).toEqual(linesOf())
  })
  expect(lines).toEqual(await b.file.read(units))
  expect(a.reads).toEqual(b.reads)
})
