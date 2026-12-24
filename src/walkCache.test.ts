import { SharedBudget } from '@gmod/shared-read-cache'
import { LocalFile } from 'generic-filehandle2'

import {
  HollowWalkFile,
  bytesRead,
  rangesRead,
  readsOf,
  unitsRead,
} from './testing.ts'
import { WalkContainer, WalkFormatError } from './walkContainer.ts'

import type { WalkCacheOptions } from './walkContainer.ts'
import type { WalkCutOptions, WalkFile } from './walkFile.ts'

const PATH = new URL('../test_data/ownends.R.walks.gz', import.meta.url)
  .pathname
const REF = 'R#0#c'
const WHOLE = { start: 0, end: 30 }
const NARROW = { start: 24, end: 30 }

// ownends.R, its header and R#0#c's table read, with the units each read of
// its data fetches from then on, each as often as fetched
async function opened(cache: WalkCacheOptions = {}) {
  const data = new LocalFile(PATH)
  const walks = new HollowWalkFile({
    walksFilehandle: data,
    idxFilehandle: new LocalFile(`${PATH}.idx`),
    ...cache,
  })
  const units = await walks.getUnits(REF)
  const reads = readsOf(data)
  return {
    walks,
    data,
    reads,
    fetched: () =>
      unitsRead(units, reads).map(u => `${u.kind} ${u.name} at ${u.offset}`),
  }
}

// A walk file whose every read fails, as one does with the network down
function failing() {
  const fail = () => Promise.reject(new Error('network down'))
  const handle = { read: fail, readFile: fail, stat: fail, source: 'failing' }
  return {
    walks: new HollowWalkFile({
      walksFilehandle: handle,
      idxFilehandle: handle,
    }),
  }
}

const tablesOf = async (
  walks: WalkFile,
  region: { start: number; end: number },
  opts: WalkCutOptions = {},
) =>
  (
    await walks.getCutForRange(REF, region.start, region.end, {
      context: 0,
      ...opts,
    })
  ).tables()

const drained = () =>
  new Promise<void>(resolve => {
    setImmediate(resolve)
  })

// Holds every read of `data` from here on until `release`, and lists each
// with the signal it was given
function held(data: LocalFile) {
  const read = data.read.bind(data)
  const asked: { position: number; length: number; signal?: AbortSignal }[] = []
  let release = () => {}
  const released = new Promise<void>(resolve => {
    release = resolve
  })
  data.read = async (length, position = 0, opts = {}) => {
    asked.push({ position, length, signal: opts.signal })
    await released
    return read(length, position)
  }
  return { asked, release }
}

test('a second cut of a window reads no unit again and cuts the same, until the cache is cleared', async () => {
  const { walks, fetched } = await opened()
  const first = await tablesOf(walks, WHOLE, { unabridged: 'all' })
  const cold = fetched()
  expect(cold.filter(unit => unit.startsWith('detail'))).toHaveLength(22)
  expect(new Set(cold).size).toBe(cold.length)
  expect(await tablesOf(walks, WHOLE, { unabridged: 'all' })).toEqual(first)
  expect(fetched()).toEqual(cold)
  walks.clearCache()
  expect(await tablesOf(walks, WHOLE, { unabridged: 'all' })).toEqual(first)
  expect(fetched().sort()).toEqual([...cold, ...cold].sort())
})

test('a cut reads the units an overlapping cut before it did not, and no other', async () => {
  const { walks, fetched } = await opened()
  await tablesOf(walks, NARROW)
  const narrow = fetched()
  const wide = await tablesOf(walks, WHOLE)
  const cold = await opened()
  expect(wide).toEqual(await tablesOf(cold.walks, WHOLE))
  expect(narrow.length).toBeGreaterThan(0)
  expect(fetched().length).toBeGreaterThan(narrow.length)
  expect(fetched().sort()).toEqual(cold.fetched().sort())
})

test('unabridged auto that cuts again reads its tile and departure units once', async () => {
  const { walks, fetched } = await opened()
  const nodeLimit = 9
  const tables = await tablesOf(walks, WHOLE, { unabridged: 'auto', nodeLimit })
  const count = (kind: string) =>
    fetched().filter(unit => unit.startsWith(kind)).length
  expect({
    tiles: count('tile'),
    departures: count('departures'),
    blocks: count('blocks'),
    details: count('detail'),
  }).toEqual({ tiles: 3, departures: 3, blocks: 3, details: 22 })
  expect(new Set(fetched()).size).toBe(fetched().length)
  expect(tables).toEqual(
    await tablesOf((await opened()).walks, WHOLE, {
      unabridged: 'auto',
      nodeLimit,
    }),
  )
  expect(tables).not.toEqual(
    await tablesOf((await opened()).walks, WHOLE, { nodeLimit }),
  )
})

