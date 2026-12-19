import { TabixIndexedFile } from '@gmod/tabix'

import { GfaTabixFile } from './gfaTabixFile.ts'
import { WHOLE_BUBBLES_TAG } from './rgfaBed.ts'

const DATA = new URL('../test_data/', import.meta.url).pathname

function files(name: string) {
  const open = (path: string) =>
    new TabixIndexedFile({ path, tbiPath: `${path}.tbi` })
  return {
    segments: open(`${DATA}${name}.segs.bed.gz`),
    links: open(`${DATA}${name}.links.bed.gz`),
  }
}

const segmentIds = (gfa: string) =>
  gfa
    .split('\n')
    .filter(l => l.startsWith('S\t'))
    .map(l => l.split('\t')[1]!)

// The paa window of an E. coli rGFA, in the contig layout (`rgfa_ecoli`) and
// in gfa-to-tabix's anchored layout (`rgfa_ecoli_anchored`)
const window = { refName: 'K12#1#chr', start: 993236, end: 997574 }

test('a contig-layout cut reaches off-reference neighbours as it hops', async () => {
  const none = segmentIds(
    await new GfaTabixFile(files('rgfa_ecoli')).getGraphForRange(
      window.refName,
      window.start,
      window.end,
    ),
  )
  const one = segmentIds(
    await new GfaTabixFile(files('rgfa_ecoli')).getGraphForRange(
      window.refName,
      window.start,
      window.end,
      { hops: 1 },
    ),
  )
  expect(one).toEqual(expect.arrayContaining(none))
  expect(one.length).toBeGreaterThan(none.length)
})

test('an anchored cut holds whole without hops what a contig cut hops to', async () => {
  const walked = segmentIds(
    await new GfaTabixFile(files('rgfa_ecoli')).getGraphForRange(
      window.refName,
      window.start,
      window.end,
      { hops: 20 },
    ),
  )
  const anchored = await new GfaTabixFile(
    files('rgfa_ecoli_anchored'),
  ).getGraphForRange(window.refName, window.start, window.end)
  expect(segmentIds(anchored)).toEqual(expect.arrayContaining(walked))
  expect(
    await new GfaTabixFile(files('rgfa_ecoli_anchored')).getGraphForRange(
      window.refName,
      window.start,
      window.end,
      { hops: 3 },
    ),
  ).toBe(anchored)
})

// gfa-to-tabix's tests/data/rgfa.gfa indexed with `--max-component 0`, which
// leaves s3's one-node bubble on its own coordinates
test('an anchored cut marks the segments of a moved component', async () => {
  const gfa = await new GfaTabixFile(files('rgfa_moved')).getGraphForRange(
    'chr1',
    0,
    13,
  )
  expect(gfa.split('\n').filter(l => l.includes('mv:i:1'))).toEqual([
    'S\ts3\t*\tLN:i:3\tSN:Z:b#1#c\tSO:i:100\tSR:i:1\tmv:i:1',
  ])
  expect(gfa).toContain('L\ts1\t+\ts3\t-\t0M')
})

// A viewer folds an allele end no link meets as a dead end only where the
// cut says its bubbles are whole
test('an anchored cut says in its header that its bubbles are whole, and a contig cut does not', async () => {
  const header = async (prefix: string) =>
    (
      await new GfaTabixFile(files(prefix)).getGraphForRange(
        window.refName,
        window.start,
        window.end,
        { hops: 1 },
      )
    ).split('\n')[0]
  expect(await header('rgfa_ecoli_anchored')).toBe(
    `H\tVN:Z:1.0\t${WHOLE_BUBBLES_TAG}`,
  )
  expect(await header('rgfa_ecoli')).toBe('H\tVN:Z:1.0')
})

test('a cut is byte-identical across calls', async () => {
  const cut = () =>
    new GfaTabixFile(files('rgfa_ecoli')).getGraphForRange(
      window.refName,
      window.start,
      window.end,
      { hops: 1 },
    )
  expect(await cut()).toBe(await cut())
})

test('a cut refuses a range that is not finite before querying', async () => {
  await expect(
    new GfaTabixFile(files('rgfa_ecoli')).getGraphForRange(
      window.refName,
      window.start,
      Number.NaN,
    ),
  ).rejects.toThrow("is not a finite range to query the graph's index for")
})
