import { expect, test } from 'vitest'

import { hollowWalks, missedWalks } from './abridgedWalks.ts'
import {
  FillTookRoom,
  InFullChoice,
  InFullTries,
  askedOf,
  placedSteps,
} from './inFull.ts'

import type { InFullOptions, InFullPiece, Overflow } from './inFull.ts'
import type { WalkUnit } from './walkContainer.ts'

const tile: WalkUnit = {
  refName: 'R#0#c',
  start: 0,
  end: 100,
  kind: 'tile',
  name: '0',
  offset: 0,
  length: 10,
}

const detail = (name: string): WalkUnit => ({
  ...tile,
  kind: 'detail',
  name,
  offset: 100,
})

// a piece of `name` in the window's one tile, drawn whole, stating `steps`
const piece = (name: string, steps: number): InFullPiece => ({
  name,
  steps,
  detail: detail(name),
  tile,
})

const choiceOf = (
  asked: InFullOptions['asked'],
  stepBudget: number,
  tries = new InFullTries(),
  inFullSteps?: number,
) =>
  new InFullChoice({
    asked,
    budgets: {
      stepBudget,
      byteBudget: Infinity,
      readPerKept: 8,
      inFullSteps,
    },
    fallback: { stepBudget, byteBudget: Infinity },
    drawn: { start: 0, end: 100 },
    baseOf: () => ({ tiles: [], read: 0 }),
    tries,
  })

const window = { start: 0, end: 100 }

const region = {
  refName: 'R#0#c',
  ...window,
  context: 0,
  contained: false,
  attachBp: 65_536,
}

const sameAs = (read: string[], windowOnly: string[] = []) => ({
  sameAs: { replay: { read, windowOnly }, region },
})

test('undefined, null and an empty list are auto', () => {
  expect(askedOf(undefined)).toBe('auto')
  expect(askedOf(null)).toBe('auto')
  expect(askedOf([])).toBe('auto')
  expect(askedOf(['A'])).toEqual(['A'])
  expect(askedOf('none')).toBe('none')
  expect(askedOf('all')).toBe('all')
})

test('a boolean is all or none, and an unknown string is refused', () => {
  expect(askedOf(true)).toBe('all')
  expect(askedOf(false)).toBe('none')
  expect(() => askedOf('yes')).toThrow(TypeError)
  expect(() => askedOf('yes')).toThrow(/unabridged is "auto", "all", "none"/)
})

test('sameAs reads its walks alone, and none where it lists none', () => {
  const pieces = [piece('A#1#c', 6), piece('B#1#c', 6)]
  expect([...choiceOf(sameAs([]), 100).choose(pieces)]).toEqual([])
  expect([...choiceOf(sameAs(['B#1#c']), 100).choose(pieces)]).toEqual([
    'B#1#c',
  ])
})

test('sameAs reads a walk at every stage, and a walk the read left past its window at the first stage alone', () => {
  const pieces = [piece('A#1#c', 6), piece('B#1#c', 6)]
  const whole = choiceOf(sameAs(['B#1#c']), 100)
  expect([...whole.choose(pieces)]).toEqual(['B#1#c'])
  expect([...whole.choose([piece('B#1#c', 6)])]).toEqual(['B#1#c'])
  const partly = choiceOf(sameAs(['B#1#c'], ['B#1#c']), 100)
  expect([...partly.choose(pieces)]).toEqual(['B#1#c'])
  expect([...partly.choose([piece('B#1#c', 6)])]).toEqual([])
  expect(partly.result([], ['A#1#c', 'B#1#c'], region).replay).toEqual({
    read: ['B#1#c'],
    windowOnly: ['B#1#c'],
  })
})

test('a value that is no unabridged is refused: only with no list, an object with neither key, and a sameAs that is no abridged', () => {
  const given: unknown[] = [
    { only: 'HG002' },
    { names: ['HG002'] },
    { sameAs: { abridged: {} } },
    7,
  ]
  for (const value of given) {
    expect(() => askedOf(value)).toThrow(TypeError)
  }
})

