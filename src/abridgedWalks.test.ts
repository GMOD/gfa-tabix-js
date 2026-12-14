import { readFileSync } from 'node:fs'

import { LocalFile } from 'generic-filehandle2'
import { expect, test, vi } from 'vitest'

import {
  abridgedWalks,
  displacedSince,
  hollowByHaplotype,
  hollowWalks,
  missedWalks,
  readUnabridged,
} from './abridgedWalks.ts'
import { InFullChoice } from './inFull.ts'
import { HollowWalkFile, readsOf, unitsRead } from './testing.ts'
import {
  ALWAYS_IN_FULL_TEXT,
  LENGTH_ONLY_HEADER_TEXT,
  LENGTH_ONLY_TEXT,
  ONE_WIDTH_NOTE_TEXT,
  CROWDED_ADVICE_TEXT,
  askedForText,
  crowdedHereText,
  bpReadout,
  docsFirstMentionText,
  hollowCountText,
  hollowDetailsBodyText,
  hollowDetailsTitleText,
  hollowHoverActionText,
  hollowHoverText,
  hollowKeyText,
  hollowMarkText,
  hollowTotalText,
  hollowMessageText,
  hollowNoteText,
  loadAllInFullText,
  loadInFullText,
  loadedInFullText,
  loadingText,
  missedErrorText,
  missedText,
  notReadYetText,
  offReferenceKeyText,
  removeAskedText,
  sequenceUnreadText,
  ALL_ASKED_TEXT,
  REMOVE_ALL_ASKED_TEXT,
  regionTooLargeText,
  tooLargeAdviceText,
  tooLargeHereText,
  unmatchedText,
  unreadErrorText,
} from './text.ts'
import { RegionTooLargeError } from './util.ts'
import { WalkFormatError } from './walkContainer.ts'
import { ATTACH_BP } from './walkDeparture.ts'
import { isPlaceholder } from './walkRows.ts'

import type { AbridgedCut, AbridgedWalk } from './abridgedWalks.ts'
import type { CutForRange, WalkCutOptions } from './walkFile.ts'

const DATA = new URL('../test_data/', import.meta.url).pathname
const READS_DOC = new URL('../docs/reads.md', import.meta.url).pathname

function open(fixture: string) {
  const path = `${DATA}${fixture}.walks.gz`
  return new HollowWalkFile({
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

const fullOf = (abridged: AbridgedCut) =>
  abridged.walks.filter(walk => walk.status === 'full').map(walk => walk.name)

const missedNames = (abridged: AbridgedCut) =>
  Array.from(
    Map.groupBy(missedWalks(abridged), walk => walk.requestedAs),
    ([name, walks]) => ({
      name,
      haplotypes: [...new Set(walks.map(walk => walk.haplotype))],
      status: walks.every(walk => walk.status === 'failed')
        ? 'failed'
        : walks.every(walk => walk.status === 'crowded')
          ? 'crowded'
          : 'tooLarge',
    }),
  )

const manyHollow: AbridgedWalk[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(
  (sample, k) => ({
    name: `${sample}#1#chr6`,
    bp: 1000 * (k + 1),
    fragmentBp: 1000 * (k + 1),
    haplotype: `${sample}#1`,
    status: 'loadable',
  }),
)

const hollowOfMany = { walks: manyHollow, haplotypes: 90 }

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
    { name: 'H#1#h', bp: 3, fragmentBp: 3 },
    { name: 'Q#0#chr', bp: 6, fragmentBp: 6 },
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
  expect(v).toEqual({ name: 'V#1#c', bp: 20, fragmentBp: 0 })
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
  { context: 10, unabridged: 'auto' },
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
        expect(
          found
            .map(({ name, bp }) => ({ name, bp }))
            .toSorted((a, b) => a.name.localeCompare(b.name)),
        ).toEqual(placeholderBp(cut))
        for (const walk of found) {
          expect(walk.fragmentBp).toBeLessThanOrEqual(walk.bp)
        }
      }
    }
    expect(listed > 0).toBe(lists)
  },
)

test.each(SWEPT)(
  'over windows of $fixture, every placeholder a piece steps is one the cut keeps and counts',
  async ({ fixture, refName, lists }) => {
    const reader = open(fixture)
    const length = await reader.getSequenceLength(refName)
    let stepped = 0
    for (let start = 0; start < length; start += 5) {
      for (const opts of OPTIONS) {
        const cut = await reader.getCutForRange(
          refName,
          start,
          start + 20,
          opts,
        )
        const placeholders = [
          ...cut.fragments.map(fragment => fragment.ids),
          ...cut.departures.map(departure => departure.steps?.ids),
        ].flatMap(ids => Array.from(ids ?? []).filter(isPlaceholder))
        stepped += placeholders.length
        expect(placeholders.filter(id => !cut.kept.has(id))).toEqual([])
        expect(cut.placeholders).toBe(
          [...cut.kept].filter(isPlaceholder).length,
        )
      }
    }
    expect(stepped > 0).toBe(lists)
  },
)

test('a cut of the unabridged twin, or one that expands every walk, lists none', async () => {
  const region = { start: 0, end: 100 }
  const twin = await cutOf('unabridged.R', 'R#0#chr', region)
  const expanded = await cutOf('abridged.R', 'R#0#chr', region, {
    unabridged: 'all',
  })
  expect(abridgedWalks(twin.tables)).toEqual([])
  expect(abridgedWalks(expanded.tables)).toEqual([])
})

test('ownends.R lists the walks with a stretch off the reference not loaded on the window, and not those it draws exactly or whose run off it lies past the window, as its twin draws none of them', async () => {
  const window = { start: 0, end: 30 }
  const { tables } = await cutOf('ownends.R', 'R#0#c', window, { context: 0 })
  const twin = await cutOf('ownendswhole.R', 'R#0#c', window, { context: 0 })
  expect(abridgedWalks(tables)).toEqual([
    { name: 'S#1#c', bp: 70_010, fragmentBp: 70_010 },
    { name: 'V#1#c', bp: 20, fragmentBp: 0 },
    { name: 'X#1#c', bp: 30, fragmentBp: 30 },
    { name: 'Y#1#c', bp: 40, fragmentBp: 40 },
    { name: 'Z#1#c', bp: 10, fragmentBp: 10 },
  ])
  expect(abridgedWalks(twin.tables)).toEqual([])
})

test('the docs/reads.md example is what ownends.R gives', async () => {
  const text = readFileSync(READS_DOC, 'utf8')
  const example = text.slice(text.indexOf('hollowWalks(cut.abridged).map('))
  const lines = example
    .slice(0, example.indexOf('```'))
    .split('\n')
    .flatMap(line => /^\/\/ '(.+)'$/.exec(line)?.[1] ?? [])
  const { cut } = await cutOf(
    'ownends.R',
    'R#0#c',
    { start: 0, end: 30 },
    { context: 0, unabridged: 'none' },
  )
  const said = hollowWalks(cut.abridged).map(walk =>
    hollowHoverText(walk.haplotype, walk.bp, walk.status),
  )
  expect(lines).toHaveLength(2)
  expect(said).toEqual(expect.arrayContaining(lines))
})

const OWN_ENDS = { start: 0, end: 30 }

const hollowOf = async (opts: WalkCutOptions) => {
  const { cut } = await cutOf('ownends.R', 'R#0#c', OWN_ENDS, {
    context: 0,
    ...opts,
  })
  return cut.abridged
}

const leftAbridged = async (opts: WalkCutOptions) =>
  hollowWalks(await hollowOf(opts)).map(walk => walk.name)

// ownends.R over 0-30 keeps 51 steps with no walk in full and 62 with every
// one. Its abridged rows state 6 steps for each of X, S, P, Q, T and Z, in
// that file order, 7 for V and 9 for Y; P, Q and T are drawn exactly whether
// read or not
test('unabridged reads in full every abridged walk, none, or as many as fit', async () => {
  expect(await leftAbridged({ unabridged: 'all' })).toEqual([])
  expect(await leftAbridged({ unabridged: 'none' })).toEqual([
    'Y#1#c',
    'X#1#c',
    'S#1#c',
    'Z#1#c',
    'V#1#c',
  ])
  expect(await leftAbridged({ unabridged: 'auto' })).toEqual([])
})

