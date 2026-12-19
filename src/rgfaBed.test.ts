import {
  MOVED_TAG,
  anchoredCut,
  landsOutside,
  closingLinks,
  closingSpans,
  formatSubgraph,
  parseLinkLine,
  parseSegmentLine,
  parseSegmentRow,
  segmentSamples,
} from './rgfaBed.ts'

import type { RgfaLink, RgfaSegment } from './rgfaBed.ts'

// A five-column row is what `gfatools gfa2bed -m` writes for an rGFA. There is
// no tag column at all, which is the backward-compatible case.
const RGFA_SEG = 'K12#1#chr\t100\t150\ts1\t0'

// A six-column row is what a path walk or a level-of-detail tier writes. The
// sixth column is a space-separated GFA tag list.
const TAGGED_SEG =
  'GRCh38#0#chr1\t103611080\t103732636\ts10472\t1\t' +
  'ct:Z:bubble cn:i:95 cw:i:269401 cs:i:26889 cl:i:316616 cv:i:1'

function subgraphOf(segments: RgfaSegment[], links: RgfaLink[] = []) {
  return formatSubgraph(
    new Map(segments.map(s => [s.id, s])),
    new Map(links.map((l, i) => [String(i), l])),
  )
}

test('an rGFA row has no tags and synthesizes the S-line it always did', () => {
  const segment = parseSegmentLine(RGFA_SEG)
  expect(segment.tags).toBe('')
  expect(subgraphOf([segment])).toBe(
    ['H\tVN:Z:1.0', 'S\ts1\t*\tLN:i:50\tSN:Z:K12#1#chr\tSO:i:100\tSR:i:0'].join(
      '\n',
    ),
  )
})

// The hops' tabix queries run together and fill the map in arrival order
test('segments at one position come out in the same order whichever arrived first', () => {
  const at = (id: string) => parseSegmentLine(`K12#1#chr\t100\t100\t${id}\t1`)
  expect(subgraphOf([at('s2'), at('s1')])).toBe(
    subgraphOf([at('s1'), at('s2')]),
  )
})

test('a tag column reaches the S-line as tab-separated GFA tags', () => {
  const segment = parseSegmentLine(TAGGED_SEG)
  expect(segment.tags).toBe(
    'ct:Z:bubble cn:i:95 cw:i:269401 cs:i:26889 cl:i:316616 cv:i:1',
  )
  expect(subgraphOf([segment])).toBe(
    [
      'H\tVN:Z:1.0',
      'S\ts10472\t*\tLN:i:121556\tSN:Z:GRCh38#0#chr1\tSO:i:103611080\tSR:i:1' +
        '\tct:Z:bubble\tcn:i:95\tcw:i:269401\tcs:i:26889\tcl:i:316616\tcv:i:1',
    ].join('\n'),
  )
})

// A segment can enter a subgraph only through a link row, when the region
// covers one endpoint and its neighbour sits elsewhere, so the endpoint records
// carry tags too or a tier node reached that way would lose its summary.
test('link rows carry each endpoint tags', () => {
  const link = parseLinkLine(
    [
      'GRCh38#0#chr1',
      '0',
      '10',
      's1+',
      's2+',
      'GRCh38#0#chr1',
      '0',
      '10',
      '0',
      'GRCh38#0#chr1',
      '10',
      '20',
      '1',
      'ct:Z:backbone',
      'ct:Z:bubble cl:i:104730',
    ].join('\t'),
  )
  expect(link.sourceSegment.tags).toBe('ct:Z:backbone')
  expect(link.targetSegment.tags).toBe('ct:Z:bubble cl:i:104730')
  expect(subgraphOf([link.sourceSegment, link.targetSegment], [link])).toBe(
    [
      'H\tVN:Z:1.0',
      'S\ts1\t*\tLN:i:10\tSN:Z:GRCh38#0#chr1\tSO:i:0\tSR:i:0\tct:Z:backbone',
      'S\ts2\t*\tLN:i:10\tSN:Z:GRCh38#0#chr1\tSO:i:10\tSR:i:1\tct:Z:bubble\tcl:i:104730',
      'L\ts1\t+\ts2\t+\t0M',
    ].join('\n'),
  )
})