test('a walk is crowded only where another was read in full beside it', () => {
  const pieces = [piece('X#1#c', 4), piece('S#1#c', 4)]
  const hollow = [{ name: 'X#1#c', bp: 5, fragmentBp: 5 }]
  const names = ['X#1#c', 'S#1#c']
  const statusAfter = (asked: InFullOptions['asked']) => {
    const tries = new InFullTries()
    tries.fill = 5
    const first = choiceOf(asked, 100, tries)
    first.choose(pieces)
    first.overflowed({ over: 1.1 })
    const next = choiceOf(asked, 100, tries)
    next.choose(pieces)
    return hollowWalks(next.result(hollow, names, region))[0]?.status
  }
  expect(statusAfter('auto')).toBe('tooLarge')
  expect(statusAfter(['S'])).toBe('crowded')
  const spent = new InFullTries()
  spent.count = 12
  const none = choiceOf('all', 100, spent)
  expect([...none.choose(pieces)]).toEqual([])
  expect(
    hollowWalks(
      none.result(
        [...hollow, { name: 'S#1#c', bp: 5, fragmentBp: 5 }],
        names,
        region,
      ),
    ).map(walk => walk.status),
  ).toEqual(['tooLarge', 'tooLarge'])
})

test('loadable tests a hollow walk with the walks already named, and crowded with none', () => {
  const pieces = [piece('A#1#c', 6), piece('B#1#c', 6)]
  const hollow = [{ name: 'B#1#c', bp: 10, fragmentBp: 10 }]
  const names = ['A#1#c', 'B#1#c']
  const named = choiceOf(['A'], 10)
  expect([...named.choose(pieces)]).toEqual(['A#1#c'])
  expect(hollowWalks(named.result(hollow, names, region))[0]?.status).toBe(
    'crowded',
  )
  const auto = choiceOf('auto', 10)
  expect([...auto.choose(pieces)]).toEqual(['A#1#c'])
  expect(hollowWalks(auto.result(hollow, names, region))[0]?.status).toBe(
    'loadable',
  )
})

test('a named walk refused at a later stage for room the fill took earlier has the cut try again with less fill', () => {
  const tries = new InFullTries()
  const choice = choiceOf(['A'], 10, tries)
  expect([...choice.choose([piece('A#1#c', 2), piece('B#1#c', 6)])]).toEqual([
    'A#1#c',
    'B#1#c',
  ])
  expect(() =>
    choice.choose([{ name: 'A#1#c', steps: 4, detail: detail('A#1#c') }]),
  ).toThrow(FillTookRoom)
  expect(tries.fill).toBeLessThan(6)
  const again = choiceOf(['A'], 10, tries)
  expect([...again.choose([piece('A#1#c', 2), piece('B#1#c', 6)])]).toEqual([
    'A#1#c',
  ])
  expect([
    ...again.choose([{ name: 'A#1#c', steps: 4, detail: detail('A#1#c') }]),
  ]).toEqual(['A#1#c'])
})

test('a named walk refused at a later stage with no fill to give way is missed', () => {
  const choice = choiceOf(['A'], 10)
  choice.choose([piece('A#1#c', 4)])
  expect([...choice.choose([{ name: 'A#1#c', steps: 8 }])]).toEqual([])
  const abridged = choice.result(
    [{ name: 'A#1#c', bp: 5, fragmentBp: 5 }],
    ['A#1#c'],
    region,
  )
  expect(missedWalks(abridged)).toMatchObject([
    {
      name: 'A#1#c',
      haplotype: 'A#1',
      bp: 5,
      status: 'tooLarge',
      requestedAs: 'A',
    },
  ])
})

test('a try too large gives way first with the fill, a lone walk of it at a time, then with the named walks after the first, then with the first read alone, and the fill comes back after a named walk gives way', () => {
  const tries = new InFullTries()
  const pieces = [
    piece('A#1#c', 4),
    piece('B#1#c', 4),
    piece('C#1#c', 2),
    piece('D#1#c', 3),
  ]
  const tryOnce = (over: number) => {
    const choice = choiceOf(['A', 'B'], 100, tries)
    const read = [...choice.choose(pieces)]
    choice.overflowed({ over })
    return read
  }
  expect(tryOnce(2)).toEqual(['A#1#c', 'B#1#c', 'C#1#c', 'D#1#c'])
  expect(tries.fill).toBe(-1)
  expect(tries.named).toBe(Infinity)
  expect(tryOnce(1.5)).toEqual(['A#1#c', 'B#1#c'])
  expect(tries.named).toBeLessThan(8)
  expect(tries.fill).toBe(Infinity)
  expect(tryOnce(1.2)).toEqual(['A#1#c', 'C#1#c', 'D#1#c'])
  expect(tryOnce(1.2)).toEqual(['A#1#c', 'C#1#c'])
  expect([...tries.crowded]).toEqual(['C#1#c'])
  expect(tryOnce(1.2)).toEqual(['A#1#c', 'D#1#c'])
  expect([...tries.crowded]).toEqual(['C#1#c', 'D#1#c'])
  expect(tryOnce(1.2)).toEqual(['A#1#c'])
  expect([...tries.tooLarge]).toEqual(['A#1#c'])
  expect(tries.crowded.size).toBe(0)
  expect(tries.fill).toBe(Infinity)
  expect(tryOnce(1.2)).toEqual(['B#1#c', 'C#1#c', 'D#1#c'])
})

