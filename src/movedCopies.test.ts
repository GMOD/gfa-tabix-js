import { gzipSync } from 'node:zlib'

import { LocalFile } from 'generic-filehandle2'

import { MovedCopiesFile, withoutMovedCopies } from './movedCopies.ts'
import { describeForm, structuralForms } from './structuralForms.ts'
import { WalkFile } from './walkFile.ts'

import type { MovedCopy } from './movedCopies.ts'
import type { Departure } from './walkDepartures.ts'

const data = (file: string) =>
  new URL(`../test_data/${file}`, import.meta.url).pathname

// Five haplotypes of a graph of 12 kb. GONE lacks 2,000-5,000. FAR skips it too
// and has as much of its own at 10,000, and TURN has it in its place, turned round
const walks = new WalkFile({ walksPath: data('moved.R.walks.gz') })

const LISTED: MovedCopy = {
  start: 2000,
  end: 5000,
  copies: [
    { start: 10_000, end: 10_000 },
    { start: 2000, end: 5000 },
  ],
  haplotypes: ['FAR#1', 'TURN#1'],
}
const LIST = `# graph:Z:ec8b08bcb2a3fced reference:Z:R
#chrom\tstart\tend\tstretch\tcopies\thaplotypes
c\t2000\t10000\t2000-5000\t10000-10000 2000-5000\tFAR#1 TURN#1
`

// as bgzip does it, which ends a file with an empty block
const bgzip = (text: string) =>
  new Uint8Array([...gzipSync(text), ...gzipSync('')])

const listOf = (bytes: Uint8Array) =>
  new MovedCopiesFile({
    file: { readFile: () => Promise.resolve(bytes) },
    walks,
  })

test('the list gives every line on a sequence, by either name of it', async () => {
  const list = listOf(
    bgzip(`${LIST}c\t11000\t12000\t11000-12000\t11000-12000\tGONE#1\n`),
  )
  const span = { start: 11_000, end: 12_000 }
  const both = [LISTED, { ...span, copies: [span], haplotypes: ['GONE#1'] }]
  expect(await list.getMovedCopies('c')).toEqual(both)
  expect(await list.getMovedCopies('R#0#c')).toEqual(both)
  await expect(list.getMovedCopies('d')).rejects.toThrow('no sequence "d"')
})

test('it is read once, and once more after a read that failed', async () => {
  const readFile = vi
    .fn<() => Promise<Uint8Array>>()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValue(bgzip(LIST))
  const list = new MovedCopiesFile({ file: { readFile }, walks })
  await expect(list.getMovedCopies('c')).rejects.toThrow('Failed to fetch')
  // one caller that gives up leaves the read to the others
  const gone = new AbortController()
  const given = list.getMovedCopies('c', { signal: gone.signal })
  const beside = list.getMovedCopies('c')
  gone.abort()
  await expect(given).rejects.toMatchObject({ name: 'AbortError' })
  expect(await beside).toEqual([LISTED])
  expect(await list.getMovedCopies('c')).toEqual([LISTED])
  expect(readFile).toHaveBeenCalledTimes(2)
})

test.each([
  [
    'made for another graph',
    ['c8b08bcb2a3fced', '0'],
    'is for graph e0 on R, and the walk file for graph ec8b08bcb2a3fced on R',
  ],
  [
    'that names no graph',
    ['graph:Z:ec8b08bcb2a3fced', ''],
    '(none named) on R',
  ],
  ['made for another reference', ['Z:R', 'Z:GONE'], 'on GONE, and'],
  ['that names no reference', ['reference:Z:R', ''], 'on (none named), and'],
  ['with another name for a sequence', ['\nc', '\nchrc'], 'no sequence "chrc"'],
  ['with a haplotype of no walk', ['FAR#1', 'FAR#2'], 'haplotype "FAR#2"'],
  ['with commas for spaces', ['1 T', '1,T'], 'haplotype "FAR#1,TURN#1"'],
  ['with a column too many', ['1 T', '1\tT'], 'haplotype "FAR#1\tTURN#1"'],
  ['with a column too few', ['\tFAR#1 TURN#1', ''], 'haplotype ""'],
  [
    'with a stretch turned round',
    ['2000-5000\t', '5000-2000\t'],
    '"5000-2000"',
  ],
  [
    'with a stretch of no length',
    ['2000-5000\t', '5000-5000\t'],
    '"5000-5000"',
  ],
  ['with a line turned round', ['2000\t10000', '10000\t2000'], '"10000-2000"'],
  ['with a copy turned round', [' 2000-5000', ' 5000-2000'], '"5000-2000"'],
  ['with a copy at no place', ['10000-10000', '.'], '"."'],
])('a list %s is refused as a whole', async (_, [what, by], why) => {
  expect(LIST).toContain(what)
  await expect(
    listOf(bgzip(LIST.replace(what!, by!))).getMovedCopies('c'),
  ).rejects.toMatchObject({
    name: 'MovedCopiesError',
    message: expect.stringContaining(why) as string,
  })
})