test('unabridged auto reads walks in full one by one, fewest stated steps first and ties in file order, as many as fit, and never fails for it', async () => {
  expect(await leftAbridged({ unabridged: 'auto', stepBudget: 54 })).toEqual([
    'Y#1#c',
    'X#1#c',
    'Z#1#c',
    'V#1#c',
  ])
  expect(await leftAbridged({ unabridged: 'auto', stepBudget: 55 })).toEqual([
    'Y#1#c',
    'S#1#c',
    'Z#1#c',
    'V#1#c',
  ])
  expect(await leftAbridged({ unabridged: 'auto', stepBudget: 56 })).toEqual([
    'Y#1#c',
  ])
  expect(await leftAbridged({ unabridged: 'auto', stepBudget: 62 })).toEqual([])
  expect(
    missedWalks(await hollowOf({ unabridged: 'auto', stepBudget: 56 })),
  ).toEqual([])
})

test('a cut counts the haplotypes with a hollow stretch and those in it, the reference aside, says which it could read alone and why each is hollow, and lists the walks it read in full', async () => {
  expect(await hollowOf({ unabridged: 'auto', stepBudget: 55 })).toEqual({
    walks: [
      {
        name: 'Y#1#c',
        bp: 40,
        fragmentBp: 40,
        haplotype: 'Y#1',
        status: 'loadable',
      },
      {
        name: 'S#1#c',
        bp: 70_010,
        fragmentBp: 70_010,
        haplotype: 'S#1',
        status: 'loadable',
      },
      {
        name: 'Z#1#c',
        bp: 10,
        fragmentBp: 10,
        haplotype: 'Z#1',
        status: 'loadable',
      },
      {
        name: 'V#1#c',
        bp: 20,
        fragmentBp: 0,
        haplotype: 'V#1',
        status: 'loadable',
      },
      { name: 'X#1#c', bp: 0, fragmentBp: 0, haplotype: 'X#1', status: 'full' },
    ],
    haplotypes: 8,
    requested: [],
    unmatched: [],
    region: {
      refName: 'R#0#c',
      ...OWN_ENDS,
      context: 0,
      contained: false,
      attachBp: ATTACH_BP,
    },
    replay: { read: ['X#1#c'], windowOnly: [] },
  })
})

test('a list reads its walks first, in its order and by sample, haplotype or full name, then fills as auto does', async () => {
  for (const name of ['S', 'S#1', 'S#1#c']) {
    expect(await leftAbridged({ unabridged: [name], stepBudget: 55 })).toEqual([
      'Y#1#c',
      'X#1#c',
      'Z#1#c',
      'V#1#c',
    ])
  }
  expect(
    await leftAbridged({ unabridged: ['V', 'S'], stepBudget: 54 }),
  ).toEqual(['Y#1#c', 'X#1#c', 'Z#1#c'])
  expect(
    await leftAbridged({ unabridged: ['Z', 'S'], stepBudget: 56 }),
  ).toEqual(['Y#1#c'])
})

test('only reads its walks and no fill, where the same list without only fills', async () => {
  const listed = await hollowOf({ unabridged: ['S'], stepBudget: 62 })
  const only = await hollowOf({ unabridged: { only: ['S'] }, stepBudget: 62 })
  expect(hollowWalks(listed)).toEqual([])
  expect(fullOf(only)).toEqual(['S#1#c'])
  expect(hollowWalks(only).map(walk => walk.name)).toEqual([
    'Y#1#c',
    'X#1#c',
    'Z#1#c',
    'V#1#c',
  ])
  expect(missedWalks(only)).toEqual([])
})

test('an empty only is none', async () => {
  const none = await hollowOf({ unabridged: 'none' })
  const empty = await hollowOf({ unabridged: { only: [] } })
  expect(empty).toEqual(none)
  expect(fullOf(empty)).toEqual([])
})

test('an empty list is auto, and the cut reads its units once', async () => {
  const auto = await ownEndsReads(OWN_ENDS, {
    unabridged: 'auto',
    stepBudget: 55,
  })
  expect(
    await ownEndsReads(OWN_ENDS, { unabridged: [], stepBudget: 55 }),
  ).toEqual(auto)
  expect(await hollowOf({ unabridged: [], stepBudget: 55 })).toEqual(
    await hollowOf({ unabridged: 'auto', stepBudget: 55 }),
  )
  expect(readUnabridged([])).toBe('auto')
  expect(readUnabridged(' , ')).toBe('auto')
})

test('a cut makes one choice of walks however unabridged is given, with no second cut to compare a list with auto', async () => {
  const results = vi.spyOn(InFullChoice.prototype, 'result')
  for (const unabridged of ['auto', [], ['S'], ['Y'], 'all'] as const) {
    results.mockClear()
    await hollowOf({ unabridged, stepBudget: 56 })
    expect(results).toHaveBeenCalledTimes(1)
  }
  results.mockRestore()
})

test('displacedSince names the haplotypes an earlier cut read in full that a later one leaves hollow', async () => {
  const auto = await hollowOf({ unabridged: 'auto', stepBudget: 55 })
  expect(
    displacedSince(auto, await hollowOf({ unabridged: ['S'], stepBudget: 55 })),
  ).toEqual(['X#1'])
  const v = await hollowOf({ unabridged: ['V'], stepBudget: 54 })
  expect(
    displacedSince(
      v,
      await hollowOf({ unabridged: ['V', 'S'], stepBudget: 54 }),
    ),
  ).toEqual([])
  expect(
    displacedSince(
      await hollowOf({ unabridged: 'auto', stepBudget: 58 }),
      await hollowOf({ unabridged: ['Y'], stepBudget: 58 }),
    ),
  ).toEqual(['X#1', 'S#1', 'Z#1', 'V#1'])
})

// over 0-30 with a step budget of 56, S fits beside every walk but Y, and Y
// fits with none: naming Y after S leaves Y hollow and every other walk as
// naming S alone does
test('a named walk that does not fit beside the one named before it leaves every other walk as it would be without it, and is crowded out', async () => {
  const alone = await hollowOf({ unabridged: ['S'], stepBudget: 56 })
  const both = await hollowOf({ unabridged: ['S', 'Y'], stepBudget: 56 })
  expect(hollowWalks(alone).map(walk => walk.name)).toEqual(['Y#1#c'])
  expect(hollowWalks(both)).toMatchObject([
    {
      name: 'Y#1#c',
      bp: 40,
      haplotype: 'Y#1',
      status: 'crowded',
      requestedAs: 'Y',
    },
  ])
  expect(fullOf(both)).toEqual(fullOf(alone))
  expect(missedNames(both)).toEqual([
    { name: 'Y', haplotypes: ['Y#1'], status: 'crowded' },
  ])
  expect(both.advice).toBeUndefined()
  expect(missedText(both, 'plugin')).toBe(
    'Y stays length only to make room for the haplotypes read in full. Read fewer haplotypes in full to read it.',
  )
  expect(missedErrorText(both)).toBe(
    'Y stays length only to make room for the haplotypes read in full. Read fewer haplotypes in full.',
  )
})

test('loadable is false for every walk missed', async () => {
  for (const stepBudget of [56, 58, 60]) {
    const abridged = await hollowOf({ unabridged: ['S', 'Y'], stepBudget })
    const missed = new Set(missedWalks(abridged).map(walk => walk.haplotype))
    for (const walk of hollowWalks(abridged)) {
      expect(walk.status === 'loadable' && missed.has(walk.haplotype)).toBe(
        false,
      )
    }
  }
})

test('a walk a list names that does not fit is missed, not loadable, and the others still fill; a figure refuses it', async () => {
  const opts = { unabridged: ['Y'], stepBudget: 56 } satisfies WalkCutOptions
  const abridged = await hollowOf(opts)
  expect(hollowWalks(abridged)).toMatchObject([
    {
      name: 'Y#1#c',
      bp: 40,
      haplotype: 'Y#1',
      status: 'tooLarge',
      requestedAs: 'Y',
    },
  ])
  expect(missedNames(abridged)).toEqual([
    { name: 'Y', haplotypes: ['Y#1'], status: 'tooLarge' },
  ])
  expect(abridged.requested).toEqual(['Y'])
  expect(abridged.advice).toEqual({ fitsBp: 29, zoomHelps: false })
  expect(missedText(abridged, 'panbandage')).toBe(
    'Y is too large to read in full here, so it stays length only. Show fewer haplotypes to read it.',
  )
  expect(missedWalks(abridged).map(walk => walk.status)).toEqual(['tooLarge'])
  expect(missedErrorText(abridged)).toBe(
    'Y is too large to read in full here, so it stays length only. Show fewer haplotypes.',
  )
  expect(abridged.advice?.zoomHelps).toBe(false)
})