// An older six-column file from build_pggb_tabix.sh wrote a bare comma list
// rather than a tag. It must not be emitted as a malformed GFA tag.
test('a link row with no tag columns parses as untagged', () => {
  const link = parseLinkLine('c\t0\t10\ts1+\ts2+\tc\t0\t10\t0\tc\t10\t20\t1')
  expect(link.sourceSegment.tags).toBe('')
  expect(link.targetSegment.tags).toBe('')
})

// build_pggb_tabix.sh wrote a bare comma list in column 6 before the tag column
// existed. Those files are still hosted, and a bare list is not a GFA tag.
test('a legacy bare sample list is dropped rather than emitted as a tag', () => {
  const segment = parseSegmentLine('c\t0\t10\ts1\t1\tK12,Sakai,CFT073')
  expect(segment.tags).toBe('K12,Sakai,CFT073')
  expect(subgraphOf([segment])).toBe(
    ['H\tVN:Z:1.0', 'S\ts1\t*\tLN:i:10\tSN:Z:c\tSO:i:0\tSR:i:1'].join('\n'),
  )
})

test('a valid tag beside a malformed one keeps only the valid one', () => {
  const segment = parseSegmentLine('c\t0\t10\ts1\t1\tgarbage SM:Z:HG002.1')
  expect(subgraphOf([segment])).toBe(
    [
      'H\tVN:Z:1.0',
      'S\ts1\t*\tLN:i:10\tSN:Z:c\tSO:i:0\tSR:i:1\tSM:Z:HG002.1',
    ].join('\n'),
  )
})

// gfa-to-tabix's tests/data/rgfa.gfa in the anchored layout: s1 and s2 on the
// reference chr1, and s3 a one-node bubble on b#1#c between them.
// `--max-component 0` moves s3's component, so its node row sits on b#1#c and
// only the links reach a window on chr1.
const tsv = (row: string) => row.split(' ').join('\t')
const RGFA_LINKS = [
  'chr1 0 13 s1+ s2+ chr1 0 8 0 chr1 8 13 0',
  'chr1 0 13 s1+ s3- chr1 0 8 0 b#1#c 100 103 1',
  'chr1 0 13 s3- s2+ b#1#c 100 103 1 chr1 8 13 0',
].map(row => parseLinkLine(tsv(row)))
const chr1 = { refName: 'chr1', start: 0, end: 13 }
const under = (rows: string[]) =>
  new Map(
    rows.map(row => {
      const { segment } = parseSegmentRow(tsv(row))
      return [segment.id, segment]
    }),
  )

test('a segment off the reference that only a link brought is marked moved', () => {
  const { segments } = anchoredCut(
    under(['chr1 0 8 s1 0 chr1 0 8', 'chr1 8 13 s2 0 chr1 8 13']),
    RGFA_LINKS,
    chr1,
  )
  expect(segments.get('s3')!.tags).toBe(MOVED_TAG)
  expect(segments.get('s1')!.tags).toBe('')
  expect(subgraphOf([segments.get('s3')!])).toContain('SR:i:1\tmv:i:1')
})

test('a bubble filed under the window is not marked moved', () => {
  const { segments } = anchoredCut(
    under([
      'chr1 0 13 s3 1 b#1#c 100 103',
      'chr1 0 8 s1 0 chr1 0 8',
      'chr1 8 13 s2 0 chr1 8 13',
    ]),
    RGFA_LINKS,
    chr1,
  )
  expect([...segments.values()].map(s => s.tags)).toEqual(['', '', ''])
})