test.each([
  ['cut in a line', bgzip(LIST.slice(0, -8)), 'partway through a line'],
  ['cut where a block ends', gzipSync(LIST), 'is not a whole bgzip file'],
  [
    'that is a page of a web server',
    new TextEncoder().encode('<html>503</html>'),
    'is not a whole bgzip file',
  ],
  ['with nothing in it', new Uint8Array(), 'partway through a line'],
])('so is one %s', async (_, bytes, why) => {
  await expect(listOf(bytes).getMovedCopies('c')).rejects.toThrow(why)
})

test('the haplotypes the list names have no call, and the one it does not name keeps its loss', async () => {
  const window = { start: 1000, end: 11_500 }
  const all = await walks.getFormsForRange('c', window.start, window.end)
  const file = new LocalFile(data('moved.R.moved-copies.v1.bed.gz'))
  const list = new MovedCopiesFile({ file, walks })
  const said = (haplotypes: typeof all) => {
    const { forms, unplaced } = structuralForms(haplotypes, { window })
    return {
      forms: forms.map(f => [f.members.join(), describeForm(f)]),
      unplaced,
    }
  }
  expect(said(all).forms).toHaveLength(4)
  expect(said(withoutMovedCopies(all, await list.getMovedCopies('c')))).toEqual(
    {
      forms: [
        ['REF#1,REF#2', 'ref'],
        ['GONE#1', 'del 3kb'],
      ],
      unplaced: ['FAR#1', 'TURN#1'],
    },
  )
})

const change = (
  refStart: number,
  refEnd: number,
  altLength: number,
): Departure => ({
  refStart,
  refEnd,
  altLength,
  invertedBp: 0,
  repeatedBp: 0,
})

const listed = (
  start: number,
  end: number,
  copies: [number, number][],
): MovedCopy => ({
  start,
  end,
  copies: copies.map(([from, to]) => ({ start: from, end: to })),
  haplotypes: ['A#1'],
})

// Which of a haplotype's changes are no call
const uncalled = (
  copies: MovedCopy[],
  departures: Departure[],
  haplotype = 'A#1',
) => {
  const [h] = withoutMovedCopies(
    [{ haplotype, covered: [], departures }],
    copies,
  )
  return h!.departures.map(d => d.gap ?? false)
}

// HBG1 and HBG2: 4,920 bp skipped at chr11:5,249,062, and 4,933 of its own 27 bp
// past them
const HBG = listed(5_249_027, 5_253_982, [[5_254_009, 5_254_009]])
const skip = change(5_249_062, 5_253_982, 0)
const own = change(5_254_009, 5_254_009, 4933)

test('a haplotype the list names has no call where it skips the stretch, in one piece or in several, however short, and where its copy stands', () => {
  expect(uncalled([HBG], [skip, own])).toEqual([true, true])
  expect(uncalled([HBG], [change(5_250_000, 5_250_158, 0)])).toEqual([true])
  const parts = [
    change(5_249_062, 5_251_000, 0),
    change(5_251_000, 5_251_001, 1),
    change(5_251_001, 5_253_982, 0),
  ]
  expect(uncalled([HBG], [...parts, own])).toEqual([true, true, true, true])
})

test('one that is not named keeps its loss, whatever it has beside it', () => {
  expect(uncalled([HBG], [skip, own], 'B#1')).toEqual([false, false])
  expect(uncalled([], [skip, own])).toEqual([false, false])
})

test('one that is named keeps its other changes', () => {
  const others = [
    // 30 kb with the stretch in it, and losses that reach past an end of it
    change(5_230_000, 5_260_000, 0),
    change(5_249_026, 5_253_982, 0),
    change(5_249_062, 5_253_983, 0),
    // under 50 bp at the place of the copy, and as much as the copy beside it
    change(5_254_009, 5_254_009, 30),
    change(5_254_010, 5_254_010, 4933),
  ]
  expect(uncalled([HBG], others)).toEqual(others.map(() => false))
})

test('a copy can stand far on, in place of other reference, or in the place of the stretch', () => {
  // chr11:1,894,044: 21.7 kb, turned round 24 kb further on
  const far = listed(1_894_044, 1_915_719, [[1_939_667, 1_939_855]])
  const lost = change(1_894_044, 1_915_719, 1)
  const turned = change(1_939_667, 1_939_746, 24_026)
  expect(uncalled([far], [lost, turned])).toEqual([true, true])
  // chrX:104,024,400: "15 kb replaced by 13 kb", and the 13 kb are the 15 turned
  const [start, end] = [104_024_400, 104_039_759]
  expect(
    uncalled(
      [listed(start, end, [[start, end]])],
      [change(start, end, 13_059)],
    ),
  ).toEqual([true])
})