test('a walk a list names that does not fit leaves room for the next it names', async () => {
  const abridged = await hollowOf({ unabridged: ['Y', 'S'], stepBudget: 54 })
  expect(hollowWalks(abridged).map(walk => walk.name)).toEqual([
    'Y#1#c',
    'X#1#c',
    'Z#1#c',
    'V#1#c',
  ])
  expect(missedNames(abridged).map(name => name.name)).toEqual(['Y'])
})

test('unabridged true reads every walk for certain and reports each haplotype that does not fit, crowded out where it would fit alone', async () => {
  const abridged = await hollowOf({ unabridged: 'all', stepBudget: 56 })
  expect(hollowWalks(abridged).map(walk => walk.name)).toEqual(['Y#1#c'])
  expect(missedNames(abridged)).toEqual([
    { name: 'Y#1', haplotypes: ['Y#1'], status: 'crowded' },
  ])
  expect(abridged.requested).toBe('all')
  expect(abridged.advice).toBeUndefined()
  expect(missedText(abridged, 'pantubemap')).toBe(
    'Not every haplotype can be read in full here: 1 of 8 stay length only. Read fewer haplotypes in full to read it.',
  )
  expect(
    missedWalks(await hollowOf({ unabridged: 'all', stepBudget: 62 })),
  ).toEqual([])
  expect(missedErrorText(abridged)).toContain('Read fewer haplotypes in full.')
  const limited = await hollowOf({ unabridged: 'all', nodeLimit: 7 })
  expect(missedWalks(limited).map(walk => walk.status)).toContain('tooLarge')
  expect(missedErrorText(limited)).toContain('Show fewer haplotypes.')
})

test('a cut says what unabridged asked for: all, the names of a list or only, and none under auto, none and a replay', async () => {
  expect((await hollowOf({ unabridged: 'all' })).requested).toBe('all')
  expect((await hollowOf({ unabridged: ['S', 'Y#1'] })).requested).toEqual([
    'S',
    'Y#1',
  ])
  expect((await hollowOf({ unabridged: { only: ['S'] } })).requested).toEqual([
    'S',
  ])
  for (const unabridged of ['auto', 'none'] as const) {
    expect((await hollowOf({ unabridged })).requested).toEqual([])
  }
  const abridged = await hollowOf({ unabridged: ['S'], stepBudget: 55 })
  const runs = await open('ownends.R').getRunsForRange(
    'R#0#c',
    OWN_ENDS.start,
    OWN_ENDS.end,
    { context: 0, unabridged: { sameAs: abridged } },
  )
  expect(runs.abridged.requested).toEqual([])
})

test('a cut lists as unmatched the names that match no walk of the read, not one of a walk drawn exactly or read in full', async () => {
  expect(
    (await hollowOf({ unabridged: ['S', 'Nope', 'P', 'X', 'Nope'] })).unmatched,
  ).toEqual(['Nope'])
  expect(
    (await hollowOf({ unabridged: { only: ['Nope', 'Y#2', 'S'] } })).unmatched,
  ).toEqual(['Nope', 'Y#2'])
  for (const unabridged of ['auto', 'all', 'none'] as const) {
    expect((await hollowOf({ unabridged })).unmatched).toEqual([])
  }
})

test('unmatchedText says which names match no haplotype and how to name one, from the first walk of the read by name', async () => {
  const two = await hollowOf({ unabridged: { only: ['Nope', 'Y#2', 'S'] } })
  expect(unmatchedText(two)).toBe(
    'No haplotype here matches Nope or Y#2. Name a sample, such as S, a haplotype, such as S#1, or a sequence, such as S#1#c.',
  )
  expect(unmatchedText(two, 'print', 'c:1-30')).toBe(
    'No haplotype over c:1-30 matches "Nope" or "Y#2" in unabridged: name each by sample ("S"), haplotype ("S#1") or sequence ("S#1#c")',
  )
  expect(unmatchedText({ ...two, walks: two.walks.toReversed() })).toBe(
    unmatchedText(two),
  )
  expect(unmatchedText(await hollowOf({ unabridged: ['S'] }))).toBeUndefined()
  expect(unmatchedText({ unmatched: ['A', 'B', 'C', 'D'], walks: [] })).toBe(
    'No haplotype here matches A or 3 others. Name a sample, such as HG002, a haplotype, such as HG002#1, or a sequence, such as HG002#1#chr6.',
  )
})

test('unabridgedStepBudget caps the steps the walks read in full add, whatever the step budget, and none at 0', async () => {
  const plain = await leftAbridged({ unabridged: 'auto' })
  const capped = await leftAbridged({
    unabridged: 'auto',
    unabridgedStepBudget: 12,
  })
  expect(plain).toEqual([])
  expect(capped.length).toBeGreaterThan(plain.length)
  const none = await hollowOf({ unabridged: 'auto', unabridgedStepBudget: 0 })
  expect(fullOf(none)).toEqual([])
  expect(hollowWalks(none).map(walk => walk.name)).toEqual(
    await leftAbridged({ unabridged: 'none' }),
  )
  const named = await hollowOf({
    unabridged: ['S'],
    unabridgedStepBudget: 0,
  })
  expect(missedNames(named)).toEqual([
    { name: 'S', haplotypes: ['S#1'], status: 'tooLarge' },
  ])
})

test('unabridgedNodeLimit reads fewer walks in full to keep under it, and returns the cut that reads none over it, where tableNodeLimit refuses that cut', async () => {
  const cutWith = async (opts: WalkCutOptions) =>
    (
      await cutOf(
        'dense.R',
        'R#0#c',
        { start: 0, end: 100 },
        { context: 0, ...opts },
      )
    ).cut
  const hollow = await cutWith({ unabridged: 'none' })
  const full = await cutWith({ unabridged: 'all' })
  const between = await cutWith({
    unabridged: 'auto',
    unabridgedNodeLimit: 400,
  })
  expect(between.kept.size).toBeLessThanOrEqual(400)
  expect(fullOf(between.abridged).length).toBeGreaterThan(0)
  expect(fullOf(between.abridged).length).toBeLessThan(
    fullOf(full.abridged).length,
  )
  const under = await cutWith({
    unabridged: 'auto',
    unabridgedNodeLimit: hollow.kept.size - 1,
  })
  expect(under.kept).toEqual(hollow.kept)
  expect(fullOf(under.abridged)).toEqual([])
  await expect(
    cutWith({ tableNodeLimit: hollow.kept.size - 1 }),
  ).rejects.toBeInstanceOf(RegionTooLargeError)
})

// over 24-30 the window's tile at 20 holds a piece of every walk, and X's
// own steps lie in the tiles at 0 and 10, fetched to attach: the fill taken
// at the window must not take the room X needs there. Read in full with
// every other walk hollow, X keeps 12 steps, so below 12 it cannot fit
test('a named walk wins over the fill at the tiles fetched to attach as at the window', async () => {
  const attach = (opts: WalkCutOptions) =>
    cutOf('ownends.R', 'R#0#c', { start: 24, end: 30 }, { context: 0, ...opts })
  for (const stepBudget of [12, 13, 14, 15]) {
    const { cut } = await attach({ unabridged: ['X'], stepBudget })
    expect(missedWalks(cut.abridged)).toEqual([])
    expect(hollowWalks(cut.abridged).map(walk => walk.name)).toEqual(['Z#1#c'])
  }
  const { cut: tight } = await attach({ unabridged: ['X'], stepBudget: 11 })
  expect(missedNames(tight.abridged).map(name => name.name)).toEqual(['X'])
  const keptOnly = await attach({
    unabridged: ['X'],
    stepBudget: 10,
    keep: name => /^[XZR]#/.test(name),
  })
  expect(hollowWalks(keptOnly.cut.abridged).map(walk => walk.name)).toEqual([
    'Z#1#c',
  ])
})