test('a lone walk of the fill with no walk asked for beside it is too large, and the fill keeps its cap', () => {
  const tries = new InFullTries()
  tries.fill = 5
  const choice = choiceOf('auto', 100, tries)
  expect([...choice.choose([piece('X#1#c', 4), piece('S#1#c', 4)])]).toEqual([
    'X#1#c',
  ])
  choice.overflowed({ over: 1.1 })
  expect([...tries.tooLarge]).toEqual(['X#1#c'])
  expect(tries.fill).toBe(5)
  const next = choiceOf('auto', 100, tries)
  expect([...next.choose([piece('X#1#c', 4), piece('S#1#c', 4)])]).toEqual([
    'S#1#c',
  ])
})

test('the last try reads no walk in full', () => {
  const tries = new InFullTries()
  tries.count = 12
  expect([...choiceOf('all', 100, tries).choose([piece('A#1#c', 1)])]).toEqual(
    [],
  )
})

test('a replay reads exactly the walks it names, whatever the budgets, and misses none', () => {
  const choice = new InFullChoice({
    asked: sameAs(['B#1#c']),
    budgets: { stepBudget: 1, byteBudget: 1, readPerKept: 8 },
    fallback: { stepBudget: 1, byteBudget: 1 },
    drawn: window,
    baseOf: () => ({ tiles: [], read: 0 }),
  })
  expect([...choice.choose([piece('A#1#c', 1), piece('B#1#c', 50)])]).toEqual([
    'B#1#c',
  ])
  expect(
    missedWalks(
      choice.result(
        [{ name: 'A#1#c', bp: 3, fragmentBp: 3 }],
        ['A#1#c', 'B#1#c'],
        region,
      ),
    ),
  ).toEqual([])
})

test('requested is all under all, the names under a list or only, and none under auto, none and a replay', () => {
  const requestedOf = (asked: InFullOptions['asked']) =>
    choiceOf(asked, 100).result([], ['A#1#c', 'B#1#c'], region).requested
  expect(requestedOf('all')).toBe('all')
  expect(requestedOf(['B', 'A#1'])).toEqual(['B', 'A#1'])
  expect(requestedOf({ only: ['B', 'A#1'] })).toEqual(['B', 'A#1'])
  expect(requestedOf('auto')).toEqual([])
  expect(requestedOf('none')).toEqual([])
  expect(requestedOf(sameAs(['A#1#c']))).toEqual([])
})

test('unmatched lists the names that match no walk of the read, not one that matches a walk not abridged or read', () => {
  const names = ['A#1#c', 'B#1#c', 'C#1#c']
  const unmatchedOf = (asked: InFullOptions['asked']) => {
    const choice = choiceOf(asked, 100)
    choice.choose([piece('A#1#c', 2)])
    return choice.result(
      [{ name: 'B#1#c', bp: 5, fragmentBp: 5 }],
      names,
      region,
    ).unmatched
  }
  expect(unmatchedOf(['A', 'Z', 'B#1', 'C', 'Z', 'A#2'])).toEqual(['Z', 'A#2'])
  expect(unmatchedOf({ only: ['Z', 'A'] })).toEqual(['Z'])
  expect(unmatchedOf(['A', 'B', 'C'])).toEqual([])
  expect(unmatchedOf('auto')).toEqual([])
  expect(unmatchedOf('all')).toEqual([])
  expect(unmatchedOf('none')).toEqual([])
  expect(unmatchedOf(sameAs(['A#1#c']))).toEqual([])
})

