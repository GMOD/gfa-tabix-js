import { readFileSync, readdirSync } from 'node:fs'

import { BlobFile, LocalFile } from 'generic-filehandle2'

import { bgzf, readsOf } from './testing.ts'

const bgzfBytes = (text: string) => {
  const blocks = bgzf(text)
  const bytes = new Uint8Array(blocks.reduce((sum, b) => sum + b.length, 0))
  let at = 0
  for (const block of blocks) {
    bytes.set(block, at)
    at += block.length
  }
  return bytes
}
import { WalkContainer, WalkFormatError } from './walkContainer.ts'
import {
  EventsPairingError,
  fnv1a64,
  mergeEvents,
  parseEventsUnit,
} from './walkEvents.ts'
import { WalkFile } from './walkFile.ts'

import type { WalkEvent } from './walkEvents.ts'

const DATA = new URL('../test_data/events/', import.meta.url).pathname

// test_data/build.sh's events fixtures: each walk file beside its events
// file and the rows check-events.py computes from the walk file alone
const FIXTURES = readdirSync(DATA)
  .filter(file => file.endsWith('.walks.gz.events.json'))
  .map(file => file.slice(0, -'.events.json'.length))
  .sort()

interface Expected {
  header: string
  sequences: {
    refName: string
    length: number
    units: string[]
    cover: { start: number; end: number; haps: number[] }[]
    coarse: WalkEvent[]
    fine: WalkEvent[]
    all: WalkEvent[]
  }[]
}

const expectedOf = (walks: string) =>
  JSON.parse(readFileSync(`${DATA}${walks}.events.json`, 'utf8')) as Expected

const opened = (walks: string, events = walks) =>
  new WalkFile({
    walksPath: `${DATA}${walks}`,
    eventsPath: `${DATA}${events}.events.gz`,
  })

// An events file whose data reads are recorded, and its units by sequence
function recorded(walks: string) {
  const data = new LocalFile(`${DATA}${walks}.events.gz`)
  const idx = new LocalFile(`${DATA}${walks}.events.gz.idx`)
  const reads = readsOf(data)
  const file = new WalkFile({
    walksPath: `${DATA}${walks}`,
    eventsFilehandle: data,
    eventsIdxFilehandle: idx,
  })
  const units = (refName: string) =>
    new WalkContainer(
      new LocalFile(`${DATA}${walks}.events.gz`),
      new LocalFile(`${DATA}${walks}.events.gz.idx`),
      {},
      '#events',
    ).units(refName)
  return { file, reads, units }
}

const overlaps = (
  read: { position: number; length: number },
  unit: { offset: number; length: number },
) =>
  read.position < unit.offset + unit.length &&
  unit.offset < read.position + read.length

test('there are events fixtures, with a sequence that has no fine unit', () => {
  expect(FIXTURES.length).toBeGreaterThanOrEqual(10)
  expect(
    FIXTURES.flatMap(f => expectedOf(f).sequences).some(
      s => s.units.length === 1,
    ),
  ).toBe(true)
})

test.each(FIXTURES)(
  '%s: every row agrees with check-events.py, at both levels',
  async walks => {
    const expected = expectedOf(walks)
    const file = opened(walks)
    for (const { refName, length, cover, coarse, all } of expected.sequences) {
      expect(await file.getEvents(refName, { level: 'coarse' })).toEqual({
        length,
        cover,
        events: coarse,
      })
      expect(await file.getEvents(refName, { level: 'all' })).toEqual({
        length,
        cover,
        events: all,
      })
    }
  },
)

test.each(FIXTURES)(
  "%s: walks:Z: is the FNV-1a 64 of the walk file's directory",
  walks => {
    expect(expectedOf(walks).header).toBe(
      `#events\twalks:Z:${fnv1a64(readFileSync(`${DATA}${walks}.idx`))}`,
    )
  },
)

test('FNV-1a 64 of nothing and of "a"', () => {
  expect(fnv1a64(new Uint8Array())).toBe('cbf29ce484222325')
  expect(fnv1a64(new TextEncoder().encode('a'))).toBe('af63dc4c8601ec8c')
  expect(fnv1a64(new TextEncoder().encode('foobar'))).toBe('85944171f73967e8')
})

test('a WalkFile given no events file reads none and gives undefined', async () => {
  const file = new WalkFile({ walksPath: `${DATA}events.GRCh38.walks.gz` })
  expect(await file.getEvents('GRCh38#0#chr')).toBeUndefined()
})

test('an events file built from another walk file is refused', async () => {
  const file = opened('size.REF.walks.gz', 'sizewhole.REF.walks.gz')
  await expect(file.getEvents('REF#0#chr')).rejects.toThrow(EventsPairingError)
  await expect(file.getEvents('REF#0#chr')).rejects.toThrow(
    /walks:Z:0d1fe09feaf2d375, and the walk directory hashes to e57060bd8a9aa7b0/,
  )
})

