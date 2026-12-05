import { readFileSync } from 'node:fs'

import { LocalFile } from 'generic-filehandle2'
import { expect, test } from 'vitest'

import { abridgedText, abridgedWalks, loadInFullText } from './abridgedWalks.ts'
import { readsOf, unitsRead } from './testing.ts'
import { RegionTooLargeError } from './util.ts'
import { WalkFormatError } from './walkContainer.ts'
import { WALK_BUDGETS, WalkFile } from './walkFile.ts'

import type { CutForRange, WalkCutOptions } from './walkFile.ts'

const DATA = new URL('../test_data/', import.meta.url).pathname
const READS_DOC = new URL('../docs/reads.md', import.meta.url).pathname

function open(fixture: string) {
  const path = `${DATA}${fixture}.walks.gz`
  return new WalkFile({
    walksFilehandle: new LocalFile(path),
    idxFilehandle: new LocalFile(`${path}.idx`),
  })
}

async function cutOf(
  fixture: string,
  refName: string,
  region: { start: number; end: number },
  opts: WalkCutOptions = {},
) {
  const cut = await open(fixture).getCutForRange(
    refName,
    region.start,
    region.end,
    opts,
  )
  const { graph, kept, fragments, departures } = cut
  return { cut, tables: graph.tables(kept, fragments, departures) }
}