test('a cap on the steps read in full leaves the fill the walk that does not fit, and crowds out a named walk where the list names it', () => {
  const pieces = [piece('A#1#c', 6), piece('B#1#c', 6)]
  expect([...choiceOf('auto', 1000, undefined, 10).choose(pieces)]).toEqual([
    'A#1#c',
  ])
  const named = choiceOf(['A', 'B'], 1000, undefined, 10)
  expect([...named.choose(pieces)]).toEqual(['A#1#c'])
  expect(
    missedWalks(
      named.result(
        [{ name: 'B#1#c', bp: 5, fragmentBp: 5 }],
        ['A#1#c', 'B#1#c'],
        region,
      ),
    ),
  ).toMatchObject([
    {
      name: 'B#1#c',
      haplotype: 'B#1',
      bp: 5,
      status: 'crowded',
      requestedAs: 'B',
    },
  ])
})

test('the steps a cut kept are placed once, however many walks it left hollow', () => {
  const names = ['A#1#c', 'B#1#c', 'C#1#c']
  const tries = new InFullTries()
  const first = choiceOf('auto', 100, tries)
  first.choose(names.map(name => piece(name, 4)))
  const tried = placedSteps(
    names.map(name => ({ name, refStarts: new Float64Array([10, 20]) })),
    [],
    window,
  )
  first.overflowed({ over: 1.1, placed: tried })
  const next = choiceOf('none', 100, tries)
  next.choose(names.map(name => piece(name, 4)))
  let times = 0
  next.result(
    names.map(name => ({ name, bp: 5, fragmentBp: 5 })),
    names,
    region,
    () => {
      times++
      return tried
    },
  )
  expect(times).toBe(1)
})

test('a cap on the steps read in full is not applied to a replay', () => {
  const pieces = [piece('A#1#c', 6), piece('B#1#c', 6)]
  const replay = sameAs(['A#1#c', 'B#1#c'])
  expect([...choiceOf(replay, 1000, undefined, 10).choose(pieces)]).toEqual([
    'A#1#c',
    'B#1#c',
  ])
})

test('a hollow walk that alone is over the cap on the steps read in full is not loadable', () => {
  const pieces = [piece('A#1#c', 6), piece('B#1#c', 6)]
  const hollow = [{ name: 'B#1#c', bp: 5, fragmentBp: 5 }]
  const statusesOf = (inFullSteps: number) => {
    const choice = choiceOf('auto', 1000, undefined, inFullSteps)
    choice.choose(pieces)
    return hollowWalks(choice.result(hollow, ['A#1#c', 'B#1#c'], region)).map(
      walk => walk.status,
    )
  }
  expect(statusesOf(5)).toEqual(['tooLarge'])
  expect(statusesOf(6)).toEqual(['loadable'])
})

// a named walk of 12 steps, tried once with 12 nodes against a limit of 6,
// then missed on the next try: the region that reads it is the share of the
// window that keeps to 6 nodes, at one node per likely step
const adviceAfter = (overflow: Overflow, inFullSteps?: number) => {
  const tries = new InFullTries()
  const first = choiceOf(['A'], 1000, tries)
  first.choose([piece('A#1#c', 12)])
  first.overflowed(overflow)
  const next = choiceOf(['A'], 1000, tries, inFullSteps)
  next.choose([piece('A#1#c', 12)])
  return next.result(
    [{ name: 'A#1#c', bp: 5, fragmentBp: 5 }],
    ['A#1#c'],
    region,
  ).advice
}

test('a walk a try read beside the walks the read took is too large where that try counted enough more nodes than the read, and is not where it counted fewer', () => {
  const statusCounted = (held: number) => {
    const tries = new InFullTries()
    tries.hollowCounted = { nodes: 8, held: 8 }
    const pieces = [piece('A#1#c', 4), piece('B#1#c', 6)]
    const first = choiceOf('auto', 100, tries)
    expect([...first.choose(pieces)]).toEqual(['A#1#c', 'B#1#c'])
    first.overflowed({
      over: 1.5,
      nodes: held,
      nodeLimit: 20,
      counted: { nodes: held, held },
    })
    tries.fill = 5
    const next = choiceOf('auto', 100, tries)
    expect([...next.choose(pieces)]).toEqual(['A#1#c'])
    next.kept({ nodes: 12, held: 12 }, { nodes: Infinity, held: 20 })
    return hollowWalks(
      next.result(
        [{ name: 'B#1#c', bp: 5, fragmentBp: 5 }],
        ['A#1#c', 'B#1#c'],
        region,
      ),
    )[0]?.status
  }
  expect(statusCounted(30)).toBe('tooLarge')
  expect(statusCounted(24)).toBe('loadable')
})

