import { readFileSync } from 'node:fs'

import { LocalFile } from 'generic-filehandle2'

import {
  departureBases,
  departureBasesRead,
  sameBases,
} from './departureBases.ts'
import { HollowWalkFile } from './testing.ts'

import type { GraphTables } from './util.ts'
import type { GraphForRangeOptions } from './walkFile.ts'

const DATA = new URL('../test_data/', import.meta.url).pathname

function open(fixture: string) {
  const path = `${DATA}${fixture}.walks.gz`
  return new HollowWalkFile({
    walksFilehandle: new LocalFile(path),
    idxFilehandle: new LocalFile(`${path}.idx`),
  })
}

const COMPLEMENT: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' }

// Each contig's bases as ownbases.R.gfa's W lines spell them, `-` where no
// W line covers it
function contigsOfGfa(path: string) {
  const segments = new Map<string, string>()
  const contigs = new Map<string, (string | undefined)[]>()
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const cols = line.split('\t')
    if (cols[0] === 'S') {
      segments.set(cols[1]!, cols[2]!)
    } else if (cols[0] === 'W') {
      const name = `${cols[1]}#${cols[2]}#${cols[3]}`
      const bases = contigs.get(name) ?? []
      contigs.set(name, bases)
      let at = Number(cols[4])
      for (const [, strand, id] of cols[6]!.matchAll(/([<>])(\d+)/g)) {
        const forward = segments.get(id!)!.split('')
        const stepped =
          strand === '<'
            ? forward.toReversed().map(base => COMPLEMENT[base]!)
            : forward
        for (const base of stepped) {
          bases[at++] = base
        }
      }
    }
  }
  return new Map(
    [...contigs].map(([name, bases]) => [
      name,
      Array.from(bases, base => base ?? '-').join(''),
    ]),
  )
}

const contigs = contigsOfGfa(`${DATA}ownbases.R.gfa`)

async function departuresOf(fixture: string, opts: GraphForRangeOptions = {}) {
  const { tables, sequences = new Map<number, string>() } = await open(
    fixture,
  ).getGraphForRange('R#0#c', 20, 40, { sequences: true, ...opts })
  return { tables, sequences }
}

function reads(
  tables: Pick<GraphTables, 'nodes' | 'departures'>,
  sequences: ReadonlyMap<number, string>,
) {
  const d = tables.departures
  return d.names.map((name, k) => ({
    name,
    reversedStep: d.reversed
      .subarray(d.offsets[k], d.offsets[k + 1])
      .includes(1),
    ...departureBasesRead(tables, sequences, k),
  }))
}

const contigAt = (name: string, start: number, bp: number) =>
  contigs.get(name)!.slice(start, start + bp)

test("each departure's own bases are its contig's from hapStart for ownBp, a reversed step's reverse-complemented", async () => {
  const { tables, sequences } = await departuresOf('ownbases.R')
  const d = tables.departures
  expect(reads(tables, sequences)).toEqual([
    { name: 'A#1#a', reversedStep: true, bases: 'AGCCACCGCTCATCGC' },
    { name: 'B#1#b', reversedStep: true, bases: 'ACAAAAAATATGT' },
    {
      name: 'C#1#c',
      reversedStep: false,
      bases: 'TTGTATGGTGATGCGCTGCAGGGCGACCCT',
    },
    { name: 'D#1#d', reversedStep: false, unread: 'missing' },
    { name: 'E#1#e', reversedStep: false, bases: 'ACGATCACCAT' },
  ])
  d.names.forEach((name, k) => {
    const bases = departureBases(tables, sequences, k)
    const contig = contigAt(name, d.hapStarts[k]!, d.ownBp[k]!)
    expect(bases === undefined || sameBases(bases, contig)).toBe(true)
  })
})

test("a departure's own bases are not its contig's one base either side", async () => {
  const { tables, sequences } = await departuresOf('ownbases.R')
  const d = tables.departures
  const shifted = d.names.flatMap((name, k) => {
    const bases = departureBases(tables, sequences, k)
    return bases === undefined
      ? []
      : [-1, 1].map(shift =>
          sameBases(
            bases,
            contigAt(name, d.hapStarts[k]! + shift, bases.length),
          ),
        )
  })
  expect(shifted).toEqual(Array.from({ length: 8 }, () => false))
})

test('a departure with more own bp than attachBp has no steps and no bases', async () => {
  const { tables, sequences } = await departuresOf('ownbases.R', {
    attachBp: 20,
  })
  expect(
    reads(tables, sequences).map(r => ('unread' in r ? r.unread : r.name)),
  ).toEqual(['A#1#a', 'B#1#b', 'unattached', 'missing', 'E#1#e'])
})

test('own steps in a piece the cut did not load have no bases, and reading it in full gives them', async () => {
  const unloaded = await departuresOf('ownbasesabridged.R')
  expect(
    reads(unloaded.tables, unloaded.sequences).map(r =>
      'unread' in r ? r.unread : r.bases,
    ),
  ).toEqual([
    'placeholder',
    'placeholder',
    'placeholder',
    'missing',
    'placeholder',
  ])
  const whole = await departuresOf('ownbases.R')
  const expanded = await departuresOf('ownbasesabridged.R', {
    unabridged: 'all',
  })
  expect(reads(expanded.tables, expanded.sequences)).toEqual(
    reads(whole.tables, whole.sequences),
  )
})

describe('a cut that cannot state every own base gives none', () => {
  test('steps that break between the leave and the rejoin', async () => {
    const { tables, sequences } = await departuresOf('ownbases.R')
    const d = tables.departures
    const broken = {
      ...tables,
      departures: { ...d, breakAt: Int32Array.from(d.names, () => 1) },
    }
    expect(departureBasesRead(broken, sequences, 0)).toEqual({
      unread: 'broken',
    })
  })

  test("steps whose bp do not sum to the departure's", async () => {
    const { tables, sequences } = await departuresOf('ownbases.R')
    const d = tables.departures
    const longer = {
      ...tables,
      departures: { ...d, ownBp: d.ownBp.map(bp => bp + 1) },
    }
    expect(departureBasesRead(longer, sequences, 0)).toEqual({
      unread: 'short',
    })
  })

  test.each([
    { what: 'no bases', bases: undefined },
    { what: 'bases of another length', bases: 'GCGATGAG' },
    { what: 'a base with no complement', bases: 'GCGATGAGX' },
  ])("a reversed step's node with $what", async ({ bases }) => {
    const { tables, sequences } = await departuresOf('ownbases.R')
    const without = new Map(sequences)
    if (bases === undefined) {
      without.delete(11)
    } else {
      without.set(11, bases)
    }
    expect(departureBasesRead(tables, without, 0)).toEqual({
      unread: 'unsequenced',
    })
  })
})

test('own bases equal a contig stretch of the same bases in either case, and nothing else', () => {
  expect(sameBases('ACGTN', 'acgTn')).toBe(true)
  expect(sameBases('ACGT', 'ACGA')).toBe(false)
  expect(sameBases('ACGT', 'ACG')).toBe(false)
  expect(sameBases('ACG', 'ACGT')).toBe(false)
  expect(sameBases('', '')).toBe(true)
})