test('units not held that touch in the file are fetched by one read, around a unit held', async () => {
  const data = new LocalFile(PATH)
  const container = new WalkContainer(data, new LocalFile(`${PATH}.idx`))
  const [before, kept, after, last] = await container.units(REF)
  const four = [before!, kept!, after!, last!]
  const apart = await new WalkContainer(
    new LocalFile(PATH),
    new LocalFile(`${PATH}.idx`),
  ).read(four)
  const reads = readsOf(data)
  await container.read([kept!])
  expect(reads).toEqual([{ position: kept!.offset, length: kept!.length }])
  reads.length = 0
  expect(await container.read(four)).toEqual(apart)
  expect(reads.sort((a, b) => a.position - b.position)).toEqual([
    { position: before!.offset, length: before!.length },
    { position: after!.offset, length: after!.length + last!.length },
  ])
  reads.length = 0
  expect(await container.read(four)).toEqual(apart)
  expect(reads).toEqual([])
})

test('a cut that aborts rejects alone: a cut reading the same units goes on with the read they share', async () => {
  const { walks, data } = await opened()
  const { asked, release } = held(data)
  const leaving = new AbortController()
  const staying = new AbortController()
  const left = tablesOf(walks, WHOLE, { signal: leaving.signal })
  const stayed = tablesOf(walks, WHOLE, { signal: staying.signal })
  await drained()
  const shared = asked.length
  expect(shared).toBeGreaterThan(0)
  leaving.abort(new Error('panned away'))
  await expect(left).rejects.toThrow('panned away')
  expect(asked.map(read => read.signal?.aborted)).toEqual(
    asked.map(() => false),
  )
  release()
  const cold = await opened()
  expect(await stayed).toEqual(await tablesOf(cold.walks, WHOLE))
  expect(rangesRead(asked)).toEqual(rangesRead(cold.reads))
  expect(bytesRead(asked)).toBe(bytesRead(cold.reads))
})

test('a read every cut waiting on it has left is aborted, and the next cut reads again', async () => {
  const { walks, data } = await opened()
  const { asked, release } = held(data)
  const cuts = [new AbortController(), new AbortController()].map(leaving => ({
    leaving,
    cut: tablesOf(walks, WHOLE, { signal: leaving.signal }),
  }))
  await drained()
  const [first, second] = cuts
  first!.leaving.abort(new Error('first left'))
  await expect(first!.cut).rejects.toThrow('first left')
  expect(asked.some(read => read.signal?.aborted === true)).toBe(false)
  second!.leaving.abort(new Error('second left'))
  await expect(second!.cut).rejects.toThrow('second left')
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.map(read => read.signal?.aborted)).toEqual(asked.map(() => true))
  release()
  expect(await tablesOf(walks, WHOLE)).toEqual(
    await tablesOf((await opened()).walks, WHOLE),
  )
})

test('a call on a signal already aborted leaves no rejection unhandled where its read fails', async () => {
  const unhandled: unknown[] = []
  const listen = (error: unknown) => {
    unhandled.push(error)
  }
  process.on('unhandledRejection', listen)
  try {
    const { walks } = failing()
    const signal = AbortSignal.abort(new Error('panned away'))
    await expect(walks.getReferenceSequences({ signal })).rejects.toThrow(
      'panned away',
    )
    await expect(walks.getUnits(REF, { signal })).rejects.toThrow('panned away')
    await drained()
    await drained()
  } finally {
    process.off('unhandledRejection', listen)
  }
  expect(unhandled).toEqual([])
})

test('a cache too small for a cut reads its units again and cuts the same', async () => {
  const roomy = await opened()
  const small = await opened({ maxCacheBytes: 1 })
  const expected = await tablesOf(roomy.walks, WHOLE, { unabridged: 'all' })
  expect(await tablesOf(small.walks, WHOLE, { unabridged: 'all' })).toEqual(
    expected,
  )
  const cold = small.fetched().length
  expect(cold).toBe(roomy.fetched().length)
  expect(await tablesOf(small.walks, WHOLE, { unabridged: 'all' })).toEqual(
    expected,
  )
  expect(small.fetched().length).toBeGreaterThan(cold)
  expect(await tablesOf(small.walks, NARROW)).toEqual(
    await tablesOf(roomy.walks, NARROW),
  )
})