test('a walk a try read in full and the read then left beside a walk asked for is crowded, and loadable where none was asked for', () => {
  const statusAfter = (asked: InFullOptions['asked']) => {
    const tries = new InFullTries()
    const pieces = [piece('A#1#c', 4), piece('B#1#c', 4), piece('C#1#c', 4)]
    const first = choiceOf(asked, 100, tries)
    expect([...first.choose(pieces)]).toHaveLength(3)
    first.overflowed({ over: 1.1 })
    tries.fill = asked === 'auto' ? 8 : 4
    const next = choiceOf(asked, 100, tries)
    expect([...next.choose(pieces)]).toEqual(['A#1#c', 'B#1#c'])
    return hollowWalks(
      next.result(
        [{ name: 'C#1#c', bp: 5, fragmentBp: 5 }],
        ['A#1#c', 'B#1#c', 'C#1#c'],
        region,
      ),
    )[0]?.status
  }
  expect(statusAfter(['A'])).toBe('crowded')
  expect(statusAfter('auto')).toBe('loadable')
})

test('a walk a try placed in full is crowded only where those placed steps fit the window alone', () => {
  const statusPlaced = (stepsPerBin: number) => {
    const tries = new InFullTries()
    const pieces = [piece('A#1#c', 6), piece('B#1#c', 6)]
    const first = choiceOf(['A', 'B'], 12, tries)
    expect([...first.choose(pieces)]).toEqual(['A#1#c', 'B#1#c'])
    first.overflowed({
      over: 2,
      kept: 24,
      placed: new Map([
        ['A#1#c', { outside: 0, bins: new Uint32Array(512) }],
        ['B#1#c', { outside: 0, bins: new Uint32Array(512).fill(stepsPerBin) }],
      ]),
    })
    const next = choiceOf(['A', 'B'], 12, tries)
    expect([...next.choose(pieces)]).toEqual(['A#1#c'])
    return hollowWalks(
      next.result(
        [{ name: 'B#1#c', bp: 5, fragmentBp: 5 }],
        ['A#1#c', 'B#1#c'],
        region,
      ),
    )[0]?.status
  }
  expect(statusPlaced(0)).toBe('crowded')
  expect(statusPlaced(1)).toBe('tooLarge')
})

test('the nodes and node limit of a try over its node limit narrow the advice for a walk it then misses', () => {
  const without = adviceAfter({ over: 2, kept: 12 })
  const limited = adviceAfter({ over: 2, kept: 12, nodes: 12, nodeLimit: 6 })
  expect(without?.fitsBp).toBe(100)
  expect(limited?.fitsBp).toBeLessThan(100)
  expect(limited?.fitsBp).toBeGreaterThan(0)
})

test('the advice for a missed walk keeps to the cap on the steps read in full', () => {
  const uncapped = adviceAfter({ over: 2, kept: 12 })
  const capped = adviceAfter({ over: 2, kept: 12 }, 5)
  expect(uncapped?.fitsBp).toBe(100)
  expect(capped?.fitsBp).toBeLessThan(100)
})

test("placedSteps bins each kept step by where it lies on the drawn stretch, a step off the reference where the one before it lies, a departure's at its end nearer the middle, and past the stretch as outside", () => {
  const placed = placedSteps(
    [
      { name: 'A', refStarts: Float64Array.of(Number.NaN, 0, Number.NaN, 600) },
      { name: 'B', refStarts: Float64Array.of(Number.NaN, Number.NaN) },
    ],
    [
      {
        name: 'A',
        leavePos: 512,
        rejoinPos: 256,
        steps: { ids: Int32Array.of(1, 2), rev: Uint8Array.of(0, 0) },
      },
    ],
    { start: 0, end: 512 },
  )
  const a = placed.get('A')
  expect(a?.outside).toBe(1)
  expect(
    [...(a?.bins ?? [])].flatMap((n, bin) => (n > 0 ? [[bin, n]] : [])),
  ).toEqual([
    [0, 3],
    [256, 2],
  ])
  expect(placed.get('B')?.outside).toBe(2)
})
