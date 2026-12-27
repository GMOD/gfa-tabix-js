import { existsSync, readFileSync } from 'node:fs'

import { BlobFile, LocalFile, RemoteFile } from 'generic-filehandle2'

import { CoarsePairingError, CoarseWalksFile } from './coarseWalks.ts'
import { ownRuns } from './ownRuns.ts'
import { bytesRead, readsOf, walkFileOf } from './testing.ts'
import { fnv1a64 } from './walkEvents.ts'
import { WalkFile } from './walkFile.ts'
import { END_KINDS, runDepartures } from './walkRuns.ts'

import type {
  CoarseRunsForRangeOptions,
  CoarseWalksFileOptions,
} from './coarseWalks.ts'
import type { WalkRuns } from './walkRuns.ts'

const DATA = new URL('../test_data/coarse/', import.meta.url).pathname
const R = 'R#0#c'

// test_data/build.sh's walk files that have a coarse walk file beside them
const FIXTURES = ['steps', 'moved', 'reach']

const walksOf = (name: string) =>
  new WalkFile({ walksPath: `${DATA}${name}.R.walks.gz` })

const coarseOf = (name: string) =>
  new CoarseWalksFile({
    coarsePath: `${DATA}${name}.R.walks.gz.coarse.gz`,
    walks: walksOf(name),
  })

const FIRST =
  '#coarse-walks rows:i:8 tile:i:65536 revisited:i:0 floor:i:1000 apart:i:50 nRuns:i:3 walks:Z:0123456789abcdef leftout:i:0'

const ROWS = [
  '#reference R',
  '#haplotype A#1',
  `${R} 0 ref ${R} 0 0 0 2 2,2 5000,5000 .`,
  `${R} 0 walk A#1#c 0 0 0 2 2 .`,
]

const coarseFrom = (lines: string[]) => {
  const { data, directory } = walkFileOf(lines)
  return new CoarseWalksFile({
    coarseFilehandle: data,
    coarseIdxFilehandle: directory,
  })
}

// The changes of each fragment of `threshold` bp or more, two with fewer than
// `apart` bp of reference between them as one: a fold's rule, for walks whose
// changes keep clear of each other
function changes(runs: WalkRuns, threshold: number, apart: number) {
  return runs.walks.names.flatMap((name, p) => {
    const joined: { from: number; to: number; own: number; turned: number }[] =
      []
    for (const d of runDepartures(runs, p)) {
      const last = joined.at(-1)
      if (last && d.leavePos >= last.to && d.leavePos - last.to < apart) {
        last.to = d.rejoinPos
        last.own += d.ownBp
        last.turned += d.invertedBp
      } else {
        joined.push({
          from: d.leavePos,
          to: d.rejoinPos,
          own: d.ownBp,
          turned: d.invertedBp,
        })
      }
    }
    return joined
      .filter(c => Math.max(c.to - c.from, c.own) >= threshold)
      .map(c => `${name} ${c.from}-${c.to} +${c.own} turned ${c.turned}`)
  })
}

test('the header states the file, and its floor, apart and nRuns', async () => {
  expect(await coarseFrom([FIRST, ...ROWS]).getHeader()).toEqual({
    tile: 65536,
    floor: 1000,
    apart: 50,
    nRuns: 3,
    walks: '0123456789abcdef',
    leftout: 0,
    references: ['R'],
    haplotypes: ['A#1'],
    holes: [],
  })
})

test('names and lengths are the walk file’s', async () => {
  for (const name of FIXTURES) {
    const coarse = coarseOf(name)
    const walks = walksOf(name)
    expect(await coarse.getReferenceSequences()).toEqual([R])
    expect(await coarse.getSequenceName('R', 'c')).toBe(R)
    expect(await coarse.getSequenceName('R', 'd')).toBeUndefined()
    expect(await coarse.getSequenceLengths()).toEqual(
      await walks.getSequenceLengths(),
    )
    expect(await coarse.getSequenceLength(R)).toBe(
      await walks.getSequenceLength(R),
    )
    expect((await coarse.getHeader()).haplotypes).toEqual(
      (await walks.getHeader()).haplotypes,
    )
  }
})