// The bp of each walk's placeholders the cut keeps, by the walk each lies on
function placeholderBp(cut: CutForRange) {
  const bp = new Map<string, number>()
  for (const id of cut.kept) {
    const node = cut.graph.nodes.get(id)
    if (node?.placeholder) {
      bp.set(node.refName, (bp.get(node.refName) ?? 0) + node.end - node.start)
    }
  }
  return Array.from(bp, ([name, total]) => ({ name, bp: total })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
}

test('each walk of abridged.R with a stretch off the reference the cut did not load, by its bp, and none it draws exactly', async () => {
  const { tables } = await cutOf('abridged.R', 'R#0#chr', {
    start: 0,
    end: 100,
  })
  expect(abridgedWalks(tables)).toEqual([
    { name: 'H#1#h', bp: 3 },
    { name: 'Q#0#chr', bp: 6 },
  ])
})

test('a walk counts the placeholders only its departure steps on', async () => {
  const { tables } = await cutOf(
    'ownends.R',
    'R#0#c',
    { start: 0, end: 30 },
    { context: 0 },
  )
  const v = abridgedWalks(tables).find(w => w.name === 'V#1#c')
  const onWalks = new Set<number>()
  tables.walks.names.forEach((name, p) => {
    if (name === 'V#1#c') {
      for (const i of tables.walks.steps.subarray(
        tables.walks.offsets[p],
        tables.walks.offsets[p + 1],
      )) {
        if (tables.nodes.placeholders?.[i] === 1) {
          onWalks.add(i)
        }
      }
    }
  })
  expect(onWalks.size).toBe(0)
  expect(v).toEqual({ name: 'V#1#c', bp: 20 })
})

const SWEPT = [
  { fixture: 'blocks.R', refName: 'R#0#c', lists: true },
  { fixture: 'between.R', refName: 'R#0#c', lists: true },
  { fixture: 'unbuilt.R', refName: 'R#0#c', lists: false },
  { fixture: 'ownends.R', refName: 'R#0#c', lists: true },
  { fixture: 'hairpin.R', refName: 'R#0#c', lists: true },
  { fixture: 'adv.R', refName: 'R#0#c1', lists: true },
  { fixture: 'abridged.R', refName: 'R#0#chr', lists: true },
]

const OPTIONS: WalkCutOptions[] = [
  { context: 0 },
  { context: 10 },
  { context: 0, contained: true },
  { context: 10, contained: true },
  { context: 10, expand: name => name < 'N' },
]

test.each(SWEPT)(
  'over windows of $fixture, a walk counts the bp of each placeholder the cut keeps on its contig once',
  async ({ fixture, refName, lists }) => {
    const reader = open(fixture)
    const length = await reader.getSequenceLength(refName)
    let listed = 0
    for (let start = 0; start < length; start += 5) {
      for (const opts of OPTIONS) {
        const cut = await reader.getCutForRange(
          refName,
          start,
          start + 20,
          opts,
        )
        const tables = cut.graph.tables(cut.kept, cut.fragments, cut.departures)
        const found = abridgedWalks(tables)
        listed += found.length
        expect(found.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual(
          placeholderBp(cut),
        )
      }
    }
    expect(listed > 0).toBe(lists)
  },
)

test('a cut of the unabridged twin, or one that expands every walk, lists none', async () => {
  const region = { start: 0, end: 100 }
  const twin = await cutOf('unabridged.R', 'R#0#chr', region)
  const expanded = await cutOf('abridged.R', 'R#0#chr', region, {
    expand: () => true,
  })
  expect(abridgedWalks(twin.tables)).toEqual([])
  expect(abridgedWalks(expanded.tables)).toEqual([])
})

test('ownends.R lists the walks with a stretch off the reference not loaded on the window, and not those it draws exactly or whose run off it lies past the window, as its twin draws none of them', async () => {
  const window = { start: 0, end: 30 }
  const { tables } = await cutOf('ownends.R', 'R#0#c', window, { context: 0 })
  const twin = await cutOf('ownendswhole.R', 'R#0#c', window, { context: 0 })
  expect(abridgedWalks(tables)).toEqual([
    { name: 'S#1#c', bp: 70_010 },
    { name: 'V#1#c', bp: 20 },
    { name: 'X#1#c', bp: 30 },
    { name: 'Y#1#c', bp: 40 },
    { name: 'Z#1#c', bp: 10 },
  ])
  expect(abridgedWalks(twin.tables)).toEqual([])
})

test('abridgedText says the bp a walk has not read yet in plain words', () => {
  expect(abridgedText({ name: 'HG00097#1#chr6', bp: 1 })).toBe(
    'HG00097#1#chr6: 1 bp not read yet',
  )
  expect(abridgedText({ name: 'HG00097#1#chr6', bp: 999 }, 'HG00097#1')).toBe(
    'HG00097#1: 999 bp not read yet',
  )
  expect(abridgedText({ name: 'a', bp: 1000 })).toBe('a: 1.0 kb not read yet')
  expect(abridgedText({ name: 'a', bp: 9_949 })).toBe('a: 9.9 kb not read yet')
  expect(abridgedText({ name: 'a', bp: 2_100_000 })).toBe(
    'a: 2100 kb not read yet',
  )
})

test('the docs/reads.md example is what ownends.R gives', async () => {
  const text = readFileSync(READS_DOC, 'utf8')
  const example = text.slice(text.indexOf('abridgedWalks(tables).map('))
  const lines = example
    .slice(0, example.indexOf('```'))
    .split('\n')
    .flatMap(line => /^\/\/ '(.+)'$/.exec(line)?.[1] ?? [])
  const { tables } = await cutOf(
    'ownends.R',
    'R#0#c',
    { start: 0, end: 30 },
    { context: 0 },
  )
  const said = abridgedWalks(tables).map(walk => abridgedText(walk))
  expect(lines).toHaveLength(2)
  expect(said).toEqual(expect.arrayContaining(lines))
})

const OWN_ENDS = { start: 0, end: 30 }

const leftAbridged = async (opts: WalkCutOptions) =>
  abridgedWalks(
    (await cutOf('ownends.R', 'R#0#c', OWN_ENDS, { context: 0, ...opts }))
      .tables,
  ).map(walk => walk.name)

test('unabridged reads in full every abridged walk, none, or those a list names by sample, haplotype or full name, beside those expand names', async () => {
  expect(await leftAbridged({ unabridged: true })).toEqual([])
  expect(await leftAbridged({ unabridged: false })).toHaveLength(5)
  expect(await leftAbridged({ unabridged: ['S', 'V#1', 'X#1#c'] })).toEqual([
    'Y#1#c',
    'Z#1#c',
  ])
  expect(await leftAbridged({ unabridged: ['S'], expand: ['Y'] })).toEqual([
    'V#1#c',
    'X#1#c',
    'Z#1#c',
  ])
})

test('unabridged auto reads every abridged walk in full where the cut fits, and where it is too large cuts with none', async () => {
  const { tables } = await cutOf('ownends.R', 'R#0#c', OWN_ENDS, {
    context: 0,
    unabridged: true,
  })
  const nodeLimit = tables.nodes.lengths.length - 1
  expect(await leftAbridged({ unabridged: 'auto' })).toEqual([])
  expect(await leftAbridged({ unabridged: 'auto', nodeLimit })).toHaveLength(5)
  expect(
    await leftAbridged({ unabridged: 'auto', nodeLimit, expand: ['Z'] }),
  ).toHaveLength(4)
  await expect(
    leftAbridged({ unabridged: true, nodeLimit }),
  ).rejects.toBeInstanceOf(RegionTooLargeError)
})

type Bytes = ReturnType<LocalFile['read']>

// What a cut of ownends.R's c with no context reads: how many units of each
// kind and which detail units, with how many walks it leaves abridged, or
// the error it throws. A read reaching a detail unit gives what `detailRead`
// makes of it
async function ownEndsReads(
  region: { start: number; end: number },
  opts: WalkCutOptions,
  detailRead = (read: () => Bytes) => read(),
) {
  const path = `${DATA}ownends.R.walks.gz`
  const data = new LocalFile(path)
  const walks = new WalkFile({
    walksFilehandle: data,
    idxFilehandle: new LocalFile(`${path}.idx`),
  })
  const units = await walks.getUnits('R#0#c')
  const whole = data.read.bind(data)
  data.read = (length, position = 0, readOpts) => {
    const read = () => whole(length, position, readOpts)
    return unitsRead(units, [{ position, length }]).some(
      unit => unit.kind === 'detail',
    )
      ? detailRead(read)
      : read()
  }
  const reads = readsOf(data)
  const outcome = await walks
    .getCutForRange('R#0#c', region.start, region.end, { context: 0, ...opts })
    .then(
      cut => abridgedWalks(cut.tables()).length,
      (error: unknown) => error,
    )
  const read = unitsRead(units, reads)
  const count = (kind: string) => read.filter(u => u.kind === kind).length
  return {
    outcome,
    tiles: count('tile'),
    departures: count('departures'),
    blocks: count('blocks'),
    details: read.filter(u => u.kind === 'detail').map(u => u.name),
  }
}

// ownends.R over 0-30 draws the whole of its three tiles: their abridged rows
// state 52 steps and their other rows surely keep 5, 57 against the 62 the
// cut keeps in full and the 51 it keeps with none read in full
test('unabridged auto reads no detail unit where the steps it is likely to keep in full pass the step budget', async () => {
  const { outcome, details, blocks } = await ownEndsReads(OWN_ENDS, {
    unabridged: 'auto',
    stepBudget: 56,
  })
  expect({ outcome, details, blocks }).toEqual({
    outcome: 5,
    details: [],
    blocks: 3,
  })
  const inFull = await ownEndsReads(OWN_ENDS, {
    unabridged: true,
    stepBudget: 56,
  })
  expect(inFull.outcome).toBeInstanceOf(RegionTooLargeError)
  expect(inFull.details).toHaveLength(22)
})

// over 0-6 the cut draws half of the tile at 0, whose abridged rows state 27
// steps and whose other rows keep 2: 14.5 likely, against the 13 it keeps in
// full
test('unabridged auto reads in full a window over part of a tile whose abridged rows state more steps than its budget', async () => {
  const half = { start: 0, end: 6 }
  const { outcome, details, blocks } = await ownEndsReads(half, {
    unabridged: 'auto',
    stepBudget: 15,
  })
  expect({ outcome, blocks }).toEqual({ outcome: 0, blocks: 0 })
  expect(details).toEqual(Array.from({ length: 8 }, (_, k) => `0:${k}`))
  expect(
    (await ownEndsReads(half, { unabridged: 'auto', stepBudget: 14 })).details,
  ).toEqual([])
})

// over 0-1 the cut draws a twelfth of the tile at 0, whose 8 detail units
// hold the 27 steps its abridged rows state
test('unabridged auto reads no detail unit where those it would read hold over 8 times its step budget', async () => {
  const narrow = { start: 0, end: 1 }
  const detailsRead = async (stepBudget: number) =>
    (await ownEndsReads(narrow, { unabridged: 'auto', stepBudget })).details
  expect(await detailsRead(3)).toEqual([])
  expect(await detailsRead(4)).toHaveLength(8)
})

// the 22 detail units of ownends.R over 0-30 are 2052 bytes
test('unabridged auto reads no detail unit where those it would read are over its byte budget, which a cut that reads every one does not count them against', async () => {
  const read = async (opts: WalkCutOptions) => {
    const { outcome, details } = await ownEndsReads(OWN_ENDS, opts)
    return { outcome, details: details.length }
  }
  expect(await read({ unabridged: 'auto', byteBudget: 2051 })).toEqual({
    outcome: 5,
    details: 0,
  })
  expect(await read({ unabridged: 'auto', byteBudget: 2052 })).toEqual({
    outcome: 0,
    details: 22,
  })
  expect(await read({ unabridged: true, byteBudget: 2051 })).toEqual({
    outcome: 0,
    details: 22,
  })
})

test('unabridged auto cuts with none in full where a detail unit cannot be read or is not sound, which fails a cut that reads every one', async () => {
  const failures = [
    {
      detailRead: () => Promise.reject(new Error('network down')),
      thrown: Error,
    },
    {
      detailRead: async (read: () => Bytes) => (await read()).subarray(0, -5),
      thrown: WalkFormatError,
    },
  ]
  for (const { detailRead, thrown } of failures) {
    const { outcome, blocks } = await ownEndsReads(
      OWN_ENDS,
      { unabridged: 'auto' },
      detailRead,
    )
    expect({ outcome, blocks }).toEqual({ outcome: 5, blocks: 3 })
    const inFull = await ownEndsReads(
      OWN_ENDS,
      { unabridged: true },
      detailRead,
    )
    expect(inFull.outcome).toBeInstanceOf(thrown)
  }
})

test('unabridged auto whose caller aborts while it reads a detail unit rejects with the abort and does not cut again', async () => {
  const leaving = new AbortController()
  const { outcome, blocks } = await ownEndsReads(
    OWN_ENDS,
    { unabridged: 'auto', signal: leaving.signal },
    () => {
      leaving.abort(new Error('panned away'))
      return Promise.reject(new Error('request cancelled'))
    },
  )
  expect(outcome).toMatchObject({ message: 'panned away' })
  expect(blocks).toBe(0)
})

test('unabridged auto within its budgets reads each detail unit once and no blocks unit', async () => {
  const { details, ...read } = await ownEndsReads(OWN_ENDS, {
    unabridged: 'auto',
  })
  expect(read).toEqual({ outcome: 0, tiles: 3, departures: 3, blocks: 0 })
  expect(details).toHaveLength(22)
  expect(new Set(details).size).toBe(22)
})

test('unabridged auto that is too large once it has read its detail units cuts again as a cut with none in full does', async () => {
  const nodeLimit = 9
  const { outcome, details } = await ownEndsReads(OWN_ENDS, {
    unabridged: 'auto',
    nodeLimit,
  })
  expect(outcome).toBe(5)
  expect(details).toHaveLength(22)
  const cutWith = async (opts: WalkCutOptions) =>
    (await cutOf('ownends.R', 'R#0#c', OWN_ENDS, { context: 0, ...opts }))
      .tables
  expect(await cutWith({ unabridged: 'auto', nodeLimit })).toEqual(
    await cutWith({ nodeLimit }),
  )
})

// over 24-30 the abridged rows of the tile at 20 state 7 steps and its other
// rows keep 1, and the pieces holding the own steps of X#1 and Z#1 in the
// tiles at 0 and 10 state 8 more
test('unabridged auto reads no detail unit of a tile fetched to attach where its stated steps pass the step budget', async () => {
  const window = { start: 24, end: 30 }
  const ofWindow = Array.from({ length: 7 }, (_, k) => `20:${k}`)
  const { outcome, details } = await ownEndsReads(window, {
    unabridged: 'auto',
    stepBudget: 15,
  })
  expect({ outcome, details }).toEqual({ outcome: 2, details: ofWindow })
  expect(
    (await ownEndsReads(window, { unabridged: 'auto', stepBudget: 16 }))
      .details,
  ).toEqual([...ofWindow, '0:1', '10:3'])
})

test('unabridged auto does not cut again where the cut is too large before it reads a detail unit, unless its own budgets are larger than the browser’s', async () => {
  const asked: string[] = []
  const expand = (name: string) => {
    asked.push(name)
    return false
  }
  const tooLarge = {
    unabridged: 'auto',
    nodeLimit: 1,
    expand,
  } satisfies WalkCutOptions
  await expect(leftAbridged(tooLarge)).rejects.toBeInstanceOf(
    RegionTooLargeError,
  )
  expect(asked).toEqual([])
  await expect(
    leftAbridged({ ...tooLarge, stepBudget: WALK_BUDGETS.stepBudget + 1 }),
  ).rejects.toBeInstanceOf(RegionTooLargeError)
  expect(asked).not.toEqual([])
})

test('a cut says whether unabridged had it read every abridged walk in full, and counts with that expand mirror it', async () => {
  const walks = open('ownends.R')
  const mirrored = async (opts: WalkCutOptions) => {
    const { start, end } = OWN_ENDS
    const { unabridged } = await walks.getGraphForRange('R#0#c', start, end, {
      context: 0,
      ...opts,
    })
    const counts = await walks.getCountsForRange('R#0#c', start, end, {
      context: 0,
      expand: unabridged ? () => true : opts.expand,
    })
    return { unabridged, unloaded: counts.haplotypes.unloaded.length }
  }
  expect(await mirrored({ unabridged: 'auto' })).toEqual({
    unabridged: true,
    unloaded: 0,
  })
  expect(await mirrored({ unabridged: true })).toEqual({
    unabridged: true,
    unloaded: 0,
  })
  expect(await mirrored({ unabridged: 'auto', stepBudget: 53 })).toEqual({
    unabridged: false,
    unloaded: 8,
  })
  expect((await mirrored({ unabridged: ['S'] })).unabridged).toBe(false)
})

test('loadInFullText names the walk a click reads in full', () => {
  expect(loadInFullText('HG00097#1')).toBe('Load HG00097#1 in full')
})