test('a walk a try read alone and found too large is advised a narrower window, and one the walks asked for crowd out the window itself', async () => {
  const window = { start: 24, end: 30 }
  const missedOf = async (unabridged: WalkCutOptions['unabridged']) => {
    const { cut } = await cutOf('ownends.R', 'R#0#c', window, {
      context: 0,
      unabridged,
      stepBudget: 11,
    })
    return cut.abridged
  }
  const named = await missedOf(['X'])
  const all = await missedOf('all')
  expect(missedNames(named)).toEqual([
    { name: 'X', haplotypes: ['X#1'], status: 'tooLarge' },
  ])
  expect(missedNames(all)).toEqual([
    { name: 'X#1', haplotypes: ['X#1'], status: 'crowded' },
  ])
  expect(named.advice?.fitsBp).toBeLessThan(window.end - window.start)
  expect(all.advice).toBeUndefined()
})

test('a window as wide as the advice, about the middle of the one that missed the walk, reads it', async () => {
  const opts = { unabridged: ['X'], stepBudget: 11, context: 0 }
  const window = { start: 24, end: 30 }
  const { cut } = await cutOf('ownends.R', 'R#0#c', window, opts)
  const fitsBp = cut.abridged.advice?.fitsBp ?? Infinity
  const start = Math.ceil((window.start + window.end - fitsBp) / 2)
  const zoomed = await cutOf(
    'ownends.R',
    'R#0#c',
    { start, end: start + fitsBp },
    opts,
  )
  expect(fitsBp).toBeLessThan(window.end - window.start)
  expect(missedWalks(zoomed.cut.abridged)).toEqual([])
})

// 40 haplotypes, each with its own run of 1 to 40 nodes in the tile at 10:
// read with every other walk hollow, any of the last ten keeps more than 290
// steps
test('a cut that keeps proving too large tries a bounded number of times, and its last try reads no walk in full', async () => {
  const overflows = vi.spyOn(InFullChoice.prototype, 'overflowed')
  const dense = (opts: WalkCutOptions) =>
    cutOf('dense.R', 'R#0#c', { start: 0, end: 30 }, { context: 0, ...opts })
  const tries = async (opts: WalkCutOptions) => {
    overflows.mockClear()
    const { cut } = await dense(opts)
    return {
      tries: overflows.mock.calls.length,
      inFull: fullOf(cut.abridged).length,
      missed: missedNames(cut.abridged).length,
    }
  }
  expect(await tries({ unabridged: 'all', stepBudget: 400 })).toEqual({
    tries: 2,
    inFull: 11,
    missed: 29,
  })
  expect(await tries({ unabridged: 'auto', stepBudget: 300 })).toEqual({
    tries: 3,
    inFull: 2,
    missed: 0,
  })
  const lastTen = Array.from({ length: 10 }, (_, k) => `H${39 - k}`)
  expect(await tries({ unabridged: lastTen, stepBudget: 290 })).toEqual({
    tries: 12,
    inFull: 0,
    missed: 10,
  })
  overflows.mockRestore()
})

type Bytes = ReturnType<LocalFile['read']>

// What a cut of ownends.R's c with no context reads: how many units of each
// kind and which detail units, with how many walks it leaves abridged, or
// the error it throws. A read reaching a detail unit gives what `detailRead`
// makes of it, by the detail units it reaches
async function ownEndsReads(
  region: { start: number; end: number },
  opts: WalkCutOptions,
  detailRead = (read: () => Bytes, _names: string[]) => read(),
) {
  const path = `${DATA}ownends.R.walks.gz`
  const data = new LocalFile(path)
  const walks = new HollowWalkFile({
    walksFilehandle: data,
    idxFilehandle: new LocalFile(`${path}.idx`),
  })
  const units = await walks.getUnits('R#0#c')
  const whole = data.read.bind(data)
  data.read = (length, position = 0, readOpts) => {
    const read = () => whole(length, position, readOpts)
    const details = unitsRead(units, [{ position, length }]).filter(
      unit => unit.kind === 'detail',
    )
    return details.length > 0
      ? detailRead(
          read,
          details.map(unit => unit.name),
        )
      : read()
  }
  const reads = readsOf(data)
  const outcome = await walks
    .getCutForRange('R#0#c', region.start, region.end, { context: 0, ...opts })
    .then(
      cut => ({
        outcome: hollowWalks(cut.abridged).length,
        missed: missedWalks(cut.abridged),
      }),
      (error: unknown) => ({ outcome: error, missed: [] }),
    )
  const read = unitsRead(units, reads)
  const count = (kind: string) => read.filter(u => u.kind === kind).length
  return {
    ...outcome,
    tiles: count('tile'),
    departures: count('departures'),
    blocks: count('blocks'),
    details: read.filter(u => u.kind === 'detail').map(u => u.name),
  }
}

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
})

// over 0-1 the cut draws a twelfth of the tile at 0, whose 8 detail units
// hold the 27 steps its abridged rows state, one unit a walk: Y's 6, X's 5,
// S's 4, P's and V's 3 and Q's, T's and Z's 2
test('unabridged auto reads no detail unit of a walk whose stated steps take those it reads over 8 times its step budget, fewest first', async () => {
  const narrow = { start: 0, end: 1 }
  const detailsRead = async (stepBudget: number) =>
    (await ownEndsReads(narrow, { unabridged: 'auto', stepBudget })).details
  expect(await detailsRead(2)).toEqual(['0:3', '0:4', '0:5', '0:6', '0:7'])
  expect(await detailsRead(4)).toHaveLength(8)
})

// the 22 detail units of ownends.R over 0-30 are 2052 bytes
test('unabridged auto reads the detail units of as many walks as its byte budget holds, which a cut that names every one holds them to as well', async () => {
  const read = async (opts: WalkCutOptions) => {
    const { outcome, details } = await ownEndsReads(OWN_ENDS, opts)
    return { outcome, details: details.length }
  }
  expect(await read({ unabridged: 'auto', byteBudget: 2052 })).toEqual({
    outcome: 0,
    details: 22,
  })
  const some = await read({ unabridged: 'auto', byteBudget: 1500 })
  expect(some.outcome).toBeGreaterThan(0)
  expect(some.details).toBeLessThan(22)
  expect(await read({ unabridged: 'all', byteBudget: 1500 })).toEqual(some)
})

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

test('a walk whose detail unit cannot be read or is not sound stays hollow under auto, which never fails for it, and is a miss where it was asked for', async () => {
  for (const { detailRead, thrown } of failures) {
    const auto = await ownEndsReads(
      OWN_ENDS,
      { unabridged: 'auto' },
      detailRead,
    )
    expect(auto.outcome).toEqual(expect.any(Number))
    expect(auto.outcome).toBeGreaterThan(0)
    const asked = await ownEndsReads(
      OWN_ENDS,
      { unabridged: 'all' },
      detailRead,
    )
    expect(asked.outcome).toBe(auto.outcome)
    const refused = await ownEndsReads(
      OWN_ENDS,
      { unabridged: 'all' },
      detailRead,
    )
    expect(refused.missed.length).toBeGreaterThan(0)
    for (const walk of refused.missed) {
      expect(walk.status).toBe('failed')
      expect(walk.error).toBeInstanceOf(thrown)
    }
  }
})