// events-pair-a.gfa and -b.gfa swap two haplotypes' walks of one length:
// the walk directories are the same bytes, so the hash cannot tell them
// apart, as the format says
test('walks:Z: does not tell apart two walk files whose units keep their lengths', async () => {
  const swapped = opened('paira.REF.walks.gz', 'pairb.REF.walks.gz')
  const own = opened('paira.REF.walks.gz')
  const [a, b] = await Promise.all([
    own.getEvents('REF#0#chr', { level: 'all' }),
    swapped.getEvents('REF#0#chr', { level: 'all' }),
  ])
  expect(a?.events).not.toEqual(b?.events)
})

test('coarse reads the coarse unit alone; all adds the fine unit, once', async () => {
  const walks = 'events.GRCh38.walks.gz'
  const { file, reads, units } = recorded(walks)
  const [coarse, fine] = await units('GRCh38#0#chr')
  expect([coarse?.kind, fine?.kind]).toEqual(['coarse', 'fine'])
  await file.getEvents('GRCh38#0#chr', { level: 'coarse' })
  const unitReads = reads.filter(
    read => overlaps(read, coarse!) || overlaps(read, fine!),
  )
  expect(unitReads).toEqual([
    { position: coarse!.offset, length: coarse!.length },
  ])
  const before = reads.length
  await file.getEvents('GRCh38#0#chr', { level: 'coarse' })
  expect(reads.length).toBe(before)
  await file.getEvents('GRCh38#0#chr', { level: 'all' })
  expect(reads.slice(before)).toEqual([
    { position: fine!.offset, length: fine!.length },
  ])
  await file.getEvents('GRCh38#0#chr', { level: 'all' })
  expect(reads.length).toBe(before + 1)
})

test('a sequence with no fine unit reads the coarse unit alone at either level', async () => {
  const walks = 'tworef.REF.walks.gz'
  const { file, reads, units } = recorded(walks)
  const listed = await units('REF#0#chrB')
  expect(listed.map(unit => unit.kind)).toEqual(['coarse'])
  const all = await file.getEvents('REF#0#chrB', { level: 'all' })
  expect(all).toEqual(await file.getEvents('REF#0#chrB'))
  expect(all?.events).toEqual([])
  const unitReads = reads.filter(read => overlaps(read, listed[0]!))
  expect(unitReads).toEqual([
    { position: listed[0]!.offset, length: listed[0]!.length },
  ])
})

test('getEvents takes the contig as the reference sample names it', async () => {
  const file = opened('tworef.REF.walks.gz')
  expect(await file.getEvents('chrA')).toEqual(
    await file.getEvents('REF#0#chrA'),
  )
})

test('an events directory given as a walk directory is refused, and the other way round', async () => {
  const walks = `${DATA}events.GRCh38.walks.gz`
  await expect(
    new WalkFile({
      walksPath: `${walks}.events.gz`,
    }).getReferenceSequences(),
  ).rejects.toThrow("not a walk file's directory")
  await expect(
    new WalkFile({
      walksPath: walks,
      eventsPath: walks,
    }).getEvents('GRCh38#0#chr'),
  ).rejects.toThrow("not an events file's directory")
})

test('an events filehandle needs its directory', () => {
  expect(
    () =>
      // @ts-expect-error an eventsFilehandle needs an eventsIdxFilehandle
      new WalkFile({
        walksPath: `${DATA}events.GRCh38.walks.gz`,
        eventsFilehandle: new LocalFile(`${DATA}events.GRCh38.walks.gz`),
      }),
  ).toThrow(TypeError)
})

test('an events header line that does not match its directory is refused', async () => {
  const walks = `${DATA}events.GRCh38.walks.gz`
  const idx = readFileSync(`${walks}.events.gz.idx`, 'utf8')
  const file = new WalkFile({
    walksPath: walks,
    eventsPath: `${walks}.events.gz`,
    eventsIdxFilehandle: new BlobFile(
      new Blob([idx.replace(/walks:Z:[0-9a-f]+/, 'walks:Z:0000000000000000')]),
    ),
  })
  await expect(file.getEvents('GRCh38#0#chr')).rejects.toThrow(
    "The events file's directory does not match its data",
  )
})

