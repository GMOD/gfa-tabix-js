import { readdirSync } from 'node:fs'

import { foldGraph, foldProblems, foldRuns } from '@jbrowse/graph-fold'

import { foldGraphInput, foldRunsInput } from './foldInput.ts'
import { WalkFile } from './walkFile.ts'
import { RunsRefusedError } from './walkRuns.ts'

import type { Branch } from '@jbrowse/graph-fold'

const DATA = new URL('../test_data/', import.meta.url).pathname

const FIXTURES = readdirSync(DATA)
  .filter(name => name.endsWith('.walks.gz'))
  .map(name => name.replace(/\.walks\.gz$/, ''))
  .sort()

const open = (name: string) =>
  new WalkFile({ walksPath: `${DATA}${name}.walks.gz` })

const LINES = ['seed1052', 'seed1066', 'seed1107', 'seed40139', 'seed60004']

const openLines = (seed: string) =>
  new WalkFile({
    walksPath: `${DATA}lines/${seed}.REF.walks.gz`,
    eventsPath: `${DATA}lines/${seed}.events.gz`,
  })

// What a branch says of the haplotypes, without the names of nodes, which runs
// lack
const facts = (branches: Branch[]) =>
  branches
    .map(b =>
      [
        b.form,
        b.kind,
        `del ${b.deletedBp}`,
        `ins ${b.insertedBp}`,
        `${b.refStart}-${b.refEnd}`,
        `haps ${b.haplotypes}`,
        b.open === true ? 'open' : '',
      ].join(' '),
    )
    .sort()

