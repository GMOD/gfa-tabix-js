import type { GraphTables } from './util.ts'
import type { WalkRuns } from './walkRuns.ts'

/**
 * The abridged walks a read reads in full: "auto", as many as fit; "all",
 * every walk; "none"; a list of PanSN prefixes, read first, with as many
 * others as fit after them; or `{ only }`, a list read with no others. An
 * empty list is "auto", and an empty `only` is "none".
 */
export type Unabridged =
  | 'auto'
  | 'all'
  | 'none'
  | readonly string[]
  | UnabridgedOnly

export interface UnabridgedOnly {
  readonly only: readonly string[]
}

/**
 * For counts and runs of a region a cut was made of: `sameAs` is that cut's
 * `abridged`, and the walks it read are read as it read them and no others,
 * whatever the budgets, so the counts and runs agree with the cut.
 */
export interface UnabridgedSameAs {
  readonly sameAs: Pick<AbridgedCut, 'replay' | 'region'>
}

// A walk's bp a read left hollow
// A walk with a stretch a read holds as placeholders: `bp` of them, of which
// `fragmentBp` lie on the walk's fragments and the rest only on its
// departures
export interface HollowStretch {
  name: string
  bp: number
  fragmentBp: number
}

/**
 * What a read did with an abridged walk: 'full', it read every step;
 * 'loadable', it left the walk hollow and knows nothing against naming its
 * haplotype in `unabridged` reading it here; 'crowded', it left the walk
 * hollow to make room for the walks it read in full, and read alone the walk
 * may fit the region; 'tooLarge', it knows the walk does not fit the region
 * even with no other walk in full; 'failed', the walk's detail could not be
 * read.
 */
export type WalkStatus = 'full' | 'loadable' | 'crowded' | 'tooLarge' | 'failed'

export type HollowStatus = Exclude<WalkStatus, 'full'>

// About how wide a region would read a walk that is too large, and whether a
// narrower region of a useful size does
export interface FitAdvice {
  fitsBp: number
  zoomHelps: boolean
}

/**
 * An abridged walk of a read: `bp` of it are hollow, 0 where it was read in
 * full, and `fragmentBp` of those lie on its fragments, the rest only on its
 * departures, which a drawing of the fragments alone cannot place;
 * `requestedAs` is the name in `unabridged` that asked for it, or its
 * haplotype under "all"; `error` is why a 'failed' walk could not be read;
 * and `advice` is for a 'tooLarge' walk read alone, asked for or not.
 */
export interface AbridgedWalk {
  name: string
  haplotype: string
  bp: number
  fragmentBp: number
  status: WalkStatus
  requestedAs?: string
  error?: unknown
  advice?: FitAdvice
}

export interface AbridgedRegion {
  refName: string
  start: number
  end: number
  context: number
  contained: boolean
  attachBp: number
}

/**
 * What `unabridged: { sameAs }` reads: `read`, the walks the read took, and
 * `windowOnly`, those of them it took at the region's tiles and left at the
 * tiles it fetched to attach.
 */
export interface AbridgedReplay {
  read: readonly string[]
  windowOnly: readonly string[]
}

/**
 * What a read did with the abridged walks of its region. `haplotypes` is how
 * many haplotypes the read holds, the reference aside. `requested` is what
 * `unabridged` asked for: "all", or the names of a list or of `only`, and no
 * name under "auto" and "none". `unmatched` are the names among them that
 * match no walk of the read. `advice` is set where a walk asked for is
 * 'tooLarge': `fitsBp` is about how wide a region would read it, and
 * `zoomHelps` is false where no narrower region of a useful size does.
 */
export interface AbridgedCut {
  walks: AbridgedWalk[]
  haplotypes: number
  requested: 'all' | readonly string[]
  unmatched: readonly string[]
  advice?: FitAdvice
  region: AbridgedRegion
  replay: AbridgedReplay
}

type Walks = Pick<AbridgedCut, 'walks'>

// The walks a read left hollow. A 'failed' walk with no hollow bp in the
// read is in `walks` for its error, and is not among them
export const hollowWalks = ({ walks }: Walks) =>
  walks.filter(
    (walk): walk is AbridgedWalk & { status: HollowStatus } =>
      walk.status !== 'full' && walk.bp > 0,
  )

export function groupedBy<T>(items: readonly T[], keyOf: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const held = groups.get(key) ?? []
    groups.set(key, held)
    held.push(item)
  }
  return groups
}

// The walks `unabridged` asked for, by name or by "all", that stayed hollow
export const missedWalks = (abridged: Walks) =>
  hollowWalks(abridged).filter(walk => walk.requestedAs !== undefined)

