import { expect, test } from 'vitest'

import { ANCHOR_BUDGET, pairWalks } from './pairs.ts'

import type { PairWalksOptions, PairedWalk } from './pairs.ts'

interface Step {
  id: number
  strand: 1 | -1 | 0
  bp: number
  gap?: number
}

function walkOf(steps: Step[]): PairedWalk {
  const starts: number[] = []
  const ends: number[] = []
  let at = 0
  for (const { bp, gap = 0 } of steps) {
    starts.push(at + gap)
    at += gap + bp
    ends.push(at)
  }
  return {
    ids: Int32Array.from(steps, s => s.id),
    strands: Int8Array.from(steps, s => s.strand),
    starts: Float64Array.from(starts),
    ends: Float64Array.from(ends),
  }
}

// `>1<2 3`: nodes of 1 kb, a space for a strand that is not stated
const walk = (path: string) =>
  walkOf(
    [...path.matchAll(/([<> ])(\d+)/g)].map(([, strand, id]) => ({
      id: Number(id),
      strand: strand === '>' ? 1 : strand === '<' ? -1 : 0,
      bp: 1000,
    })),
  )

const pairs = (a: PairedWalk, b: PairedWalk, options: PairWalksOptions = {}) =>
  pairWalks(a, b, { cut: 'chains', ...options }).map(
    ({ strand, first, second }) =>
      `${strand === 1 ? '+' : '-'} ${[...first].map((i, k) => `${i}:${second[k]}`).join(' ')}`,
  )

test('identical walks pair in one chain', () => {
  expect(pairs(walk('>1>2>3'), walk('>1>2>3'))).toEqual(['+ 0:0 1:1 2:2'])
})

test('what follows a copy-number change is still paired', () => {
  expect(pairs(walk('>1>2>2>2>3'), walk('>1>2>2>3'))).toEqual([
    '+ 0:0 1:1 2:2 4:3',
  ])
  expect(pairs(walk('>1>2>3'), walk('>1>2>2>2>3'))).toEqual(['+ 0:0 1:3 2:4'])
})

test('an inversion of one node or several is a chain of its own', () => {
  expect(pairs(walk('>1>2>3'), walk('>1<2>3'))).toEqual(['+ 0:0 2:2', '- 1:1'])
  expect(pairs(walk('>1>2>3>4>5>6'), walk('>1>2<4<3>5>6'))).toEqual([
    '+ 0:0 1:1 4:4 5:5',
    '- 2:3 3:2',
  ])
})

test('a walk run backwards pairs in one chain past its own insertions', () => {
  expect(pairs(walk('>1>2>3'), walk('<3>9<2>8<1'))).toEqual(['- 0:4 1:2 2:0'])
})

test('nodes both walks run backwards pair forwards', () => {
  expect(pairs(walk('>1<2>3'), walk('>1<2>3'))).toEqual(['+ 0:0 1:1 2:2'])
})

test('a block moved past another is paired too', () => {
  expect(pairs(walk('>1>2>3>4'), walk('>1>3>2>4'))).toHaveLength(2)
})

test('an inverted duplicate pairs with whichever copy is left', () => {
  const found = pairs(walk('>1>2>2>3'), walk('>1>2<2>3'))
  expect(found).toHaveLength(2)
  expect(found[1]).toMatch(/^- /)
})

test('a step with no stated strand pairs in either direction', () => {
  expect(pairs(walk(' 1 2 3'), walk('>1>2>3'))).toEqual(['+ 0:0 1:1 2:2'])
  expect(pairs(walk(' 1 2 3'), walk('>3>2>1'))).toEqual(['- 0:2 1:1 2:0'])
})

test('a gap between steps ends a run and leaves a chain whole', () => {
  const near = walk('>1>2>3')
  const far = walkOf([
    { id: 1, strand: 1, bp: 1000 },
    { id: 2, strand: 1, bp: 1000 },
    { id: 3, strand: 1, bp: 1000, gap: 5000 },
  ])
  expect(pairs(near, far)).toEqual(['+ 0:0 1:1 2:2'])
  expect(pairs(near, far, { cut: 'runs' })).toEqual(['+ 0:0 1:1', '+ 2:2'])
})