// detail unit 0:1 holds X's piece in the tile at 0
test('a walk whose detail unit cannot be read stays hollow alone, and the cut names it with the error', async () => {
  const ofX = new Set(['0:1'])
  const down = new Error('network down')
  const path = `${DATA}ownends.R.walks.gz`
  const data = new LocalFile(path)
  const walks = new HollowWalkFile({
    walksFilehandle: data,
    idxFilehandle: new LocalFile(`${path}.idx`),
  })
  const units = await walks.getUnits('R#0#c')
  const whole = data.read.bind(data)
  data.read = (length, position = 0, readOpts) =>
    unitsRead(units, [{ position, length }]).some(unit => ofX.has(unit.name))
      ? Promise.reject(down)
      : whole(length, position, readOpts)
  const { abridged } = await walks.getCutForRange('R#0#c', 0, 30, {
    context: 0,
    unabridged: 'auto',
  })
  expect(hollowWalks(abridged)).toEqual([
    {
      name: 'X#1#c',
      bp: 30,
      fragmentBp: 30,
      haplotype: 'X#1',
      status: 'failed',
      error: down,
    },
  ])
  expect(
    abridged.walks
      .filter(walk => walk.status === 'failed')
      .map(({ name, error }) => ({ name, error })),
  ).toEqual([{ name: 'X#1#c', error: down }])
  expect(missedWalks(abridged)).toEqual([])
  const named = await walks.getCutForRange('R#0#c', 0, 30, {
    context: 0,
    unabridged: ['X#1'],
  })
  expect(missedNames(named.abridged)).toEqual([
    { name: 'X#1', haplotypes: ['X#1'], status: 'failed' },
  ])
  expect(named.abridged.advice).toBeUndefined()
  expect(missedText(named.abridged, 'plugin')).toBe(
    "X#1's sequence could not be read (network down), so it stays length only.",
  )
  expect(
    missedWalks(named.abridged).map(({ name, status, error }) => ({
      name,
      status,
      error,
    })),
  ).toEqual([{ name: 'X#1#c', status: 'failed', error: down }])
  expect(missedErrorText(named.abridged)).toBe(
    "X#1's sequence could not be read (network down), so it stays length only.",
  )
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
  expect(read).toEqual({
    outcome: 0,
    missed: [],
    tiles: 3,
    departures: 3,
    blocks: 0,
  })
  expect(details).toHaveLength(22)
  expect(new Set(details).size).toBe(22)
})

test('unabridged auto that is too large once it has read its walks in full reads fewer, within the node limit', async () => {
  const { outcome, details } = await ownEndsReads(OWN_ENDS, {
    unabridged: 'auto',
    nodeLimit: 9,
  })
  expect(outcome).toBe(1)
  expect(details).toHaveLength(22)
  expect(await leftAbridged({ unabridged: 'auto', nodeLimit: 9 })).toEqual([
    'Y#1#c',
  ])
})

// over 24-30 the abridged rows of the tile at 20 state 7 steps and its other
// rows keep 1, and the pieces holding the own steps of X#1 and Z#1 in the
// tiles at 0 and 10 state 8 more
test('unabridged auto chooses the walks of a tile fetched to attach once it has read the window', async () => {
  const window = { start: 24, end: 30 }
  const ofWindow = Array.from({ length: 7 }, (_, k) => `20:${k}`)
  const { details } = await ownEndsReads(window, {
    unabridged: 'auto',
    stepBudget: 16,
  })
  expect(details).toEqual([...ofWindow, '0:1', '10:3'])
})

test('a cut too large with no walk in full throws before it reads a detail unit, whatever unabridged asks', async () => {
  for (const unabridged of ['auto', 'all', ['Z']] as const) {
    const { outcome, details } = await ownEndsReads(OWN_ENDS, {
      unabridged,
      nodeLimit: 1,
    })
    expect(outcome).toBeInstanceOf(RegionTooLargeError)
    expect(details).toEqual([])
  }
})

test('counts and runs take unabridged as a cut does, and read in full the walks it reads', async () => {
  const walks = open('ownends.R')
  const { start, end } = OWN_ENDS
  const unloadedWith = async (opts: WalkCutOptions) =>
    (
      await walks.getCountsForRange('R#0#c', start, end, {
        context: 0,
        ...opts,
      })
    ).haplotypes.unloaded
  expect(await unloadedWith({ unabridged: 'auto' })).toEqual([])
  expect(await unloadedWith({ unabridged: 'all' })).toEqual([])
  expect(await unloadedWith({ unabridged: 'none' })).toHaveLength(8)
  const runs = await walks.getRunsForRange('R#0#c', start, end, {
    context: 0,
    unabridged: 'auto',
    stepBudget: 56,
  })
  expect(hollowWalks(runs.abridged).map(walk => walk.name)).toEqual(['Y#1#c'])
  expect(
    hollowWalks(
      (
        await walks.getRunsForRange('R#0#c', start, end, {
          context: 0,
          unabridged: 'none',
        })
      ).abridged,
    ).map(walk => walk.name),
  ).toEqual(['S#1#c', 'X#1#c', 'Y#1#c', 'Z#1#c'])
})

test('counts and runs given a cut’s abridged read exactly the walks it read in full', async () => {
  const walks = open('ownends.R')
  const { start, end } = OWN_ENDS
  for (const opts of [
    { unabridged: 'auto', stepBudget: 55 },
    { unabridged: ['Y'], stepBudget: 58 },
    { unabridged: 'none' },
  ] satisfies WalkCutOptions[]) {
    const { abridged } = await walks.getCutForRange('R#0#c', start, end, {
      context: 0,
      ...opts,
    })
    const replay = { context: 0, unabridged: { sameAs: abridged } }
    const runs = await walks.getRunsForRange('R#0#c', start, end, replay)
    expect(fullOf(runs.abridged).toSorted()).toEqual(
      fullOf(abridged).toSorted(),
    )
    expect(missedWalks(runs.abridged)).toEqual([])
    const { unloaded } = (
      await walks.getCountsForRange('R#0#c', start, end, replay)
    ).haplotypes
    expect(unloaded).toEqual(
      expect.arrayContaining(hollowWalks(abridged).map(walk => walk.haplotype)),
    )
    for (const name of fullOf(abridged)) {
      expect(unloaded).not.toContain(name.split('#').slice(0, 2).join('#'))
    }
  }
})

test('counts and runs given a cut’s abridged of another region, context, contig, contained or attachBp are refused', async () => {
  const walks = open('ownends.R')
  const { abridged } = await walks.getCutForRange('R#0#c', 0, 30, {
    context: 0,
  })
  const elsewhere = [
    { start: 0, end: 20, context: 0, unabridged: { sameAs: abridged } },
    { start: 0, end: 30, context: 10, unabridged: { sameAs: abridged } },
    {
      start: 0,
      end: 30,
      context: 0,
      contained: true,
      unabridged: { sameAs: abridged },
    },
    {
      start: 0,
      end: 30,
      context: 0,
      attachBp: 3,
      unabridged: { sameAs: abridged },
    },
    {
      start: 0,
      end: 30,
      context: 0,
      unabridged: {
        sameAs: {
          ...abridged,
          region: { ...abridged.region, refName: 'R#0#d' },
        },
      },
    },
  ]
  for (const { start, end, ...opts } of elsewhere) {
    await expect(
      walks.getRunsForRange('R#0#c', start, end, opts),
    ).rejects.toThrow(TypeError)
    await expect(
      walks.getCountsForRange('R#0#c', start, end, opts),
    ).rejects.toThrow(TypeError)
  }
})

test('readUnabridged takes a lone auto, all, none, true or false in any case, and else names alone', () => {
  expect(readUnabridged(undefined)).toBe('auto')
  expect(readUnabridged(null)).toBe('auto')
  expect(readUnabridged('')).toBe('auto')
  expect(readUnabridged(' AUTO ')).toBe('auto')
  expect(readUnabridged('True')).toBe('all')
  expect(readUnabridged('FALSE')).toBe('none')
  expect(readUnabridged(true)).toBe('all')
  expect(readUnabridged(false)).toBe('none')
  expect(readUnabridged('ALL')).toBe('all')
  expect(readUnabridged(' none ')).toBe('none')
  expect(readUnabridged('HG00097#1, auto,HG00097#1')).toEqual([
    'HG00097#1',
    'auto',
  ])
  expect(readUnabridged(['true', ' NA12878 ', ''])).toEqual(['true', 'NA12878'])
})

test('a list says which names it missed for their size and which only for room, each with its own advice', () => {
  const walk = (name: string, status: 'tooLarge' | 'crowded') => ({
    name: `${name}#1#c`,
    haplotype: `${name}#1`,
    bp: 10,
    fragmentBp: 10,
    status,
    requestedAs: name,
  })
  const abridged = {
    walks: [walk('A', 'tooLarge'), walk('B', 'crowded'), walk('C', 'crowded')],
    haplotypes: 5,
    requested: ['A', 'B', 'C'],
    advice: { fitsBp: 12_345, zoomHelps: true },
  }
  expect(missedText(abridged, 'plugin')).toBe(
    'A is too large to read in full here, so it stays length only. Zoom in to about 12 kb to read it. B and C stay length only to make room for the haplotypes read in full. Read fewer haplotypes in full to read them.',
  )
  expect(missedErrorText(abridged)).toBe(
    'A is too large to read in full here, so it stays length only. Use a smaller region. B and C stay length only to make room for the haplotypes read in full. Read fewer haplotypes in full.',
  )
  expect(missedText({ ...abridged, requested: 'all' }, 'plugin')).toBe(
    'Not every haplotype can be read in full here: 3 of 5 stay length only. Zoom in to about 12 kb to read the one too large here.',
  )
})