const statusOf = (statuses: HollowStatus[]): HollowStatus =>
  statuses.every(status => status === 'failed')
    ? 'failed'
    : statuses.every(status => status === 'loadable')
      ? 'loadable'
      : statuses.includes('crowded') && !statuses.includes('tooLarge')
        ? 'crowded'
        : 'tooLarge'

// The hollow walks summed by haplotype, for a list with one row a haplotype
export function hollowByHaplotype(abridged: Walks) {
  const byHaplotype = groupedBy(hollowWalks(abridged), walk => walk.haplotype)
  return Array.from(byHaplotype, ([haplotype, walks]) => ({
    haplotype,
    bp: walks.reduce((sum, walk) => sum + walk.bp, 0),
    status: statusOf(walks.map(walk => walk.status)),
    walks,
  }))
}

/**
 * The haplotypes `previous` read in full that `next` leaves hollow, such as
 * those a load pushed out to make room
 */
export function displacedSince(
  previous: Pick<AbridgedCut, 'replay'>,
  next: Walks,
) {
  const partly = new Set(previous.replay.windowOnly)
  const before = new Set(previous.replay.read.filter(name => !partly.has(name)))
  return [
    ...new Set(
      hollowWalks(next)
        .filter(walk => before.has(walk.name))
        .map(walk => walk.haplotype),
    ),
  ]
}

export function abridgedWalks({ nodes, walks, departures }: GraphTables) {
  const byName = new Map<string, Set<number>>()
  const onWalks = new Map<string, Set<number>>()
  const add = (
    into: Map<string, Set<number>>,
    name: string,
    steps: Int32Array,
  ) => {
    const held = into.get(name) ?? new Set<number>()
    for (const i of steps) {
      if (nodes.placeholders?.[i] === 1) {
        held.add(i)
      }
    }
    into.set(name, held)
  }
  walks.names.forEach((name, p) => {
    const steps = walks.steps.subarray(walks.offsets[p], walks.offsets[p + 1])
    add(byName, name, steps)
    add(onWalks, name, steps)
  })
  departures.names.forEach((name, k) => {
    add(
      byName,
      name,
      departures.steps.subarray(
        departures.offsets[k],
        departures.offsets[k + 1],
      ),
    )
  })
  const bpOf = (held: Set<number> | undefined) => {
    let bp = 0
    for (const i of held ?? []) {
      bp += nodes.lengths[i]!
    }
    return bp
  }
  const found: HollowStretch[] = []
  for (const [name, held] of byName) {
    const bp = bpOf(held)
    if (bp > 0) {
      found.push({ name, bp, fragmentBp: bpOf(onWalks.get(name)) })
    }
  }
  return found
}

export function abridgedRuns({ walks, stretches }: WalkRuns) {
  const byName = new Map<string, number>()
  walks.names.forEach((name, p) => {
    let bp =
      (walks.leadLoaded[p] === 0 ? walks.leadBp[p]! : 0) +
      (walks.tailLoaded[p] === 0 ? walks.tailBp[p]! : 0)
    for (let s = walks.offsets[p]!; s < walks.offsets[p + 1]!; s++) {
      bp += stretches.loaded[s] === 0 ? stretches.offBefore[s]! : 0
    }
    byName.set(name, (byName.get(name) ?? 0) + bp)
  })
  return Array.from(byName, ([name, bp]): HollowStretch => ({
    name,
    bp,
    fragmentBp: bp,
  })).filter(walk => walk.bp > 0)
}

const LONE_TOKENS = new Map<string, Unabridged>([
  ['auto', 'auto'],
  ['all', 'all'],
  ['none', 'none'],
  ['true', 'all'],
  ['false', 'none'],
])

const namesOf = (names: readonly string[]) => [
  ...new Set(names.map(name => name.trim()).filter(name => name !== '')),
]

const listOf = (names: readonly string[]) => {
  const list = namesOf(names)
  return list.length > 0 ? list : 'auto'
}

const readFlat = (text: string) =>
  LONE_TOKENS.get(text.toLowerCase()) ?? listOf(text.split(','))

/**
 * `unabridged` as a flag, a URL key or a config value states it: a lone
 * `auto`, `all` or `none` in any case is that, `true` is "all" and `false`
 * "none", a string of names split on commas and a list are the names alone,
 * and nothing, or no name, is "auto".
 */
export function readUnabridged(
  value: string | boolean | readonly string[] | null | undefined,
): Unabridged {
  return value === null || value === undefined
    ? 'auto'
    : typeof value === 'boolean'
      ? value
        ? 'all'
        : 'none'
      : typeof value === 'string'
        ? readFlat(value.trim())
        : listOf(value)
}