test.each([
  ['rows', 'the format of its rows'],
  ['tile', 'the bp of a tile'],
  ['revisited', 'whether the reference passes a node twice'],
  ['floor', 'the bp under which changes were taken out'],
  ['apart', 'the bp within which changes were taken as one'],
  ['nRuns', 'how many runs of N its walks were ended at'],
])('a file that states no %s:i: is refused by every call', async (tag, why) => {
  const first = FIRST.split(' ')
    .filter(field => !field.startsWith(`${tag}:`))
    .join(' ')
  const message = `The coarse walk file's first line states no ${tag}:i:, ${why}: #coarse-walks`
  const file = coarseFrom([first, ...ROWS])
  await expect(file.getHeader()).rejects.toThrow(message)
  await expect(file.getReferenceSequences()).rejects.toThrow(message)
  await expect(file.getSequenceLengths()).rejects.toThrow(message)
  await expect(file.getSequenceLength(R)).rejects.toThrow(message)
  await expect(file.getSequenceName('R', 'c')).rejects.toThrow(message)
  await expect(file.getBytesForRange('c', 0, 100)).rejects.toThrow(message)
  await expect(
    file.getRunsForRange('c', 0, 100, { threshold: 1000 }),
  ).rejects.toThrow(message)
})

test('a file that states no walks:Z: is refused', async () => {
  await expect(
    coarseFrom([
      FIRST.replace(' walks:Z:0123456789abcdef', ''),
      ...ROWS,
    ]).getHeader(),
  ).rejects.toThrow('states no walks:Z:, the walk file it was made from')
})

test.each([
  ['rows:i:8', 'rows:i:9', /states rows:i:9, and this version .* format 8/],
  ['revisited:i:0', 'revisited:i:4', /states revisited:i:4, and runs are read/],
  ['floor:i:1000', 'floor:i:1kb', /states floor:i:1kb, which is not a count/],
  ['apart:i:50', 'apart:i:', /states apart:i:, which is not a count/],
])('%s as %s is refused', async (from, to, message) => {
  await expect(
    coarseFrom([FIRST.replace(from, to), ...ROWS]).getHeader(),
  ).rejects.toThrow(message)
})

test('neither class opens the other’s file', async () => {
  const walks = `${DATA}steps.R.walks.gz`
  await expect(
    new CoarseWalksFile({ coarsePath: walks }).getHeader(),
  ).rejects.toThrow(
    /not a coarse walk file's directory: .*#walks.*, not #coarse-walks/,
  )
  await expect(
    new WalkFile({ walksPath: `${walks}.coarse.gz` }).getHeader(),
  ).rejects.toThrow(
    /not a walk file's directory: .*#coarse-walks.*, not #walks/,
  )
})

test('a file with an abridged walk is refused', async () => {
  const abridged = [
    `${R} 0 abridged A#1#c 0 0 0 2 10000 0`,
    `${R} 0:0 0 10000 walk A#1#c 0 0 0 2 2 .`,
    `${R} 0 0 10000 blocks A#1#c 0 0 0 +0,10000`,
  ]
  const file = coarseFrom([FIRST, ...ROWS.slice(0, 3), ...abridged])
  await expect(
    file.getRunsForRange('c', 0, 100, { threshold: 1000 }),
  ).rejects.toThrow(
    `${R}'s unit table lists a detail unit, and a coarse walk file abridges no walk`,
  )
  const row = coarseFrom([FIRST, ...ROWS.slice(0, 3), abridged[0]!])
  await expect(
    row.getRunsForRange('c', 0, 100, { threshold: 1000 }),
  ).rejects.toThrow(`${R}'s tile 0 holds an abridged row`)
})

test('sources that open no file are a TypeError', () => {
  const file = new LocalFile(`${DATA}steps.R.walks.gz.coarse.gz`)
  for (const opts of [
    {},
    { coarseFilehandle: file },
    { coarsePath: 'a', coarseUrl: 'b' },
    { coarsePath: 'a', coarseIdxPath: 'b', coarseIdxUrl: 'c' },
  ]) {
    expect(
      // as a caller in plain JS can
      () => new CoarseWalksFile(opts as unknown as CoarseWalksFileOptions),
    ).toThrow(TypeError)
  }
})