test('advice keeps to a node limit that a try of the read was over', async () => {
  const limited = await hollowOf({ unabridged: 'all', nodeLimit: 7 })
  expect(missedWalks(limited).length).toBeGreaterThan(0)
  expect(limited.advice?.fitsBp).toBeLessThan(OWN_ENDS.end - OWN_ENDS.start)
})

test('a name that matches the reference alone is not unmatched, and a cap that is not a number is no cap', async () => {
  expect((await hollowOf({ unabridged: ['R', 'Nope'] })).unmatched).toEqual([
    'Nope',
  ])
  const uncapped = await hollowOf({ unabridged: 'auto' })
  const notANumber = await hollowOf({
    unabridged: 'auto',
    unabridgedStepBudget: Number.NaN,
  })
  expect(notANumber.walks).toEqual(uncapped.walks)
})

test('a hover in print says not read, with no action to offer', () => {
  for (const status of ['loadable', 'crowded', 'tooLarge', 'failed'] as const) {
    expect(hollowHoverText('IAI39#1', 11, status, 'print')).toBe(
      'IAI39#1: 11 bp here, not read',
    )
  }
})

test('the advice for one walk and for a region too large is worded by app, as the missed advice is', () => {
  const zoom = { fitsBp: 12_345, zoomHelps: true }
  const fewer = { fitsBp: 500, zoomHelps: false }
  expect(tooLargeAdviceText(zoom, 'plugin')).toBe(
    'Zoom in to about 12 kb to read it.',
  )
  expect(tooLargeAdviceText(zoom, 'panbandage')).toBe(
    'Open a region of about 12 kb or smaller to read it.',
  )
  expect(tooLargeAdviceText(fewer, 'panbandage')).toBe(
    'Show fewer haplotypes to read it.',
  )
  expect(tooLargeAdviceText(fewer, 'pantubemap')).toBe(
    'No smaller region would fit.',
  )
  expect(regionTooLargeText(zoom, 'plugin')).toBe(
    'Zoom in to about 12 kb to see the graph.',
  )
  expect(regionTooLargeText(zoom, 'pantubemap')).toBe(
    'Open a region of about 12 kb or smaller to see the graph.',
  )
  expect(regionTooLargeText(fewer, 'panbandage')).toBe(
    'Show fewer haplotypes to see the graph.',
  )
})

test('the asked-for list has an entry for all, and removing it reads as many as fit', () => {
  expect(ALL_ASKED_TEXT).toBe('every haplotype')
  expect(REMOVE_ALL_ASKED_TEXT).toBe('Read as many haplotypes in full as fit')
})

test('a walk too large has advice of its own, asked for or not, and no other walk has', async () => {
  const { walks } = await hollowOf({ unabridged: ['Y'], stepBudget: 56 })
  const tooLarge = walks.filter(walk => walk.status === 'tooLarge')
  expect(tooLarge.length).toBeGreaterThan(0)
  for (const walk of walks) {
    expect(walk.advice === undefined).toBe(walk.status !== 'tooLarge')
  }
  for (const walk of tooLarge) {
    expect(walk.advice?.fitsBp).toBeGreaterThan(0)
  }
})

test('the key, mark, hover and details strings', () => {
  expect(LENGTH_ONLY_TEXT).toBe('length only')
  expect(LENGTH_ONLY_HEADER_TEXT).toBe('Length only')
  expect(hollowKeyText('app', 'loadable')).toBe(
    'length only: sequence not read yet',
  )
  expect(hollowKeyText('app', 'tooLarge')).toBe(
    'length only: too large to read here',
  )
  expect(hollowKeyText('app', 'failed')).toBe(
    'length only: sequence could not be read',
  )
  expect(hollowKeyText('print', 'tooLarge')).toBe(
    'length only: sequence not read',
  )
  expect(
    hollowCountText({ walks: manyHollow.slice(0, 3), haplotypes: 90 }),
  ).toBe('3 of 90 haplotypes')
  expect(hollowMarkText(106_000)).toBe('106 kb · length only')
  expect(offReferenceKeyText('GRCh38 chr6')).toBe(
    "sequence not on GRCh38 chr6's path",
  )
  expect(ONE_WIDTH_NOTE_TEXT).toBe(
    'one width: some haplotypes are length only here',
  )
  expect(hollowHoverText('IAI39#1', 11, 'loadable')).toBe(
    'IAI39#1: 11 bp here, not read yet',
  )
  expect(hollowHoverText('IAI39#1', 11, 'tooLarge')).toBe(
    'IAI39#1: 11 bp here, too large to read in this region',
  )
  expect(hollowHoverText('IAI39#1', 11, 'failed')).toBe(
    'IAI39#1: 11 bp here, sequence could not be read',
  )
  expect(hollowHoverText('IAI39#1', 11, 'crowded')).toBe(
    'IAI39#1: 11 bp here, not read, to make room for the others',
  )
  expect(hollowHoverActionText('IAI39#1', 'panbandage')).toBe(
    'Click for details and Load IAI39#1 in full',
  )
  expect(hollowHoverActionText('IAI39#1', 'plugin')).toBe(
    'Right-click to load IAI39#1 in full',
  )
  expect(hollowDetailsTitleText('IAI39#1', 1500, 'loadable')).toBe(
    'IAI39#1: 1.5 kb not read yet',
  )
  expect(hollowDetailsTitleText('IAI39#1', 1500, 'tooLarge')).toBe(
    'IAI39#1: 1.5 kb too large to read in this region',
  )
  expect(hollowDetailsTitleText('IAI39#1', 1500, 'failed')).toBe(
    'IAI39#1: 1.5 kb could not be read',
  )
  expect(hollowDetailsTitleText('IAI39#1', 1500, 'crowded')).toBe(
    'IAI39#1: 1.5 kb not read, to make room for the others',
  )
  expect(hollowDetailsBodyText('loadable')).toBe(
    'Only the length of this stretch has been read so far.',
  )
  expect(hollowDetailsBodyText('crowded')).toBe(
    'Only the length of this stretch was read, to make room for the haplotypes read in full. Read alone, this haplotype may fit here.',
  )
  expect(hollowDetailsBodyText('tooLarge')).toBe(
    'Only the length of this stretch was read: it is too large to read in this region.',
  )
  expect(hollowDetailsBodyText('failed')).toBe(
    'Only the length of this stretch is drawn: its sequence could not be read.',
  )
})

test("a haplotype's total names no stretch, since it sums the read with its context, where a stretch's text gives one stretch", () => {
  expect(hollowTotalText(105_814, 'loadable')).toBe('106 kb not read yet')
  expect(hollowTotalText(105_814, 'crowded')).toBe(
    '106 kb not read, to make room for the others',
  )
  expect(hollowTotalText(105_814, 'tooLarge')).toBe(
    '106 kb not read: too large to read here',
  )
  expect(hollowTotalText(105_814, 'failed')).toBe(
    '106 kb not read: its sequence could not be read',
  )
  expect(hollowTotalText(105_814, 'loadable', 'print')).toBe('106 kb not read')
  expect(crowdedHereText('IAI39#1')).toBe(
    'IAI39#1 was not read here, to make room for the others',
  )
  expect(CROWDED_ADVICE_TEXT).toBe('Read fewer haplotypes in full to read it.')
})

test('bpReadout reads bp, kb and Mb', () => {
  expect(bpReadout(1)).toBe('1 bp')
  expect(bpReadout(999)).toBe('999 bp')
  expect(bpReadout(1000)).toBe('1.0 kb')
  expect(bpReadout(9_949)).toBe('9.9 kb')
  expect(bpReadout(106_400)).toBe('106 kb')
  expect(bpReadout(2_100_000)).toBe('2.1 Mb')
})