// Backbone a link reaches past the window is rank 0, and stays unmarked
test('a backbone segment past the window is not marked moved', () => {
  const { segments } = anchoredCut(
    under(['chr1 0 8 s1 0 chr1 0 8']),
    RGFA_LINKS.slice(0, 1),
    { refName: 'chr1', start: 0, end: 8 },
  )
  expect(segments.get('s2')!.tags).toBe('')
})

// The hosted HPRC fold10000 tier at chr5:52-56 Mb, scaled down: s1 runs
// through the window and past it, and a 61 kb allele hangs from the backbone
// past its far end, yet is filed under s1's whole span. The cut keeps s1 and
// the flank s2 and drops the allele and what only it reached.
test('an allele hanging from the backbone past the window is dropped', () => {
  const links = [
    'c 0 75 s1+ s2+ c 0 75 0 c 75 77 0',
    'c 0 80 s2+ a1+ c 75 77 0 h#1#x 100 160 1',
    'c 0 80 a1+ a2+ h#1#x 100 160 1 h#1#x 160 170 1',
    'c 0 80 a2+ s3+ h#1#x 160 170 1 c 77 80 0',
    'c 0 80 s2+ s3+ c 75 77 0 c 77 80 0',
  ].map(row => parseLinkLine(tsv(row)))
  const cut = anchoredCut(
    under([
      'c 0 75 s1 0 c 0 75',
      'c 0 80 a1 1 h#1#x 100 160',
      'c 0 80 a2 1 h#1#x 160 170',
    ]),
    links,
    { refName: 'c', start: 20, end: 60 },
  )
  expect([...cut.segments.keys()].sort()).toEqual(['s1', 's2'])
  expect([...cut.links.keys()]).toEqual(['s1+s2+'])
})

// The tier at chr6:12-16 Mb, scaled down: a 25 kb allele at the far end of
// s1, a segment from 10.74 to 19.22 Mb, lands outside the window on s1 itself
test('an allele at the far end of a window segment is dropped', () => {
  const links = [
    'c 0 110 s1+ s2+ c 0 100 0 c 100 110 0',
    'c 0 110 s1+ b+ c 0 100 0 h#1#x 0 25 1',
    'c 0 110 b+ s2+ h#1#x 0 25 1 c 100 110 0',
  ].map(row => parseLinkLine(tsv(row)))
  const cut = anchoredCut(
    under(['c 0 100 s1 0 c 0 100', 'c 0 110 b 1 h#1#x 0 25']),
    links,
    { refName: 'c', start: 20, end: 60 },
  )
  expect([...cut.segments.keys()].sort()).toEqual(['s1', 's2'])
  expect([...cut.links.keys()]).toEqual(['s1+s2+'])
})

// An allele leaving at the window's edge and rejoining past it, as one in
// E. coli's paa window does, lands in the window and stays whole, with the
// backbone segment it rejoins
test('an allele landing in the window stays whole past it', () => {
  const links = [
    'c 0 100 s1+ s2+ c 0 40 0 c 40 70 0',
    'c 0 100 s1+ a+ c 0 40 0 h#1#x 0 5 1',
    'c 0 100 a+ s3+ h#1#x 0 5 1 c 70 90 0',
    'c 0 100 s2+ s3+ c 40 70 0 c 70 90 0',
  ].map(row => parseLinkLine(tsv(row)))
  const cut = anchoredCut(
    under(['c 0 40 s1 0 c 0 40', 'c 0 90 a 1 h#1#x 0 5']),
    links,
    { refName: 'c', start: 20, end: 40 },
  )
  expect([...cut.segments.keys()].sort()).toEqual(['a', 's1', 's2', 's3'])
  expect([...cut.links.keys()].sort()).toEqual([
    'a+s3+',
    's1+a+',
    's1+s2+',
    's2+s3+',
  ])
})