test('a file made from the walk file held is taken, and from another refused', async () => {
  for (const name of FIXTURES) {
    expect((await coarseOf(name).getHeader()).walks).toBe(
      await walksOf(name).getDirectoryHash(),
    )
    expect(await walksOf(name).getDirectoryHash()).toBe(
      fnv1a64(readFileSync(`${DATA}${name}.R.walks.gz.idx`)),
    )
  }
  const other = new CoarseWalksFile({
    coarsePath: `${DATA}steps.R.walks.gz.coarse.gz`,
    walks: walksOf('moved'),
  })
  for (const call of [
    other.getHeader(),
    other.getReferenceSequences(),
    other.getBytesForRange('c', 0, 100),
    other.getRunsForRange('c', 0, 100, { threshold: 1000 }),
  ]) {
    await expect(call).rejects.toThrow(CoarsePairingError)
  }
})

test('a threshold under the floor, or none, is refused before any row is read', async () => {
  const data = new LocalFile(`${DATA}steps.R.walks.gz.coarse.gz`)
  const reads = readsOf(data)
  const file = new CoarseWalksFile({
    coarseFilehandle: data,
    coarseIdxPath: `${DATA}steps.R.walks.gz.coarse.gz.idx`,
  })
  for (const opts of [undefined, {}, { threshold: NaN }]) {
    await expect(
      // as a caller in plain JS can
      file.getRunsForRange('c', 0, 100, opts as CoarseRunsForRangeOptions),
    ).rejects.toThrow(/needs threshold, the bp its runs are folded at/)
  }
  expect(reads).toEqual([])
  await expect(
    file.getRunsForRange('c', 0, 100, { threshold: 999 }),
  ).rejects.toThrow(RangeError)
  await expect(
    file.getRunsForRange('c', 0, 100, { threshold: 999 }),
  ).rejects.toThrow(/at a threshold of 1000 or more, not 999/)
  // the header alone
  expect(reads).toHaveLength(1)
  await file.getRunsForRange('c', 0, 100, { threshold: 1000 })
})

// A server of the fixtures that hides Content-Range, as CORS can, and
// every request made of it
function served() {
  const requests: string[] = []
  const fetch = (input: RequestInfo, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.url
    const file = url.slice('https://host/'.length)
    const range = new Headers(init?.headers).get('range')
    requests.push(range === null ? file : `${file} ${range}`)
    if (!existsSync(`${DATA}${file}`)) {
      return Promise.resolve(new Response('', { status: 404 }))
    }
    const bytes = readFileSync(`${DATA}${file}`)
    const [, start = 0, end = bytes.length] =
      /bytes=(\d+)-(\d+)/.exec(range ?? '')?.map(Number) ?? []
    return Promise.resolve(
      range === null
        ? new Response(new Uint8Array(bytes))
        : new Response(new Uint8Array(bytes.subarray(start, end + 1)), {
            status: 206,
          }),
    )
  }
  const open = (file: string) =>
    new RemoteFile(`https://host/${file}`, { fetch })
  return { requests, open }
}

