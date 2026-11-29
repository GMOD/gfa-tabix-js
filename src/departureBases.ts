import type { GraphTables } from './util.ts'

/**
 * Why a departure's own bases cannot be read off a cut: `missing`, part of
 * its own sequence lies between its contig's W lines; `unattached`, the cut
 * holds none of its steps; `broken`, its steps do not run unbroken from the
 * leave step to the rejoin step; `placeholder`, a step is in a piece the cut
 * did not load; `unsequenced`, a step's node has no bases of its length;
 * `short`, its steps' bp do not sum to its own bp
 */
export type UnreadBases =
  | 'missing'
  | 'unattached'
  | 'broken'
  | 'placeholder'
  | 'unsequenced'
  | 'short'

export const UNREAD_BASES: readonly UnreadBases[] = Object.freeze([
  'missing',
  'unattached',
  'broken',
  'placeholder',
  'unsequenced',
  'short',
])

const COMPLEMENT: Readonly<Record<string, string>> = Object.freeze({
  A: 'T',
  C: 'G',
  G: 'C',
  T: 'A',
  N: 'N',
  R: 'Y',
  Y: 'R',
  K: 'M',
  M: 'K',
  S: 'S',
  W: 'W',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
  a: 't',
  c: 'g',
  g: 'c',
  t: 'a',
  n: 'n',
  r: 'y',
  y: 'r',
  k: 'm',
  m: 'k',
  s: 's',
  w: 'w',
  b: 'v',
  v: 'b',
  d: 'h',
  h: 'd',
})

function reverseComplement(bases: string) {
  let out = ''
  let known = true
  for (let k = bases.length - 1; k >= 0; k--) {
    const base = COMPLEMENT[bases[k]!]
    known &&= base !== undefined
    out += base ?? ''
  }
  return known ? out : undefined
}

export function departureBasesRead(
  { nodes, departures }: Pick<GraphTables, 'nodes' | 'departures'>,
  sequences: ReadonlyMap<number, string> | undefined,
  k: number,
): { bases: string } | { unread: UnreadBases } {
  const { offsets, steps, reversed, ownBp, missingBp } = departures
  const from = offsets[k]!
  const to = offsets[k + 1]!
  const parts: string[] = []
  let bp = 0
  let placeholder = !Number.isNaN(departures.abridgedSteps?.[k] ?? Number.NaN)
  let unsequenced = false
  for (let j = from; j < to; j++) {
    const i = steps[j]!
    const length = nodes.lengths[i]
    const forward = sequences?.get(Number(nodes.names[i]))
    const bases =
      forward === undefined || forward.length !== length
        ? undefined
        : reversed[j] === 1
          ? reverseComplement(forward)
          : forward
    placeholder ||= nodes.placeholders?.[i] === 1
    unsequenced ||= bases === undefined
    parts.push(bases ?? '')
    bp += length ?? 0
  }
  const unread: UnreadBases | undefined =
    missingBp[k] !== 0
      ? 'missing'
      : to === from && ownBp[k] !== 0
        ? 'unattached'
        : (departures.breakAt?.[k] ?? -1) !== -1
          ? 'broken'
          : placeholder
            ? 'placeholder'
            : unsequenced
              ? 'unsequenced'
              : bp !== ownBp[k]
                ? 'short'
                : undefined
  return unread === undefined ? { bases: parts.join('') } : { unread }
}

// Departure `k`'s own bases, its contig's from hapStart for ownBp
export function departureBases(
  tables: Pick<GraphTables, 'nodes' | 'departures'>,
  sequences: ReadonlyMap<number, string> | undefined,
  k: number,
) {
  const read = departureBasesRead(tables, sequences, k)
  return 'bases' in read ? read.bases : undefined
}

export const sameBases = (own: string, contig: string) =>
  own.length === contig.length && own.toUpperCase() === contig.toUpperCase()