// An events file for one sequence of `walks`, paired with it, holding
// `rows` as its coarse unit
function eventsFileOf(
  walks: string,
  refName: string,
  length: number,
  rows: string[],
) {
  const hash = fnv1a64(readFileSync(`${DATA}${walks}.idx`))
  const head = bgzfBytes(`#events\twalks:Z:${hash}\n`)
  const coarse = bgzfBytes(
    [`#unit\t${refName}\t0\t${length}\tcoarse\t.`, ...rows, ''].join('\n'),
  )
  const table = bgzfBytes(
    `#unit\t${refName}\t0\t${length}\ttable\t.\n#entry\t${refName}\t0\t${length}\tcoarse\t.\t${head.length}\t${coarse.length}\n`,
  )
  const eof = Uint8Array.from([
    0x1f, 0x8b, 8, 4, 0, 0, 0, 0, 0, 0xff, 6, 0, 0x42, 0x43, 2, 0, 0x1b, 0, 3,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
  ])
  const data = new Uint8Array(
    head.length + coarse.length + table.length + eof.length,
  )
  data.set(head)
  data.set(coarse, head.length)
  data.set(table, head.length + coarse.length)
  data.set(eof, head.length + coarse.length + table.length)
  const tableAt = head.length + coarse.length
  const idx = `#events\twalks:Z:${hash}\tbytes:i:${data.length}\n#header\t0\t${head.length}\n${refName}\t${tableAt}\t${table.length}\n#length\t${refName}\t${length}\n`
  return {
    data: new BlobFile(new Blob([data])),
    idx: new BlobFile(new Blob([idx])),
    coarse: { offset: head.length, length: coarse.length },
  }
}

test('a unit whose rows are refused is read again, not refused from held bytes', async () => {
  const walks = 'events.GRCh38.walks.gz'
  const built = eventsFileOf(walks, 'GRCh38#0#chr', 30500, [
    'GRCh38#0#chr\t0\t30500\tcover\tx',
  ])
  const reads = readsOf(built.data)
  const file = new WalkFile({
    walksPath: `${DATA}${walks}`,
    eventsFilehandle: built.data,
    eventsIdxFilehandle: built.idx,
  })
  const unitReads = () =>
    reads.filter(read => overlaps(read, built.coarse)).length
  await expect(file.getEvents('GRCh38#0#chr')).rejects.toThrow(WalkFormatError)
  expect(unitReads()).toBe(1)
  await expect(file.getEvents('GRCh38#0#chr')).rejects.toThrow(WalkFormatError)
  expect(unitReads()).toBe(2)
})

test("a built events file of a good row reads as the writer's would", async () => {
  const walks = 'events.GRCh38.walks.gz'
  const built = eventsFileOf(walks, 'GRCh38#0#chr', 30500, [
    'GRCh38#0#chr\t0\t30500\tcover\t0',
  ])
  const file = new WalkFile({
    walksPath: `${DATA}${walks}`,
    eventsFilehandle: built.data,
    eventsIdxFilehandle: built.idx,
  })
  expect(await file.getEvents('GRCh38#0#chr')).toEqual({
    length: 30500,
    cover: [{ start: 0, end: 30500, haps: [0] }],
    events: [],
  })
})

test("a caller that changes its result changes no other caller's", async () => {
  const file = opened('events.GRCh38.walks.gz')
  for (const level of ['coarse', 'all'] as const) {
    const first = await file.getEvents('GRCh38#0#chr', { level })
    const again = structuredClone(first)
    first!.events.length = 0
    first!.cover.pop()
    expect(() => {
      ;(first!.cover[0] as { start: number }).start = 7
    }).toThrow(TypeError)
    expect(() => {
      ;(first!.cover[0]!.haps as number[]).push(9)
    }).toThrow(TypeError)
    expect(await file.getEvents('GRCh38#0#chr', { level })).toEqual(again)
  }
})

test('a level other than coarse or all is refused', async () => {
  for (const file of [
    opened('events.GRCh38.walks.gz'),
    new WalkFile({ walksPath: `${DATA}events.GRCh38.walks.gz` }),
  ]) {
    await expect(
      // @ts-expect-error a level the method does not take
      file.getEvents('GRCh38#0#chr', { level: 'fine' }),
    ).rejects.toThrow(TypeError)
  }
})

test('parsed units are held within maxCacheBytes', async () => {
  const walks = 'tworef.REF.walks.gz'
  const data = new LocalFile(`${DATA}${walks}.events.gz`)
  const reads = readsOf(data)
  const file = new WalkFile({
    walksPath: `${DATA}${walks}`,
    eventsFilehandle: data,
    eventsIdxFilehandle: new LocalFile(`${DATA}${walks}.events.gz.idx`),
    maxCacheBytes: 1,
  })
  await file.getEvents('REF#0#chrA')
  await file.getEvents('REF#0#chrB')
  const before = reads.length
  await file.getEvents('REF#0#chrA')
  expect(reads.length).toBeGreaterThan(before)
})