test('the action and asked-for list strings', () => {
  expect(loadInFullText('IAI39#1')).toBe('Load IAI39#1 in full')
  expect(loadAllInFullText(4)).toBe('Load all 4 in full')
  expect(loadingText('IAI39#1')).toBe('Loading IAI39#1…')
  expect(tooLargeHereText('IAI39#1')).toBe('IAI39#1 is too large to read here')
  expect(sequenceUnreadText('IAI39#1')).toBe(
    "IAI39#1's sequence could not be read",
  )
  expect(unreadErrorText(new Error('network down'))).toBe('network down')
  expect(unreadErrorText('timed out')).toBe('timed out')
  expect(unreadErrorText(undefined)).toBe('')
  expect(loadedInFullText('IAI39#1')).toBe('Loaded IAI39#1 in full')
  expect(loadedInFullText('IAI39#1', 1)).toBe(
    'Loaded IAI39#1 in full. To make room, 1 other haplotype is length only now',
  )
  expect(loadedInFullText('IAI39#1', 3)).toBe(
    'Loaded IAI39#1 in full. To make room, 3 other haplotypes are length only now',
  )
  expect(notReadYetText(11)).toBe('11 bp not read yet')
  expect(ALWAYS_IN_FULL_TEXT).toBe('Always read in full:')
  expect(askedForText('IAI39#1')).toBe('IAI39#1')
  expect(askedForText('IAI39#1', 'tooLarge')).toBe('IAI39#1 (too large here)')
  expect(askedForText('IAI39#1', 'failed')).toBe('IAI39#1 (could not be read)')
  expect(askedForText('IAI39#1', 'crowded')).toBe(
    'IAI39#1 (no room beside the others)',
  )
  expect(removeAskedText('IAI39#1')).toBe('Show IAI39#1 as length only again')
})

const missedOf = (
  names: string[],
  zoomHelps = true,
  all = false,
  status: 'tooLarge' | 'failed' = 'tooLarge',
): Pick<AbridgedCut, 'walks' | 'haplotypes' | 'requested' | 'advice'> => ({
  haplotypes: 90,
  requested: all ? 'all' : names,
  walks: names.map(name => ({
    name: `${name}#c`,
    haplotype: name,
    bp: 10,
    fragmentBp: 10,
    status,
    requestedAs: name,
  })),
  ...(status === 'tooLarge' ? { advice: { fitsBp: 23_456, zoomHelps } } : {}),
})

test('the missed notices name one, two or three walks, or the first and how many others, and advise in each app', () => {
  expect(missedText(missedOf(['W']), 'panbandage')).toBe(
    'W is too large to read in full here, so it stays length only. Open a region of about 23 kb or smaller to read it.',
  )
  expect(missedText(missedOf(['W', 'V']), 'pantubemap')).toBe(
    'W and V are too large to read in full here together, so they stay length only. Open a region of about 23 kb or smaller to read them.',
  )
  expect(missedText(missedOf(['W', 'V', 'U']), 'plugin')).toBe(
    'W, V and U are too large to read in full here together, so they stay length only. Zoom in to about 23 kb to read them.',
  )
  expect(
    missedText(missedOf(['W', 'V', 'U', 'T'], false), 'panbandage', name =>
      name.toLowerCase(),
    ),
  ).toBe(
    'w and 3 others are too large to read in full here together, so they stay length only. Show fewer haplotypes to read them.',
  )
  expect(missedText(missedOf(['W'], false), 'pantubemap')).toBe(
    'W is too large to read in full here, so it stays length only. No smaller region would fit.',
  )
  expect(missedText(missedOf(['W#1', 'V#1'], true, true), 'plugin')).toBe(
    'Not every haplotype can be read in full here: 2 of 90 stay length only. Zoom in to about 23 kb to read them.',
  )
  expect(
    missedText({ haplotypes: 2, requested: [], walks: [] }, 'plugin'),
  ).toBe(undefined)
  expect(missedErrorText(missedOf(['W', 'V']))).toBe(
    'W and V are too large to read in full here together, so they stay length only. Use a smaller region.',
  )
  expect(missedErrorText(missedOf(['W'], false))).toBe(
    'W is too large to read in full here, so it stays length only. Show fewer haplotypes.',
  )
})

test('the missed notice lists the names in the order asked, and each of overlapping names', () => {
  expect(
    missedText(
      { ...missedOf(['W', 'V']), requested: ['V', 'W'] },
      'panbandage',
    ),
  ).toBe(
    'V and W are too large to read in full here together, so they stay length only. Open a region of about 23 kb or smaller to read them.',
  )
  expect(
    missedErrorText({ ...missedOf(['W', 'V']), requested: ['V', 'W'] }),
  ).toBe(
    'V and W are too large to read in full here together, so they stay length only. Use a smaller region.',
  )
  expect(
    missedText({ ...missedOf(['A#1']), requested: ['A#1', 'A'] }, 'panbandage'),
  ).toBe(
    'A#1 and A are too large to read in full here together, so they stay length only. Open a region of about 23 kb or smaller to read them.',
  )
})

test('a missed walk whose sequence could not be read says so with the error, apart from those too large, and with no region advice', () => {
  const down = new Error('network down')
  const unread = missedOf(['W#1', 'V#1', 'U#1'], true, false, 'failed')
  const withError = {
    ...unread,
    walks: unread.walks.map(walk =>
      walk.haplotype === 'V#1' ? { ...walk, error: down } : walk,
    ),
  }
  expect(missedText(withError, 'panbandage')).toBe(
    'The sequence of W#1, V#1 and U#1 could not be read (network down), so they stay length only.',
  )
  expect(missedErrorText(withError)).toBe(
    'The sequence of W#1, V#1 and U#1 could not be read (network down), so they stay length only.',
  )
  const both = {
    ...withError,
    requested: ['T#1', 'V#1'],
    advice: { fitsBp: 23_456, zoomHelps: true },
    walks: [
      {
        name: 'T#1#c',
        haplotype: 'T#1',
        bp: 10,
        fragmentBp: 10,
        status: 'tooLarge' as const,
        requestedAs: 'T#1',
      },
      {
        name: 'V#1#c',
        haplotype: 'V#1',
        bp: 10,
        fragmentBp: 10,
        status: 'failed' as const,
        requestedAs: 'V#1',
        error: down,
      },
    ],
  }
  expect(missedText(both, 'plugin')).toBe(
    "T#1 is too large to read in full here, so it stays length only. Zoom in to about 23 kb to read it. V#1's sequence could not be read (network down), so it stays length only.",
  )
})

test('the printed message and note list what stayed length only, with no yet', () => {
  expect(hollowMessageText(hollowOfMany, 'chr6:1-2,000')).toBe(
    [
      '7 of 90 haplotypes are drawn as length only over chr6:1-2,000: the sequence there was not read, to keep the cut small.',
      '- A#1: 1.0 kb',
      '- B#1: 2.0 kb',
      '- C#1: 3.0 kb',
      '- D#1: 4.0 kb',
      '- E#1: 5.0 kb',
      '- and 2 more',
      'unabridged = c("A#1") reads the ones you name; unabridged = TRUE reads every one and can be slow.',
    ].join('\n'),
  )
  expect(hollowNoteText(hollowOfMany)).toBe(
    'note: 7 of 90 haplotypes are drawn as length only (A#1 and 6 others). --unabridged A#1 reads the ones you name.',
  )
  expect(
    hollowNoteText({ ...hollowOfMany, walks: hollowOfMany.walks.slice(0, 1) }),
  ).toBe(
    'note: 1 of 90 haplotypes is drawn as length only (A#1). --unabridged A#1 reads the ones you name.',
  )
})

test('the docs first mention', () => {
  expect(docsFirstMentionText('IAI39#1')).toBe(
    'Where haplotypes carry long extra sequence, such as a repeat array, a region can be too large to read whole. The viewer reads as many haplotypes in full as it can and draws the rest of that sequence as hollow marks that show only its length. Load IAI39#1 in full reads one.',
  )
})

