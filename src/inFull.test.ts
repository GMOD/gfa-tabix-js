import { expect, test } from 'vitest'

import { FillTookRoom, InFullChoice, InFullTries, askedOf } from './inFull.ts'

import type { InFullOptions, InFullPiece } from './inFull.ts'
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
) =>
  new InFullChoice({
    asked,
    budgets: { stepBudget, byteBudget: Infinity, readPerKept: 8 },
    fallback: { stepBudget, byteBudget: Infinity },
    drawn: { start: 0, end: 100 },
    baseOf: () => ({ tiles: [], read: 0 }),
    tries,
  })

const window = { start: 0, end: 100 }

test('null, undefined and an empty list are auto', () => {
  expect(askedOf(null)).toBe('auto')
  expect(askedOf(undefined)).toBe('auto')
  expect(askedOf([])).toBe('auto')
  expect(askedOf(['A'])).toEqual(['A'])
  expect(askedOf(false)).toBe(false)
})

test('loadable tests a hollow walk with the walks already named, not alone', () => {
  const pieces = [piece('A#1#c', 6), piece('B#1#c', 6)]
  const hollow = [{ name: 'B#1#c', bp: 10 }]
  const names = ['A#1#c', 'B#1#c']
  const named = choiceOf(['A'], 10)
  expect([...named.choose(pieces)]).toEqual(['A#1#c'])
  expect(named.result(hollow, names, window, 0).hollow[0]?.loadable).toBe(false)
  const auto = choiceOf('auto', 10)
  expect([...auto.choose(pieces)]).toEqual(['A#1#c'])
  expect(auto.result(hollow, names, window, 0).hollow[0]?.loadable).toBe(true)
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
  const { missed } = choice.result(
    [{ name: 'A#1#c', bp: 5 }],
    ['A#1#c'],
    window,
    0,
  )
  expect(missed?.names).toEqual([
    { name: 'A', haplotypes: ['A#1'], reason: 'size' },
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

test('a lone walk of the fill beside named walks that fit is too large, and the fill keeps its cap', () => {
  const tries = new InFullTries()
  tries.fill = 5
  const choice = choiceOf('auto', 100, tries)
  expect([...choice.choose([piece('X#1#c', 4), piece('S#1#c', 4)])]).toEqual([
    'X#1#c',
  ])
  choice.overflowed({ over: 1.1 })
  expect([...tries.crowded]).toEqual(['X#1#c'])
  expect(tries.fill).toBe(5)
  const next = choiceOf('auto', 100, tries)
  expect([...next.choose([piece('X#1#c', 4), piece('S#1#c', 4)])]).toEqual([
    'S#1#c',
  ])
})

test('the last try reads no walk in full', () => {
  const tries = new InFullTries()
  tries.count = 12
  expect([...choiceOf(true, 100, tries).choose([piece('A#1#c', 1)])]).toEqual(
    [],
  )
})

test('a replay reads exactly the walks it names, whatever the budgets, and misses none', () => {
  const choice = new InFullChoice({
    asked: 'auto',
    exactly: ['B#1#c'],
    budgets: { stepBudget: 1, byteBudget: 1, readPerKept: 8 },
    fallback: { stepBudget: 1, byteBudget: 1 },
    drawn: window,
    baseOf: () => ({ tiles: [], read: 0 }),
  })
  expect([...choice.choose([piece('A#1#c', 1), piece('B#1#c', 50)])]).toEqual([
    'B#1#c',
  ])
  expect(
    choice.result([{ name: 'A#1#c', bp: 3 }], ['A#1#c', 'B#1#c'], window, 0)
      .missed,
  ).toBeUndefined()
})