const messageOf = (make: () => unknown) => {
  try {
    make()
    return undefined
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

// Every fixture folded over windows of three widths, from a cut and from runs
async function foldEveryFixture() {
  const out = {
    folds: 0,
    branches: 0,
    open: 0,
    placeholders: 0,
    unreadEnds: 0,
    holes: 0,
    plainRefused: 0,
    differences: [] as string[],
    problems: [] as string[],
    unread: [] as string[],
    unexpected: [] as string[],
  }
  for (const name of FIXTURES) {
    const file = open(name)
    for (const refName of await file.getReferenceSequences()) {
      const length = await file.getSequenceLength(refName)
      for (const width of [length / 12, length / 3, length]) {
        const step = Math.max(5, Math.round(width))
        for (let start = 0; start < length; start += step) {
          const end = Math.min(length, start + step)
          const where = `${name} ${refName}:${start}-${end}`
          const read = (contained: boolean, unabridged: 'all' | 'none') => {
            const opts = { contained, context: 10, unabridged }
            return Promise.all([
              file.getGraphForRange(refName, start, end, opts),
              file.getRunsForRange(refName, start, end, opts),
            ]).catch((error: unknown) => {
              if (!(error instanceof RunsRefusedError)) {
                out.unexpected.push(`${where}: ${String(error)}`)
              }
              return undefined
            })
          }
          const plain = await read(false, 'all')
          if (plain) {
            const [ofCut, ofRuns] = [
              messageOf(() => foldGraphInput(plain[0])),
              messageOf(() => foldRunsInput(plain[1])),
            ]
            if (
              ofRuns?.includes('read the range with contained: true') === true
            ) {
              out.plainRefused++
            }
            if (ofCut !== ofRuns && ofCut?.includes('on one side') !== true) {
              out.unexpected.push(`${where}: ${ofCut} and ${ofRuns}`)
            }
          }
          const inFull = new Map<number, string>()
          for (const unabridged of ['all', 'none'] as const) {
            const reads = await read(true, unabridged)
            if (reads && reads[1].walks.names.length > 0) {
              const [cut, runs] = reads
              const refused = messageOf(() => foldGraphInput(cut))
              if (refused?.includes('on one side of the hole') === true) {
                out.holes++
              } else if (refused !== undefined) {
                out.unexpected.push(`${where}: ${refused}`)
              } else {
                const { nodes, tracks, options } = foldGraphInput(cut)
                const input = foldRunsInput(runs)
                out.unreadEnds += [
                  ...runs.walks.leadLoaded,
                  ...runs.walks.tailLoaded,
                ].filter(x => x === 0).length
                for (const threshold of [1, 5, 20]) {
                  const a = foldGraph(nodes, tracks, { ...options, threshold })
                  const b = foldRuns(input, { threshold })
                  out.folds++
                  out.branches += a.branches.length
                  out.open += a.branches.filter(x => x.open === true).length
                  out.placeholders +=
                    cut.tables.nodes.placeholders?.filter(p => p === 1)
                      .length ?? 0
                  for (const problem of foldProblems(
                    nodes,
                    tracks,
                    a,
                    options.ends,
                  )) {
                    out.problems.push(
                      `${where} ${unabridged} at ${threshold}: ${problem}`,
                    )
                  }
                  const [fromGraph, fromRuns] = [
                    facts(a.branches),
                    facts(b.branches),
                  ]
                  const all = inFull.get(threshold)
                  if (unabridged === 'all') {
                    inFull.set(threshold, fromGraph.join('\n'))
                  } else if (
                    all !== undefined &&
                    all !== fromGraph.join('\n')
                  ) {
                    out.unread.push(
                      `${where} at ${threshold}:\n in full ${all}\n unread  ${fromGraph.join('\n')}`,
                    )
                  }
                  if (
                    a.folded !== b.folded ||
                    a.haplotypes !== b.haplotypes ||
                    fromGraph.join('\n') !== fromRuns.join('\n')
                  ) {
                    out.differences.push(
                      `${where} ${unabridged} at ${threshold}: ${a.folded ? '' : a.reason} ${b.folded ? '' : b.reason}\n graph ${fromGraph.join('\n       ')}\n runs  ${fromRuns.join('\n       ')}`,
                    )
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  return out
}

describe('foldGraphInput and foldRunsInput', () => {
  // the sweep takes some 10 s alone, and far longer beside other work
  const SWEEP_MS = 120_000
  const swept = foldEveryFixture()

  it(
    'fold every fixture to the same branches',
    async () => {
      const { differences, problems, unexpected } = await swept
      expect(unexpected).toEqual([])
      expect(problems).toEqual([])
      expect(differences).toEqual([])
    },
    SWEEP_MS,
  )

  it(
    'fold walks left unread as they fold the same walks read in full',
    async () => {
      expect((await swept).unread).toEqual([])
    },
    SWEEP_MS,
  )

  it(
    'are compared over the cases a hand-made input gets wrong',
    async () => {
      const counts = await swept
      expect(counts.folds).toBeGreaterThan(0)
      expect(counts.open).toBeGreaterThan(0)
      expect(counts.placeholders).toBeGreaterThan(0)
      expect(counts.unreadEnds).toBeGreaterThan(0)
      expect(counts.holes).toBeGreaterThan(0)
      expect(counts.plainRefused).toBeGreaterThan(0)
    },
    SWEEP_MS,
  )

  it('leave a reference that passes a node twice for foldGraph to refuse', async () => {
    const file = open('contained.R')
    const [refName] = await file.getReferenceSequences()
    const length = await file.getSequenceLength(refName!)
    const cut = await file.getGraphForRange(refName!, 0, length, {
      contained: true,
    })
    const { nodes, tracks, options } = foldGraphInput(cut)
    const fold = foldGraph(nodes, tracks, { ...options, threshold: 5 })
    expect(fold.folded ? undefined : fold.reason).toContain('more than once')
  })

  it('give each walk its haplotype and its place on its contig', async () => {
    const file = open('attach.GRCh38')
    const [refName] = await file.getReferenceSequences()
    const length = await file.getSequenceLength(refName!)
    const cut = await file.getGraphForRange(refName!, 0, length, {
      contained: true,
    })
    const { tracks } = foldGraphInput(cut)
    expect(tracks.length).toBeGreaterThan(1)
    expect(tracks.map(t => t.indexOfFirstBase)).toEqual([
      ...cut.tables.walks.starts,
    ])
    expect(tracks.map(t => t.haplotype)).toEqual(
      tracks.map(t => t.name.split('#').slice(0, 2).join('#')),
    )
  })

  it('take a hole past the range for no deletion', async () => {
    const file = openLines('seed1052')
    const [refName] = await file.getReferenceSequences()
    // the hole is 6985-11985, and two walks cross it with 20 and 22 bp
    const opts = { contained: true }
    const cut = await file.getGraphForRange(refName!, 3000, 6900, opts)
    const input = foldRunsInput(
      await file.getRunsForRange(refName!, 3000, 6900, opts),
    )
    const { nodes, tracks, options } = foldGraphInput(cut)
    const atHole = (threshold: number) =>
      [
        foldGraph(nodes, tracks, { ...options, threshold }),
        foldRuns(input, { threshold }),
      ].map(fold =>
        fold.branches
          .filter(b => b.open === true && b.refStart === 6985)
          .map(b => [b.deletedBp, b.insertedBp]),
      )
    expect(atHole(1000)).toEqual([[], []])
    const inserted = [
      [0, 20],
      [0, 22],
    ]
    expect(atHole(20)).toEqual([inserted, inserted])
  })

  it('fold the runs of lines as those of the walk file, inside the range', async () => {
    let compared = 0
    for (const seed of LINES) {
      const file = openLines(seed)
      const [refName] = await file.getReferenceSequences()
      const length = await file.getSequenceLength(refName!)
      const step = Math.ceil(length / 8)
      for (let start = 0; start < length; start += step) {
        const end = Math.min(length, start + step)
        const opts = { contained: true, context: 1000, threshold: 1000 }
        const lines = foldRuns(
          foldRunsInput(
            await file.getLineRunsForRange(refName!, start, end, opts),
          ),
          { threshold: 1000 },
        )
        const walks = foldRuns(
          foldRunsInput(await file.getRunsForRange(refName!, start, end, opts)),
          { threshold: 1000 },
        )
        expect(lines.folded).toBe(walks.folded)
        // lines do not have the exact place of what the edge cuts
        const inside = (branches: Branch[]) =>
          facts(
            branches.filter(
              b =>
                b.open !== true &&
                b.form !== 'walk-end' &&
                b.refStart > start &&
                b.refEnd < end,
            ),
          )
        expect(inside(lines.branches)).toEqual(inside(walks.branches))
        compared += inside(walks.branches).length
      }
    }
    expect(compared).toBeGreaterThan(0)
  })
})