test('a read makes no stat() and no request but the ones it needs', async () => {
  const { requests, open } = served()
  const walksName = 'steps.R.walks.gz'
  const name = `${walksName}.coarse.gz`
  const data = open(name)
  const idx = open(`${name}.idx`)
  for (const handle of [data, idx]) {
    handle.stat = () => Promise.reject(new Error('stat() was called'))
  }
  const file = new CoarseWalksFile({
    coarseFilehandle: data,
    coarseIdxFilehandle: idx,
    walks: new WalkFile({
      walksFilehandle: open(walksName),
      idxFilehandle: open(`${walksName}.idx`),
    }),
  })
  await file.getRunsForRange('c', 80_000, 120_000, { threshold: 1000 })
  const index = readFileSync(`${DATA}${name}.idx`, 'utf8')
  const range = (line: RegExp) => {
    const [, offset = 0, length = 0] = line.exec(index)?.map(Number) ?? []
    return `${name} bytes=${offset}-${offset + length - 1}`
  }
  // the units over the window touch, so one request fetches them all
  expect(requests).toEqual([
    `${walksName}.idx`,
    `${name}.idx`,
    range(/^#header\t(\d+)\t(\d+)$/m),
    range(/^R#0#c\t(\d+)\t(\d+)$/m),
    expect.stringMatching(/\.coarse\.gz bytes=/),
  ])
  await file.getRunsForRange('c', 80_000, 120_000, { threshold: 5000 })
  await file.getSequenceLengths()
  expect(requests).toHaveLength(5)
})

test('a missing file is the failed read of its directory, and one request', async () => {
  const { requests, open } = served()
  const file = new CoarseWalksFile({
    coarseFilehandle: open('none.coarse.gz'),
    coarseIdxFilehandle: open('none.coarse.gz.idx'),
    walks: walksOf('steps'),
  })
  await expect(
    file.getRunsForRange('c', 0, 100, { threshold: 1000 }),
  ).rejects.toThrow('HTTP 404 fetching https://host/none.coarse.gz.idx')
  expect(requests).toEqual(['none.coarse.gz.idx'])
  await expect(
    new CoarseWalksFile({ coarsePath: `${DATA}none.coarse.gz` }).getHeader(),
  ).rejects.toThrow(/ENOENT.*none\.coarse\.gz\.idx/)
})

const WINDOWS = [
  [0, 199_530],
  [20_000, 60_000],
  [31_000, 90_000],
  [64_000, 67_000],
  [99_000, 128_500],
  [120_000, 199_530],
] as const

test.each(FIXTURES)(
  '%s: a fold at the floor or more has the changes of the walk file’s',
  async name => {
    const coarse = coarseOf(name)
    const walks = walksOf(name)
    const { floor, apart } = await coarse.getHeader()
    const length = await coarse.getSequenceLength(R)
    let found = 0
    for (const [start, stop] of WINDOWS.filter(([s]) => s < length)) {
      const end = Math.min(stop, length)
      for (const contained of [false, true]) {
        const full = await walks.getRunsForRange(R, start, end, { contained })
        for (const threshold of [floor, 2000, 5000, 20_000]) {
          const runs = await coarse.getRunsForRange(R, start, end, {
            contained,
            threshold,
          })
          const wanted = changes(full, threshold, apart)
          expect(changes(runs, threshold, apart)).toEqual(wanted)
          found += wanted.length
        }
      }
    }
    expect(found).toBeGreaterThan(0)
  },
)

test('steps: the changes of 1 kb or more, over the whole sequence', async () => {
  const runs = await coarseOf('steps').getRunsForRange(R, 0, 199_530, {
    threshold: 1000,
  })
  expect(changes(runs, 1000, 50)).toEqual([
    'EDGE#1#c 65500-65500 +1400 turned 0',
    'ENDS#1#c 14500-14500 +1500 turned 0',
    'ENDS#2#c 164030-170030 +1400 turned 0',
    'JUMP#1#c 69500-151530 +0 turned 0',
    'NEAR#1#c 99000-100030 +0 turned 0',
    'SWAP#1#c 29500-34500 +20100 turned 0',
    'TURN#1#c 49500-52500 +0 turned 0',
    'TURN#1#c 124030-128030 +0 turned 4000',
  ])
})

test('own runs of the threshold or more are the walk file’s, but for where they start on the contig', async () => {
  const large = (runs: WalkRuns) => {
    const own = ownRuns(runs)
    return own.names.flatMap((name, k) =>
      own.ownBp[k]! >= 1000
        ? [
            {
              name,
              hapStart: own.hapStarts[k]!,
              ends: [
                own.leavePos[k],
                own.leaveReversed[k],
                own.rejoinPos[k],
                own.rejoinReversed[k],
                own.ownBp[k],
                own.missingBp[k],
                own.nBp?.[k],
              ],
            },
          ]
        : [],
    )
  }
  const { floor } = await coarseOf('steps').getHeader()
  for (const contained of [false, true]) {
    const full = large(
      await walksOf('steps').getRunsForRange(R, 0, 199_530, { contained }),
    )
    const coarse = large(
      await coarseOf('steps').getRunsForRange(R, 0, 199_530, {
        contained,
        threshold: 1000,
      }),
    )
    expect(coarse.map(({ name, ends }) => ({ name, ends }))).toEqual(
      full.map(({ name, ends }) => ({ name, ends })),
    )
    expect(coarse.length).toBeGreaterThan(0)
    coarse.forEach(({ hapStart }, k) => {
      expect(Math.abs(hapStart - full[k]!.hapStart)).toBeLessThan(3 * floor)
    })
  }
})

// SWAP has 20,100 bp of its own, in nodes of 300 bp, for 29,500 to 34,500,
// which a coarse walk file has as one node
test('a contained read keeps at most `context` bp of its own past a window', async () => {
  const read = async (contained: boolean, context: number) => {
    const opts = { contained, context, haplotypes: ['SWAP#1'] }
    const runs = [
      await walksOf('steps').getRunsForRange(R, 20_000, 31_000, opts),
      await coarseOf('steps').getRunsForRange(R, 20_000, 31_000, {
        ...opts,
        threshold: 1000,
      }),
    ]
    return runs.map(({ walks }) => {
      const p = walks.names.indexOf('SWAP#1#c')
      return {
        tailBp: walks.tailBp[p],
        kind: END_KINDS[walks.after.kinds[p]!],
        ownBp: walks.after.ownBp[p],
        pos: walks.after.pos[p],
      }
    })
  }
  const end = { kind: 'beyond', ownBp: 20_100, pos: 34_500 }
  expect(await read(true, 1000)).toEqual([
    { ...end, tailBp: 1200 },
    { ...end, tailBp: 1000 },
  ])
  expect(await read(true, 0)).toEqual([
    { ...end, tailBp: 0 },
    { ...end, tailBp: 0 },
  ])
  expect(await read(false, 1000)).toEqual([
    { ...end, tailBp: 0 },
    { ...end, tailBp: 0 },
  ])
})

test('a file cut short says so, whichever of its reads finds it', async () => {
  const name = `${DATA}steps.R.walks.gz.coarse.gz`
  const bytes = readFileSync(name)
  const index = readFileSync(`${name}.idx`, 'utf8')
  const open = (data: Uint8Array<ArrayBuffer>, directory: string) =>
    new CoarseWalksFile({
      coarseFilehandle: new BlobFile(new Blob([data])),
      coarseIdxFilehandle: new BlobFile(new Blob([directory])),
    }).getRunsForRange('c', 0, 100, { threshold: 1000 })
  const cut = (at: number) => open(new Uint8Array(bytes.subarray(0, at)), index)
  await expect(cut(100)).rejects.toThrow(
    'The coarse walk file is cut short: The header unit has 100 of its 188 bytes',
  )
  for (const [at, held] of [
    [1700, 1],
    // at the end of a unit, and of the header: the table's read gives nothing
    [1699, 0],
    [188, 0],
  ] as const) {
    await expect(cut(at)).rejects.toThrow(
      `The coarse walk file is cut short: ${R}'s table has ${held} of its 180 bytes`,
    )
  }
  const whole = new Uint8Array(bytes)
  await expect(open(whole, index.split('\n', 1)[0]!)).rejects.toThrow(
    "The coarse walk file's directory is cut short: it ends partway through a line",
  )
  await expect(open(whole, `${index.split('\n', 1)[0]!}\n`)).rejects.toThrow(
    'The coarse walk file directory has no #header line',
  )
  // at the end of a line, where what is left reads as a file of fewer sequences
  const table = index.split('\n').findIndex(line => line.startsWith(R))
  await expect(
    open(whole, `${index.split('\n').slice(0, table).join('\n')}\n`),
  ).rejects.toThrow(
    "The coarse walk file's directory is cut short, or has a changed line: the last unit it lists ends at byte 188 of the data",
  )
})

test('a sequence the file lacks is said to be missing from the coarse walk file', async () => {
  await expect(
    coarseOf('steps').getRunsForRange('none', 0, 100, { threshold: 1000 }),
  ).rejects.toThrow('The coarse walk file has no sequence none on R')
})

test("the walk file's directory is asked for with the coarse one, and its failure is the coarse file's own where that fails first", async () => {
  const name = `${DATA}steps.R.walks.gz.coarse.gz`
  const directory = new LocalFile(`${name}.idx`)
  const readFile = directory.readFile.bind(directory)
  const asked: string[] = []
  directory.readFile = (async () => {
    asked.push('coarse')
    const bytes = await readFile()
    expect(asked).toEqual(['walks', 'coarse'])
    return bytes
  }) as typeof directory.readFile
  const hash = await walksOf('steps').getDirectoryHash()
  await new CoarseWalksFile({
    coarseFilehandle: new LocalFile(name),
    coarseIdxFilehandle: directory,
    walks: {
      getDirectoryHash: () => {
        asked.push('walks')
        return Promise.resolve(hash)
      },
    },
  }).getHeader()
  expect(asked).toEqual(['walks', 'coarse'])
  await expect(
    new CoarseWalksFile({
      coarsePath: `${DATA}none.coarse.gz`,
      walks: { getDirectoryHash: () => Promise.reject(new Error('walks')) },
    }).getHeader(),
  ).rejects.toThrow('ENOENT')
})

test('a tile the data lacks bytes of says that the file is cut short', async () => {
  const { data, directory } = walkFileOf([FIRST, ...ROWS])
  const read = data.read.bind(data)
  // a server that has the header and the table, and a tile's first 10 bytes
  let reads = 0
  data.read = async (length, position, opts) => {
    reads++
    const bytes = await read(length, position, opts)
    return reads === 3 ? bytes.subarray(0, 10) : bytes
  }
  const file = new CoarseWalksFile({
    coarseFilehandle: data,
    coarseIdxFilehandle: directory,
  })
  await expect(
    file.getRunsForRange('c', 0, 100, { threshold: 1000 }),
  ).rejects.toThrow(
    /^The coarse walk file is cut short: The unit at byte \d+ of the coarse walk file, R#0#c's tile 0 .* has 10 of its \d+ bytes$/,
  )
})

// The departures over a window of walks with no fragment there, but for where
// they start on the contig
const jumps = ({ departing: d }: WalkRuns) =>
  d.names.map(
    (name, k) =>
      `${name} ${d.leavePos[k]}-${d.rejoinPos[k]} +${d.ownBp[k]} missing ${d.missingBp[k]}`,
  )

test('a walk that jumps over the window is in `departing`, from its departure row', async () => {
  const opts = { threshold: 1000, haplotypes: ['JUMP#1'] }
  const runs = await coarseOf('steps').getRunsForRange(
    R,
    100_000,
    101_000,
    opts,
  )
  expect(runs.walks.names).toEqual([R])
  expect(jumps(runs)).toEqual(['JUMP#1#c 69500-151530 +0 missing 0'])
  // and at the end of the walk's fragment beside the jump
  const { walks } = await coarseOf('steps').getRunsForRange(
    R,
    60_000,
    69_000,
    opts,
  )
  const p = walks.names.indexOf('JUMP#1#c')
  expect(END_KINDS[walks.after.kinds[p]!]).toBe('beyond')
  expect(walks.after.pos[p]).toBe(151_530)
})

test('`departing` is the walk file’s with a context of the floor, and not with less', async () => {
  const both = (start: number, end: number, context: number) =>
    Promise.all([
      walksOf('steps').getRunsForRange(R, start, end, { context }),
      coarseOf('steps').getRunsForRange(R, start, end, {
        context,
        threshold: 1000,
      }),
    ])
  // EDGE's 340 bp there are made up
  const [full, coarse] = await both(33_600, 33_800, 0)
  const swap = 'SWAP#1#c 29500-34500 +20100 missing 0'
  expect(jumps(full)).toEqual(['EDGE#1#c 33500-34000 +0 missing 0', swap])
  expect(jumps(coarse)).toEqual(['EDGE#1#c 33500-34000 +340 missing 0', swap])
  let found = 0
  for (let start = 100; start < 199_000; start += 900) {
    const [a, b] = await both(start, start + 200, 1000)
    expect(jumps(b)).toEqual(jumps(a))
    found += jumps(a).length
  }
  expect(found).toBeGreaterThan(0)
})

test('the drawn stretch ends less than a node past the walk file’s', async () => {
  const walks = walksOf('steps')
  const coarse = coarseOf('steps')
  let most = 0
  for (let start = 100; start < 199_000; start += 700) {
    const opts = { context: 0, haplotypes: ['SWAP#1'] }
    const a = await walks.getRunsForRange(R, start, start + 200, opts)
    const b = await coarse.getRunsForRange(R, start, start + 200, {
      ...opts,
      threshold: 1000,
    })
    for (const past of [
      a.drawn.start - b.drawn.start,
      b.drawn.end - a.drawn.end,
    ]) {
      expect(past).toBeGreaterThanOrEqual(0)
      expect(past).toBeLessThan(8192)
      most = Math.max(most, past)
    }
  }
  expect(most).toBeGreaterThan(4096)
})

// graph-fold's rule: a walk's end is drawn where `threshold` bp or more of the
// drawn reference lie past it
function endsDrawn({ walks, stretches, drawn }: WalkRuns, threshold: number) {
  const nowhere = END_KINDS.indexOf('nowhere')
  return walks.names.flatMap((name, p) => {
    const first = walks.offsets[p]!
    const last = walks.offsets[p + 1]! - 1
    const start = stretches.starts[first]!
    const end = stretches.starts[last]! + stretches.bp[last]!
    return [
      ...(walks.before.kinds[p] === nowhere && start - drawn.start >= threshold
        ? [{ name, at: start }]
        : []),
      ...(walks.after.kinds[p] === nowhere && drawn.end - end >= threshold
        ? [{ name, at: end }]
        : []),
    ]
  })
}

test('a walk’s end can be drawn from one file alone up to the threshold inside the walk file’s edge', async () => {
  const walks = walksOf('steps')
  const coarse = coarseOf('steps')
  const read = async (start: number, end: number, threshold: number) => {
    const opts = { context: 20_000, haplotypes: ['ENDS#1', 'ENDS#2'] }
    const a = await walks.getRunsForRange(R, start, end, opts)
    const b = await coarse.getRunsForRange(R, start, end, {
      ...opts,
      threshold,
    })
    return {
      full: endsDrawn(a, threshold),
      coarse: endsDrawn(b, threshold),
      drawn: [a.drawn, b.drawn],
    }
  }
  // 9 kb inside the walk file's edge, past the 8,192 bp of a coarse node
  const {
    full,
    coarse: drawnCoarse,
    drawn,
  } = await read(71_594, 73_594, 10_000)
  expect(full).toEqual([])
  expect(drawnCoarse).toEqual([{ name: 'ENDS#1#c', at: 85_000 }])
  expect(drawn.map(d => d.end)).toEqual([94_000, 95_000])

  let deepest = 0
  for (const threshold of [1000, 5000, 10_000, 20_000]) {
    for (let start = 40_000; start < 140_000; start += 1100) {
      const found = await read(start, start + 500, threshold)
      const [edge] = found.drawn
      const has = (list: { at: number }[], at: number) =>
        list.some(end => end.at === at)
      const alone = [
        ...found.full.filter(({ at }) => !has(found.coarse, at)),
        ...found.coarse.filter(({ at }) => !has(found.full, at)),
      ]
      for (const { at } of alone) {
        const inside = Math.min(at - edge!.start, edge!.end - at)
        expect(inside).toBeLessThan(threshold)
        deepest = Math.max(deepest, inside)
      }
    }
  }
  expect(deepest).toBeGreaterThan(8192)
})

test('getBytesForRange is what the runs read', async () => {
  for (const [start, end] of WINDOWS) {
    const data = new LocalFile(`${DATA}steps.R.walks.gz.coarse.gz`)
    const file = new CoarseWalksFile({
      coarseFilehandle: data,
      coarseIdxPath: `${DATA}steps.R.walks.gz.coarse.gz.idx`,
    })
    const bytes = await file.getBytesForRange('c', start, end)
    const reads = readsOf(data)
    await file.getRunsForRange('c', start, end, { threshold: 1000 })
    expect(bytesRead(reads)).toBe(bytes)
  }
})

test('the haplotypes asked for, a budget and a missing sequence are as a WalkFile’s', async () => {
  const file = coarseOf('steps')
  const threshold = 1000
  const { walks } = await file.getRunsForRange('c', 0, 1000, {
    threshold,
    haplotypes: ['SWAP#1'],
  })
  expect(walks.names).toEqual([R, 'SWAP#1#c'])
  await expect(
    file.getRunsForRange('c', 0, 199_530, { threshold, byteBudget: 500 }),
  ).rejects.toThrow('Zoom in to about')
  await expect(
    file.getRunsForRange('c', 0, 199_530, {
      threshold,
      departureByteBudget: 1,
    }),
  ).rejects.toThrow('Too many departures')
  await expect(
    file.getRunsForRange('d', 0, 1000, { threshold }),
  ).rejects.toThrow(/"?d"?/)
})