test('hollowHaplotypes sums each haplotype’s walks and loads it only where every walk loads', () => {
  const walks: AbridgedWalk[] = [
    {
      name: 'A#1#c1',
      bp: 10,
      fragmentBp: 10,
      haplotype: 'A#1',
      status: 'loadable',
    },
    {
      name: 'A#1#c2',
      bp: 5,
      fragmentBp: 5,
      haplotype: 'A#1',
      status: 'failed',
    },
    {
      name: 'B#2#c1',
      bp: 7,
      fragmentBp: 7,
      haplotype: 'B#2',
      status: 'failed',
    },
  ]
  expect(hollowByHaplotype({ walks })).toEqual([
    {
      haplotype: 'A#1',
      bp: 15,
      status: 'tooLarge',
      walks: [walks[0], walks[1]],
    },
    { haplotype: 'B#2', bp: 7, status: 'failed', walks: [walks[2]] },
  ])
})

test("fragmentBp is the hollow bp on a walk's fragments, 0 for a walk hollow only on a departure; the tables agree, and a runs read has all of it on its runs", async () => {
  const { cut, tables } = await cutOf('ownends.R', 'R#0#c', OWN_ENDS, {
    context: 0,
    unabridged: 'none',
  })
  const byName = (walks: { name: string; bp: number; fragmentBp: number }[]) =>
    Object.fromEntries(
      walks.map(walk => [walk.name, [walk.bp, walk.fragmentBp]]),
    )
  expect(byName(hollowWalks(cut.abridged))).toEqual({
    'S#1#c': [70_010, 70_010],
    'V#1#c': [20, 0],
    'X#1#c': [30, 30],
    'Y#1#c': [40, 40],
    'Z#1#c': [10, 10],
  })
  expect(byName(abridgedWalks(tables))).toEqual(
    byName(hollowWalks(cut.abridged)),
  )
  const runs = await open('ownends.R').getRunsForRange(
    'R#0#c',
    OWN_ENDS.start,
    OWN_ENDS.end,
    { context: 0, unabridged: 'none' },
  )
  expect(hollowWalks(runs.abridged).length).toBeGreaterThan(0)
  for (const walk of hollowWalks(runs.abridged)) {
    expect(walk.fragmentBp).toBe(walk.bp)
  }
})

test('a cut whose nodes with no walk in full are surely over unabridgedNodeLimit, before the marks of its hollow walks, reads none in full on its first try', async () => {
  const overflows = vi.spyOn(InFullChoice.prototype, 'overflowed')
  const window = { start: 0, end: 20 }
  const none = await cutOf('abridged.R', 'R#0#chr', window, {
    context: 0,
    unabridged: 'none',
  })
  overflows.mockClear()
  const { cut } = await cutOf('abridged.R', 'R#0#chr', window, {
    context: 0,
    unabridged: 'auto',
    unabridgedNodeLimit: [...none.cut.kept].filter(id => id >= 0).length - 1,
  })
  expect(overflows).not.toHaveBeenCalled()
  expect(fullOf(cut.abridged)).toEqual([])
  expect(cut.kept).toEqual(none.cut.kept)
  overflows.mockRestore()
})

// sortsfirst.R over 0-100 keeps 6 nodes and placeholders with no walk in
// full, 2 of them the marks of its two hollow walks, and 5 with both in full
test('a cut over unabridgedNodeLimit only by the marks of its hollow walks reads them in full where they fit, and calls none too large', async () => {
  const sortsFirst = async (opts: WalkCutOptions) =>
    (
      await cutOf(
        'sortsfirst.R',
        'R#0#c',
        { start: 0, end: 100 },
        {
          context: 0,
          ...opts,
        },
      )
    ).cut
  const none = await sortsFirst({ unabridged: 'none' })
  const all = await sortsFirst({ unabridged: 'all' })
  expect([none.kept.size, all.kept.size]).toEqual([6, 5])
  const { abridged, kept } = await sortsFirst({
    unabridged: 'auto',
    unabridgedNodeLimit: all.kept.size,
  })
  expect(kept.size).toBe(all.kept.size)
  expect(abridged.walks.map(walk => walk.status)).toEqual(['full', 'full'])
})

test('auto calls no walk loadable that unabridgedNodeLimit refuses where the walk is named, where the nodes of the cut with no walk in full are over it', async () => {
  const statusesAt = async (unabridgedNodeLimit: number) => {
    const auto = await hollowOf({ unabridged: 'auto', unabridgedNodeLimit })
    return Promise.all(
      hollowWalks(auto).map(async walk => {
        const named = await hollowOf({
          unabridged: { only: [walk.haplotype] },
          unabridgedNodeLimit,
        })
        return [walk.status, missedWalks(named).length === 0]
      }),
    )
  }
  const none = await cutOf('ownends.R', 'R#0#c', OWN_ENDS, {
    context: 0,
    unabridged: 'none',
  })
  const over = await statusesAt(
    [...none.cut.kept].filter(id => id >= 0).length - 1,
  )
  expect(over.length).toBeGreaterThan(0)
  expect(over).toEqual(over.map(() => ['tooLarge', false]))
})

// repeat.R over 0-6000 keeps 8 nodes and placeholders with no walk in full.
// Y#1 steps 5 nodes 20 times over and read alone keeps 12; Z#1 steps 40
// nodes once and read alone keeps 47
const REPEAT = { start: 0, end: 6000 }

const repeatOf = async (opts: WalkCutOptions) => {
  const { cut } = await cutOf('repeat.R', 'R#0#c', REPEAT, {
    context: 0,
    unabridgedNodeLimit: 20,
    ...opts,
  })
  return {
    kept: cut.kept.size,
    walks: cut.abridged.walks.map(({ haplotype, status, advice }) => ({
      haplotype,
      status,
      advice,
    })),
  }
}

test('a hollow walk is too large under a node limit only where a try read it over the limit, so a walk whose steps keep few nodes offers its load', async () => {
  expect(await repeatOf({ unabridged: 'none' })).toEqual({
    kept: 8,
    walks: [
      { haplotype: 'Y#1', status: 'loadable', advice: undefined },
      { haplotype: 'Z#1', status: 'loadable', advice: undefined },
    ],
  })
  expect(await repeatOf({ unabridged: { only: ['Y#1'] } })).toEqual({
    kept: 12,
    walks: [
      { haplotype: 'Z#1', status: 'loadable', advice: undefined },
      { haplotype: 'Y#1', status: 'full', advice: undefined },
    ],
  })
})

test('a walk a try read beside the walks the read took, over the node limit by more than those walks add, is too large', async () => {
  expect(await repeatOf({ unabridged: ['Y#1'] })).toEqual({
    kept: 12,
    walks: [
      {
        haplotype: 'Z#1',
        status: 'tooLarge',
        advice: { fitsBp: 2553, zoomHelps: true },
      },
      { haplotype: 'Y#1', status: 'full', advice: undefined },
    ],
  })
})

test('a walk a try read alone over the node limit is too large, under auto as where it is named', async () => {
  const tooLarge = {
    haplotype: 'Z#1',
    status: 'tooLarge',
    advice: { fitsBp: 1730, zoomHelps: true },
  }
  const loadable = { haplotype: 'Y#1', status: 'loadable', advice: undefined }
  expect(await repeatOf({ unabridged: 'auto' })).toEqual({
    kept: 8,
    walks: [loadable, tooLarge],
  })
  expect(await repeatOf({ unabridged: { only: ['Z#1'] } })).toEqual({
    kept: 8,
    walks: [loadable, tooLarge],
  })
})

test("a walk's own advice is never narrower than the advice for the walks missed together", async () => {
  let compared = 0
  for (const [name, limits] of [
    ['ownends.R', [5]],
    ['dense.R', [5, 12, 40]],
  ] as const) {
    for (const unabridgedNodeLimit of limits) {
      const { cut } = await cutOf(
        name,
        'R#0#c',
        { start: 0, end: 30 },
        { context: 0, unabridged: 'all', unabridgedNodeLimit },
      )
      const together = cut.abridged.advice
      expect(together).toBeDefined()
      for (const walk of missedWalks(cut.abridged).filter(
        missed => missed.status === 'tooLarge',
      )) {
        compared += 1
        expect(walk.advice?.fitsBp ?? 0).toBeGreaterThanOrEqual(
          together?.fitsBp ?? Infinity,
        )
      }
    }
  }
  expect(compared).toBeGreaterThan(0)
})