// An allele leaving before the window and rejoining after it, a 75 bp
// stretch in place of the 7 kb s324 in E. coli, spans the window and stays
test('an allele landing on both sides of the window stays', () => {
  const links = [
    'c 0 100 s1+ s2+ c 0 10 0 c 10 70 0',
    'c 0 100 s2+ s3+ c 10 70 0 c 70 90 0',
    'c 0 100 s1+ a+ c 0 10 0 h#1#x 0 5 1',
    'c 0 100 a+ s3+ h#1#x 0 5 1 c 70 90 0',
  ].map(row => parseLinkLine(tsv(row)))
  const cut = anchoredCut(
    under(['c 10 70 s2 0 c 10 70', 'c 0 90 a 1 h#1#x 0 5']),
    links,
    { refName: 'c', start: 20, end: 40 },
  )
  expect([...cut.segments.keys()].sort()).toEqual(['a', 's1', 's2', 's3'])
  expect(cut.links.size).toBe(4)
})

// A component --max-component left on its own coordinates comes with no
// links between its segments: mX and mY are stubs off s1, landing before and
// after the window, and stay as stubs rather than each being judged alone
test('the stubs of a moved component are not dropped as hanging outside the window', () => {
  const links = [
    'c 0 80 mX+ s1+ h#1#x 0 5 1 c 10 70 0',
    'c 0 80 s1+ mY+ c 10 70 0 h#1#x 50 55 1',
  ].map(row => parseLinkLine(tsv(row)))
  const cut = anchoredCut(under(['c 10 70 s1 0 c 10 70']), links, {
    refName: 'c',
    start: 20,
    end: 60,
  })
  expect([...cut.segments.keys()].sort()).toEqual(['mX', 'mY', 's1'])
  expect(cut.segments.get('mX')!.tags).toBe(MOVED_TAG)
  expect(cut.segments.get('mY')!.tags).toBe(MOVED_TAG)
  expect([...cut.links.keys()].sort()).toEqual(['mX+s1+', 's1+mY+'])
})

// landsOutside drops a backbone link between two places outside the window
// on one side, and keeps the step onto the flank, a jump over the window, a
// link landing in it or at its edge, and any link with an end off it
test('a backbone link between two places outside the window is dropped', () => {
  const window = { refName: 'c', start: 20, end: 60 }
  const outside = (row: string) => landsOutside(parseLinkLine(tsv(row)), window)
  expect(outside('c 60 99 s2+ s4+ c 60 90 0 c 95 99 0')).toBe(true)
  expect(outside('c 60 99 s2+ s3+ c 60 90 0 c 90 99 0')).toBe(false)
  expect(outside('c 0 99 s1+ s9+ c 0 10 0 c 90 99 0')).toBe(false)
  expect(outside('c 0 99 s1+ s9+ c 0 40 0 c 90 99 0')).toBe(false)
  expect(outside('c 0 99 s1+ s9+ c 0 60 0 c 90 99 0')).toBe(false)
  expect(outside('c 0 99 s2+ b+ c 60 90 0 h 0 5 1')).toBe(false)
  // strand picks the end: s1- leaves s1 from its start, 30, inside; s9- to
  // s1- is s1+ to s9+, which leaves s1 from its end, 90, outside
  expect(outside('c 0 99 s1- s9- c 30 90 0 c 95 99 0')).toBe(false)
  expect(outside('c 0 99 s9- s1- c 95 99 0 c 30 90 0')).toBe(true)
})

test('segmentSamples reads the samples off the tag column', () => {
  const segment = parseSegmentLine(
    'K12#1#chr\t1004477\t1004500\ts119690\t0\tSM:Z:K12.1,Sakai.1,NCTC86.1',
  )
  expect(segmentSamples(segment)).toEqual(['K12.1', 'Sakai.1', 'NCTC86.1'])
})

// Undefined, not [], so a lane can tell a graph that records no samples from a
// segment no path visits.
test('segmentSamples is undefined when the column says nothing', () => {
  expect(segmentSamples(parseSegmentLine(RGFA_SEG))).toBeUndefined()
  expect(segmentSamples(parseSegmentLine(TAGGED_SEG))).toBeUndefined()
})