test('empty walks, walks with nothing shared and nodes of no length pair nothing', () => {
  expect(pairs(walk(''), walk('>1'))).toEqual([])
  expect(pairs(walk('>1'), walk(''))).toEqual([])
  expect(pairs(walk('>1'), walk('>2'))).toEqual([])
  const empty = walkOf([{ id: 1, strand: 1, bp: 0 }])
  expect(pairs(empty, empty, { minSharedBp: 0 })).toEqual([])
})

test('a chain that shares under minSharedBp is left out', () => {
  const moved = walk('>1>2>3>4>5')
  const other = walk('>5>1>2>3>4')
  expect(pairs(moved, other)).toHaveLength(2)
  expect(pairs(moved, other, { minSharedBp: 1001 })).toHaveLength(1)
})

test('sharedBp counts the first walk, whose steps can differ in length', () => {
  const long = walkOf([{ id: 1, strand: 1, bp: 700 }])
  const short = walkOf([{ id: 1, strand: 1, bp: 300 }])
  expect(pairWalks(long, short)[0]?.sharedBp).toBe(700)
  expect(pairWalks(short, long)[0]?.sharedBp).toBe(300)
})

function random(seed: number) {
  let s = seed
  return (n: number) => {
    s = (s * 1103515245 + 12345) % 2 ** 31
    return Math.floor((s / 2 ** 31) * n)
  }
}

test('each step pairs at most once, on one node, the way its chain runs', () => {
  const pick = random(3)
  for (let t = 0; t < 500; t++) {
    const lengths = Array.from({ length: 8 }, () => 1 + pick(50))
    const make = () =>
      walkOf(
        Array.from({ length: 1 + pick(14) }, () => {
          const id = pick(8)
          const strand = ([1, 1, -1, 0] as const)[pick(4)] ?? 0
          return { id, strand, bp: lengths[id] ?? 1 }
        }),
      )
    const [a, b] = [make(), make()]
    for (const cut of ['runs', 'chains'] as const) {
      const chains = pairWalks(a, b, { cut, minSharedBp: 1 })
      const firsts = chains.flatMap(c => [...c.first])
      const seconds = chains.flatMap(c => [...c.second])
      expect(new Set(firsts).size).toBe(firsts.length)
      expect(new Set(seconds).size).toBe(seconds.length)
      const steps = chains.flatMap(({ strand, first, second }) =>
        [...first].map((i, k) => ({
          i,
          j: second[k] ?? -1,
          strand,
          afterI: first[k - 1],
          afterJ: second[k - 1],
        })),
      )
      expect(
        steps.filter(
          ({ i, j, strand, afterI = -1, afterJ = strand === 1 ? -1 : 99 }) =>
            a.ids[i] !== b.ids[j] ||
            (a.strands[i] ?? 0) * (b.strands[j] ?? 0) === -strand ||
            i <= afterI ||
            (j - afterJ) * strand <= 0,
        ),
      ).toEqual([])
      const heaviest = (x: PairedWalk, y: PairedWalk) =>
        pairWalks(x, y, { cut: 'chains', minSharedBp: 1 })[0]?.sharedBp
      expect(heaviest(a, b)).toBe(heaviest(b, a))
    }
  }
})

test('a repeat past the anchor budget still pairs end to end', () => {
  const copies = Math.ceil(Math.sqrt(ANCHOR_BUDGET)) + 100
  const repeat = (n: number) =>
    walkOf([
      { id: 1, strand: 1, bp: 1000 },
      ...Array.from({ length: n }, () => ({
        id: 2,
        strand: 1 as const,
        bp: 100,
      })),
      { id: 3, strand: 1, bp: 1000 },
    ])
  const [chain, ...more] = pairWalks(repeat(copies), repeat(copies - 50), {
    cut: 'chains',
  })
  expect(more).toEqual([])
  expect(chain?.first).toHaveLength(copies - 50 + 2)
})

test('maxChains bounds the work on walks that share no order', () => {
  const nodes = Array.from({ length: 2000 }, (_, id) => ({
    id,
    strand: 1 as const,
    bp: 200,
  }))
  const [a, b] = [walkOf(nodes), walkOf(nodes.toReversed())]
  expect(pairWalks(a, b, { cut: 'chains', maxChains: 20 })).toHaveLength(20)
})