test('two files on one cacheBudget weigh their units’ compressed bytes together, and one file’s reads evict the other’s', async () => {
  const cacheBudget = new SharedBudget(2 ** 20)
  const one = await opened({ cacheBudget })
  const other = await opened({ cacheBudget })
  await tablesOf(one.walks, WHOLE)
  const cold = one.fetched().length
  expect(cacheBudget.total).toBe(bytesRead(one.reads))
  await tablesOf(other.walks, WHOLE)
  expect(cacheBudget.total).toBe(2 * bytesRead(one.reads))
  await tablesOf(one.walks, WHOLE)
  expect(one.fetched()).toHaveLength(cold)

  const tight = new SharedBudget(1)
  const first = await opened({ cacheBudget: tight })
  const second = await opened({ cacheBudget: tight })
  const expected = await tablesOf(first.walks, WHOLE)
  await tablesOf(second.walks, WHOLE)
  expect(await tablesOf(first.walks, WHOLE)).toEqual(expected)
  expect(first.fetched()).toHaveLength(2 * cold)
})

test('a unit no cut reads for cacheIdleTimeoutMs is read again', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  try {
    const { walks, fetched } = await opened({ cacheIdleTimeoutMs: 10_000 })
    const first = await tablesOf(walks, WHOLE)
    const cold = fetched().length
    vi.advanceTimersByTime(5000)
    await tablesOf(walks, WHOLE)
    expect(fetched()).toHaveLength(cold)
    vi.advanceTimersByTime(60_000)
    expect(await tablesOf(walks, WHOLE)).toEqual(first)
    expect(fetched()).toHaveLength(2 * cold)
  } finally {
    vi.useRealTimers()
  }
})

const container = (cache: WalkCacheOptions = {}) => {
  const data = new LocalFile(PATH)
  return {
    data,
    units: new WalkContainer(data, new LocalFile(`${PATH}.idx`), cache),
  }
}

test('cuts running at once whose units overlap fetch each unit once', async () => {
  const { data, units } = container()
  const five = (await units.units(REF)).slice(0, 5)
  const [a, b, c, d, e] = five
  const reads = readsOf(data)
  const [low, middle, all] = await Promise.all([
    units.read([a!, b!, c!]),
    units.read([b!, c!, d!]),
    units.read([e!, d!, c!, b!, a!]),
  ])
  expect(
    unitsRead(five, reads)
      .map(unit => unit.offset)
      .sort((x, y) => x - y),
  ).toEqual(five.map(unit => unit.offset))
  const apart = await container().units.read(five)
  expect(low).toEqual(apart.slice(0, 3))
  expect(middle).toEqual(apart.slice(1, 4))
  expect(all).toEqual(apart.toReversed())
})

test('a read that fails is not kept: the next read of its unit requests it again', async () => {
  const { data, units } = container()
  const [unit] = await units.units(REF)
  const read = data.read.bind(data)
  let requests = 0
  data.read = (length, position, opts) =>
    requests++ === 0
      ? Promise.reject(new Error('network down'))
      : read(length, position, opts)
  await expect(units.read([unit!])).rejects.toThrow('network down')
  expect(await units.read([unit!])).toEqual(
    await container().units.read([unit!]),
  )
  expect(requests).toBe(2)
})

test('a unit whose bytes fail its checks is not kept: the next read of it requests it again', async () => {
  const { data, units } = container()
  const [unit, other] = await units.units(REF)
  const read = data.read.bind(data)
  const expected = await container().units.read([unit!])
  const corrupt = [
    async () => (await read(unit!.length, unit!.offset)).subarray(0, -5),
    () => read(other!.length, other!.offset),
  ]
  let requests = 0
  data.read = (length, position, opts) => {
    const bad = corrupt[requests++]
    return bad ? bad() : read(length, position, opts)
  }
  await expect(units.read([unit!])).rejects.toBeInstanceOf(WalkFormatError)
  await expect(units.read([unit!])).rejects.toBeInstanceOf(WalkFormatError)
  expect(await units.read([unit!])).toEqual(expected)
  expect(requests).toBe(3)
  expect(await units.read([unit!])).toEqual(expected)
  expect(requests).toBe(3)
})

test('where the runtime has no setInterval, as R’s V8 has none, the cache keeps to maxCacheBytes', async () => {
  vi.stubGlobal('setInterval', undefined)
  try {
    const { data, units } = container({ maxCacheBytes: 1 })
    const six = (await units.units(REF)).slice(0, 6)
    const expected = await units.read(six)
    await drained()
    const reads = readsOf(data)
    const again: string[][][] = []
    for (const unit of six) {
      again.push(await units.read([unit]))
      await drained()
    }
    expect(again.flat()).toEqual(expected)
    expect(reads.length).toBeGreaterThanOrEqual(5)
  } finally {
    vi.unstubAllGlobals()
  }
})