// Same reason formatSegment checks the grammar: build_pggb_tabix.sh wrote a
// bare comma list here before the tag column existed, and reading it would
// invent a single sample named after the whole list.
test('segmentSamples drops a legacy bare sample list', () => {
  const segment = parseSegmentLine('c\t0\t10\ts1\t1\tK12,Sakai,CFT073')
  expect(segmentSamples(segment)).toBeUndefined()
})

test('segmentSamples finds the tag beside other tags', () => {
  const segment = parseSegmentLine(
    'c\t0\t10\ts1\t1\tct:Z:bubble SM:Z:HG002.1,HG002.2 cn:i:95',
  )
  expect(segmentSamples(segment)).toEqual(['HG002.1', 'HG002.2'])
})

// The C4 allele's shape on NA18948#2: one hop reached 352179 and 352180 from
// the left end and 352183 and 352184 from the right, with 352181 and 352182
// between them unreached.
const NA18948 = 'NA18948#2#CM101588.1'
const piece = (id: string, start: number, end: number): RgfaSegment => ({
  refName: NA18948,
  start,
  end,
  id,
  rank: 77,
  tags: '',
})
const reached = [
  piece('s352179', 32015241, 32036237),
  piece('s352180', 32036237, 32036352),
  piece('s352183', 32041508, 32047945),
  piece('s352184', 32047945, 32047979),
]

const C4_WINDOW = { refName: 'GRCh38#0#chr6', start: 31979972, end: 32049972 }

test('pieces of one stable sequence close as one span over the gap between them', () => {
  expect(closingSpans(reached, new Set(), C4_WINDOW)).toEqual([
    { refName: NA18948, start: 32015241, end: 32047979 },
  ])
})

test('a gap wider than the window splits the span, and read pieces that abut need nothing', () => {
  const narrow = { ...C4_WINDOW, end: C4_WINDOW.start + 1000 }
  expect(closingSpans(reached, new Set(), narrow)).toEqual([])
  expect(closingSpans(reached, new Set(['s352183']), narrow)).toEqual([
    { refName: NA18948, start: 32041508, end: 32047979 },
  ])
})

test('backbone past the window closes between abutting pieces only', () => {
  const backbone = (id: string, start: number, end: number): RgfaSegment => ({
    refName: C4_WINDOW.refName,
    start,
    end,
    id,
    rank: 0,
    tags: '',
  })
  const held = [
    backbone('s329760', 31932655, 31984683),
    backbone('s400000', 32049000, 32050100),
    backbone('s400001', 32050100, 32050200),
    backbone('s400005', 32060000, 32060100),
  ]
  expect(closingSpans(held, new Set(), C4_WINDOW)).toEqual([
    { refName: C4_WINDOW.refName, start: 32050100, end: 32050200 },
    { refName: C4_WINDOW.refName, start: 32060000, end: 32060100 },
  ])
})

test('a closing read keeps links between held segments and the pieces inside its span', () => {
  const held = new Map(reached.map(s => [s.id, s]))
  const link = (source: RgfaSegment, target: RgfaSegment): RgfaLink => ({
    source: source.id,
    sourceStrand: '+',
    target: target.id,
    targetStrand: '+',
    sourceSegment: source,
    targetSegment: target,
  })
  const s352181 = piece('s352181', 32036352, 32041501)
  const s352182 = piece('s352182', 32041501, 32041508)
  const elsewhere: RgfaSegment = {
    ...piece('s355491', 31985674, 31985801),
    refName: 'HG03688#1#JBHDTJ010000054.1',
  }
  const spans = closingSpans(reached, new Set(), C4_WINDOW)
  const found = [
    link(reached[1]!, s352181),
    link(s352181, s352182),
    link(s352182, reached[2]!),
    link(s352181, elsewhere),
  ]
  expect(closingLinks(found, held, spans).map(l => l.target)).toEqual([
    's352181',
    's352182',
    's352183',
  ])
})
