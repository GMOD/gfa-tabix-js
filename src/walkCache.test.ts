import { SharedBudget } from '@gmod/shared-read-cache'
import { LocalFile } from 'generic-filehandle2'

import { bytesRead, rangesRead, readsOf, unitsRead } from './testing.ts'
import { WalkContainer } from './walkContainer.ts'
import { WalkFile } from './walkFile.ts'

import type { WalkCacheOptions } from './walkContainer.ts'
import type { WalkCutOptions } from './walkFile.ts'

const PATH = new URL('../test_data/ownends.R.walks.gz', import.meta.url)
  .pathname
const REF = 'R#0#c'
const WHOLE = { start: 0, end: 30 }
const NARROW = { start: 24, end: 30 }

// ownends.R, its header and R#0#c's table read, with the units each read of
// its data fetches from then on, each as often as fetched
async function opened(cache: WalkCacheOptions = {}) {
  const data = new LocalFile(PATH)
  const walks = new WalkFile({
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
  const first = await tablesOf(walks, WHOLE, { unabridged: true })
  const cold = fetched()
  expect(cold.filter(unit => unit.startsWith('detail'))).toHaveLength(22)
  expect(new Set(cold).size).toBe(cold.length)
  expect(await tablesOf(walks, WHOLE, { unabridged: true })).toEqual(first)
  expect(fetched()).toEqual(cold)
  walks.clearCache()
  expect(await tablesOf(walks, WHOLE, { unabridged: true })).toEqual(first)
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

test('a cache too small for a cut reads its units again and cuts the same', async () => {
  const roomy = await opened()
  const small = await opened({ maxCacheBytes: 1 })
  const expected = await tablesOf(roomy.walks, WHOLE, { unabridged: true })
  expect(await tablesOf(small.walks, WHOLE, { unabridged: true })).toEqual(
    expected,
  )
  const cold = small.fetched().length
  expect(cold).toBe(roomy.fetched().length)
  expect(await tablesOf(small.walks, WHOLE, { unabridged: true })).toEqual(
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
