import { refNameLookup, resolveRefName } from './refNames.ts'
import { once, raceAbort, unitLines } from './walkContainer.ts'
import { STRUCTURAL_BP } from './walkDepartures.ts'

import type { Departure, HaplotypeDepartures } from './walkDepartures.ts'
import type { WalkFile } from './walkFile.ts'
import type { WalkHeader } from './walkRows.ts'

interface Span {
  start: number
  end: number
}

/**
 * A stretch of the reference, `start` to `end`, that the graph has
 * `haplotypes` skip although their own contigs have it near by. The contigs
 * have it at `copies`, places on the reference.
 */
export interface MovedCopy extends Span {
  copies: Span[]
  haplotypes: string[]
}

/**
 * The list was made for another walk file, is cut short or has a broken line.
 * No line of it is given then: a haplotype that it leaves out by mistake would
 * be said to have lost what it has.
 */
export class MovedCopiesError extends Error {
  override name = 'MovedCopiesError'
}

function refuse(why: string): never {
  throw new MovedCopiesError(`The list of moved copies ${why}`)
}

function toSpan(text: string, leastBp: 0 | 1): Span {
  const [, start = NaN, end = NaN] =
    /^(\d+)-(\d+)$/.exec(text)?.map(Number) ?? []
  return end - start >= leastBp
    ? { start, end }
    : refuse(`has "${text}" for a start and an end`)
}

// The list's lines on a sequence, by any name that the walk file takes for it
function readList(
  lines: string[],
  { graph, references: [reference = ''], haplotypes }: WalkHeader,
  sequences: string[],
) {
  const comments = lines.filter(line => line.startsWith('#')).join('\n')
  const tag = (name: string) =>
    new RegExp(`${name}:Z:(\\S+)`).exec(comments)?.[1] ?? '(none named)'
  const madeFor = `graph ${tag('graph')} on ${tag('reference')}`
  const walked = `graph ${graph} on ${reference}`
  if (madeFor !== walked) {
    refuse(`is for ${madeFor}, and the walk file for ${walked}`)
  }
  const lookup = refNameLookup(sequences)
  const copies = new Map(sequences.map(name => [name, [] as MovedCopy[]]))
  const copiesOn = (refName: string) =>
    copies.get(resolveRefName(lookup, reference, refName) ?? '') ??
    refuse(`is for a walk file that has no sequence "${refName}"`)
  const known = new Set(haplotypes)
  for (const line of lines.filter(l => !l.startsWith('#'))) {
    const [chrom = '', start, end, stretch = '', places = '', ...rest] =
      line.split('\t')
    // a column too few or too many gives a name that the walk file lacks
    const named = rest.join('\t').split(' ')
    const stranger = named.find(name => !known.has(name))
    if (stranger !== undefined) {
      refuse(`names haplotype "${stranger}", which the walk file lacks`)
    }
    toSpan(`${start}-${end}`, 1)
    copiesOn(chrom).push({
      ...toSpan(stretch, 1),
      copies: places.split(' ').map(place => toSpan(place, 0)),
      haplotypes: named,
    })
  }
  return copiesOn
}

/**
 * The list of moved copies made for a walk file, as gfa-to-tabix's
 * docs/moved-copies.md describes it. `file` is a filehandle of
 * generic-filehandle2, which is read whole, once.
 */
export class MovedCopiesFile {
  private readonly read: () => Promise<
    (refName: string) => readonly MovedCopy[]
  >

  constructor({
    file,
    walks,
  }: {
    file: { readFile: () => Promise<Uint8Array> }
    walks: Pick<WalkFile, 'getHeader' | 'getReferenceSequences'>
  }) {
    this.read = once(async () => {
      const [bytes, header, sequences] = await Promise.all([
        file.readFile(),
        walks.getHeader(),
        walks.getReferenceSequences(),
      ])
      // bgzip ends a file with an empty block, and an empty block with a length
      // of 0. A file cut where another block ends would read as a shorter list
      if (bytes.subarray(-4).some(byte => byte > 0)) {
        refuse('is not a whole bgzip file')
      }
      const lines = await unitLines(bytes, 'The list of moved copies')
      return readList(lines, header, sequences)
    })
  }

  /**
   * Every listed stretch of `refName`, `chr11` or `GRCh38#0#chr11`. Rejects
   * where the list can't be read or trusted: which skips are deletions is not
   * known then.
   */
  async getMovedCopies(
    refName: string,
    { signal }: { signal?: AbortSignal } = {},
  ) {
    const copiesOn = await raceAbort(this.read(), signal)
    return copiesOn(refName)
  }
}

// One rule for a skip and a stretch, and for a piece and the place of a copy
const inside = (d: Departure, { start, end }: Span) =>
  d.refStart >= start && d.refEnd <= end

const isSkipOf = (d: Departure, stretch: Span) =>
  d.refEnd > d.refStart && inside(d, stretch)

const isCopyAt = (d: Departure, place: Span) =>
  d.altLength >= STRUCTURAL_BP && inside(d, place)

/**
 * `haplotypes` with no call where one that `listed` names skips the stretch, and
 * where its copy stands: it lost nothing at the one and gained nothing at the
 * other.
 */
export function withoutMovedCopies(
  haplotypes: HaplotypeDepartures[],
  listed: readonly MovedCopy[],
): HaplotypeDepartures[] {
  const named = listed.map(l => ({ ...l, haplotypes: new Set(l.haplotypes) }))
  return haplotypes.map(h => {
    const its = named.filter(l => l.haplotypes.has(h.haplotype))
    return its.length === 0
      ? h
      : {
          ...h,
          departures: h.departures.map(d =>
            !d.gap &&
            its.some(l => isSkipOf(d, l) || l.copies.some(c => isCopyAt(d, c)))
              ? { ...d, loaded: false as const, gap: true as const }
              : d,
          ),
        }
  })
}