describe('the rows of a unit', () => {
  const unit = (rows: string[], kind: 'coarse' | 'fine' = 'fine') =>
    parseEventsUnit(
      rows.map(row => row.replaceAll(' ', '\t')),
      { refName: 'R#0#c', length: 30000, kind, haplotypes: 8 },
    )

  test('i*k is haplotype i, k times', () => {
    const { events } = unit([
      'R#0#c 5999 18001 event 6000 + 18000 + 0 0 0,5,6*2',
    ])
    expect(events).toEqual([
      {
        start: 5999,
        end: 18001,
        leavePos: 6000,
        leaveStrand: '+',
        rejoinPos: 18000,
        rejoinStrand: '+',
        ownBp: 0,
        missingBp: 0,
        haps: [0, 5, 6],
        times: [1, 1, 2],
      },
    ])
  })

  test('a row of a kind not known and a tag not known are ignored', () => {
    const { cover, events } = unit(
      [
        'R#0#c 0 30000 cover 0,1 zz:i:1',
        'R#0#c 0 30000 future anything at all',
        'R#0#c 0 1 event 0 - 0 + 0 0 3 zz:Z:x',
      ],
      'coarse',
    )
    expect(cover).toEqual([{ start: 0, end: 30000, haps: [0, 1] }])
    expect(events).toHaveLength(1)
  })

  test('cover of . is no haplotype', () => {
    expect(unit(['R#0#c 0 30000 cover .'], 'coarse').cover).toEqual([
      { start: 0, end: 30000, haps: [] },
    ])
  })

  test.each([
    ['a cover row with *k', ['R#0#c 0 30000 cover 0*2'], 'coarse'],
    ['a cover row in a fine unit', ['R#0#c 0 30000 cover 0'], 'fine'],
    [
      'a cover row after an event row',
      ['R#0#c 0 1 event 0 - 0 + 0 0 3', 'R#0#c 0 30000 cover 0'],
      'coarse',
    ],
    ['haps out of order', ['R#0#c 0 1 event 0 - 0 + 0 0 3,1'], 'fine'],
    ['a haplotype twice', ['R#0#c 0 1 event 0 - 0 + 0 0 1,1'], 'fine'],
    ['i*1', ['R#0#c 0 1 event 0 - 0 + 0 0 1*1'], 'fine'],
    ['a haplotype past the header', ['R#0#c 0 1 event 0 - 0 + 0 0 8'], 'fine'],
    ['no haps', ['R#0#c 0 1 event 0 - 0 + 0 0 .'], 'fine'],
    ['a strand not + or -', ['R#0#c 0 1 event 0 x 0 + 0 0 1'], 'fine'],
    ['missing over own', ['R#0#c 0 1 event 0 + 0 + 5 6 1'], 'fine'],
    ['the greater leavePos', ['R#0#c 99 201 event 200 + 100 + 0 0 1'], 'fine'],
    ['- - at one position', ['R#0#c 99 101 event 100 - 100 - 9 0 1'], 'fine'],
    [
      'start not leavePos - 1',
      ['R#0#c 98 201 event 100 + 200 + 0 0 1'],
      'fine',
    ],
    ['end past the sequence', ['R#0#c 0 30001 cover 1'], 'coarse'],
    ['a row of another sequence', ['R#0#d 0 30000 cover 1'], 'coarse'],
    ['a short row', ['R#0#c 0 1 event 0 - 0 + 0 0'], 'fine'],
    [
      'a column after the fixed ones that is no tag',
      ['R#0#c 0 30000 cover 1 x'],
      'coarse',
    ],
    [
      'event rows out of order',
      ['R#0#c 99 201 event 100 + 200 + 0 0 1', 'R#0#c 0 1 event 0 - 0 + 0 0 3'],
      'fine',
    ],
    [
      'event rows of one start and end out of byte order',
      [
        'R#0#c 99 201 event 100 + 200 + 5 0 1',
        'R#0#c 99 201 event 100 + 200 + 0 0 1',
      ],
      'fine',
    ],
    [
      'cover rows that overlap',
      ['R#0#c 0 200 cover 1', 'R#0#c 100 300 cover 2'],
      'coarse',
    ],
  ] as const)('refuses %s', (_, rows, kind) => {
    expect(() => unit([...rows], kind)).toThrow(WalkFormatError)
  })

  test('two units merge in order of start, end and bytes', () => {
    const coarse = unit(['R#0#c 99 201 event 100 + 200 + 150000 0 1']).events
    const fine = unit([
      'R#0#c 0 1 event 0 - 0 + 0 0 3',
      'R#0#c 99 201 event 100 + 200 + 0 0 1',
      'R#0#c 99 300 event 100 + 299 + 0 0 1',
    ]).events
    expect(
      mergeEvents(coarse, fine).map(e => [e.start, e.end, e.ownBp]),
    ).toEqual([
      [0, 1, 0],
      [99, 201, 0],
      [99, 201, 150000],
      [99, 300, 0],
    ])
  })
})
