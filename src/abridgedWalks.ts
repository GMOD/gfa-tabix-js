import { panSNHaplotypeOrSample } from './util.ts'

import type { GraphTables } from './util.ts'
import type { WalkRuns } from './walkRuns.ts'

export type Unabridged = 'auto' | boolean | readonly string[]

export interface AbridgedWalk {
  name: string
  bp: number
}

// Why a walk is hollow: 'size', to keep the cut within its budgets, or
// 'unread', its sequence could not be read
export type HollowReason = 'size' | 'unread'

/**
 * A walk a cut left hollow: `bp` of it drawn as length only, the `haplotype`
 * a host labels it by, whether asking for that haplotype by name would read
 * it in full in this region, and why it is hollow.
 */
export interface HollowWalk extends AbridgedWalk {
  haplotype: string
  loadable: boolean
  reason: HollowReason
}

/**
 * A name asked for in full that stays hollow: `name` as the list gave it, or
 * a haplotype under `true`, the hollow `haplotypes` it covers, and why.
 */
export interface MissedName {
  name: string
  haplotypes: string[]
  reason: HollowReason
}

/**
 * The walks asked for in full, by a list's names or by `true`, where `all`
 * is true, that stay hollow. `fitsBp` is about how wide a region reads those
 * missed for their size, and `zoomHelps` is false where no narrower region
 * of a useful size does.
 */
export interface MissedWalks {
  names: MissedName[]
  all: boolean
  fitsBp: number
  zoomHelps: boolean
}

/**
 * What a cut left hollow. `hollowHaplotypes` of the `haplotypes` in the cut,
 * the reference aside, have a hollow stretch. `inFull` are the walks it read
 * in full, which counts and runs take to read exactly those. `unread` are
 * the walks whose detail could not be read or failed its checks, each with
 * the error.
 */
export interface AbridgedCut {
  hollow: HollowWalk[]
  hollowHaplotypes: number
  haplotypes: number
  inFull: string[]
  unread: { name: string; error: unknown }[]
  missed?: MissedWalks
}

export type WalkApp = 'panbandage' | 'pantubemap' | 'plugin'

type Label = (name: string) => string

const asNamed: Label = name => name

export function abridgedWalks({ nodes, walks, departures }: GraphTables) {
  const byName = new Map<string, Set<number>>()
  const add = (name: string, steps: Int32Array) => {
    const held = byName.get(name) ?? new Set<number>()
    for (const i of steps) {
      if (nodes.placeholders?.[i] === 1) {
        held.add(i)
      }
    }
    byName.set(name, held)
  }
  walks.names.forEach((name, p) => {
    add(name, walks.steps.subarray(walks.offsets[p], walks.offsets[p + 1]))
  })
  departures.names.forEach((name, k) => {
    add(
      name,
      departures.steps.subarray(
        departures.offsets[k],
        departures.offsets[k + 1],
      ),
    )
  })
  const found: AbridgedWalk[] = []
  for (const [name, held] of byName) {
    let bp = 0
    for (const i of held) {
      bp += nodes.lengths[i]!
    }
    if (bp > 0) {
      found.push({ name, bp })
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
  return Array.from(byName, ([name, bp]): AbridgedWalk => ({
    name,
    bp,
  })).filter(walk => walk.bp > 0)
}

export function hollowHaplotypes({ hollow }: Pick<AbridgedCut, 'hollow'>) {
  const byHaplotype = new Map<
    string,
    { haplotype: string; bp: number; loadable: boolean; reason: HollowReason }
  >()
  for (const { haplotype, bp, loadable, reason } of hollow) {
    const held = byHaplotype.get(haplotype) ?? {
      haplotype,
      bp: 0,
      loadable,
      reason,
    }
    byHaplotype.set(haplotype, held)
    held.bp += bp
    held.loadable &&= loadable
    held.reason =
      held.reason === 'unread' && reason === 'unread' ? 'unread' : 'size'
  }
  return [...byHaplotype.values()]
}

/**
 * The haplotypes `previous` read in full that `next` leaves hollow, such as
 * those a load pushed out to make room
 */
export function displacedSince(
  previous: Pick<AbridgedCut, 'inFull'>,
  next: Pick<AbridgedCut, 'hollow'>,
) {
  const before = new Set(previous.inFull)
  return [
    ...new Set(
      next.hollow
        .filter(walk => before.has(walk.name))
        .map(walk => walk.haplotype),
    ),
  ]
}

const LONE_TOKENS = new Map<string, Unabridged>([
  ['auto', 'auto'],
  ['true', true],
  ['false', false],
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
 * `auto`, `true` or `false` in any case is that, a string of names split on
 * commas and a list are the names alone, and nothing, or no name, is "auto".
 */
export function readUnabridged(
  value: string | boolean | readonly string[] | null | undefined,
): Unabridged {
  return value === null || value === undefined
    ? 'auto'
    : typeof value === 'boolean'
      ? value
      : typeof value === 'string'
        ? readFlat(value.trim())
        : listOf(value)
}

export function bpReadout(bp: number) {
  const scaled = (unit: number) => (bp / unit).toFixed(bp < unit * 9.95 ? 1 : 0)
  return bp < 1000
    ? `${Math.round(bp)} bp`
    : bp < 999_500
      ? `${scaled(1000)} kb`
      : `${scaled(1_000_000)} Mb`
}

function sizeReadout(bp: number) {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(bp, 1))) - 1)
  return bpReadout(Math.max(1, Math.floor(bp / unit) * unit))
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

export const LENGTH_ONLY_TEXT = 'length only'

export const LENGTH_ONLY_HEADER_TEXT = 'Length only'

export const ALWAYS_IN_FULL_TEXT = 'Always read in full:'

export const ONE_WIDTH_NOTE_TEXT =
  'one width: some haplotypes are length only here'

export const HOLLOW_DETAILS_BODY_TEXT =
  'Only the length of this stretch was read, to keep the region quick to open.'

const cannotReadText = (reason: HollowReason, where: string) =>
  reason === 'unread'
    ? 'sequence could not be read'
    : `too large to read ${where}`

export const hollowKeyText = (
  medium: 'app' | 'print',
  loadable: boolean,
  reason: HollowReason,
) =>
  medium === 'print'
    ? `${LENGTH_ONLY_TEXT}: sequence not read`
    : loadable
      ? `${LENGTH_ONLY_TEXT}: sequence not read yet`
      : `${LENGTH_ONLY_TEXT}: ${cannotReadText(reason, 'here')}`

export const hollowCountText = ({
  hollowHaplotypes: n,
  haplotypes,
}: Pick<AbridgedCut, 'hollowHaplotypes' | 'haplotypes'>) =>
  `${n} of ${haplotypes} haplotypes`

export const hollowMarkText = (bp: number) =>
  `${bpReadout(bp)} · ${LENGTH_ONLY_TEXT}`

export const offReferenceKeyText = (ref: string) =>
  `sequence not on ${ref}'s path`

export const hollowHoverText = (
  label: string,
  bp: number,
  loadable: boolean,
  reason: HollowReason,
) =>
  `${label}: ${bpReadout(bp)} here, ${loadable ? 'not read yet' : cannotReadText(reason, 'in this region')}`

export const hollowHoverActionText = (
  label: string,
  app: Exclude<WalkApp, 'pantubemap'>,
) =>
  app === 'plugin'
    ? `Right-click to load ${label} in full`
    : `Click for details and Load ${label} in full`

export const hollowDetailsTitleText = (
  label: string,
  bp: number,
  loadable: boolean,
  reason: HollowReason,
) =>
  `${label}: ${bpReadout(bp)} ${loadable ? 'not read yet' : reason === 'unread' ? 'could not be read' : 'too large to read in this region'}`

export const loadInFullText = (label: string) => `Load ${label} in full`

export const loadAllInFullText = (n: number) => `Load all ${n} in full`

export const loadingText = (label: string) => `Loading ${label}…`

export const tooLargeHereText = (label: string) =>
  `${label} is too large to read here`

export const sequenceUnreadText = (label: string) =>
  `${label}'s sequence could not be read`

// The message of the error that left a walk unread, for a sub-line
export const unreadErrorText = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : ''

export const loadedInFullText = (label: string, displaced = 0) =>
  displaced > 0
    ? `Loaded ${label} in full. To make room, ${displaced} other ${plural(displaced, 'haplotype is', 'haplotypes are')} length only now`
    : `Loaded ${label} in full`

export const notReadYetText = (bp: number) => `${bpReadout(bp)} not read yet`

export const askedForText = (label: string, missed?: HollowReason) =>
  missed === 'unread'
    ? `${label} (could not be read)`
    : missed === 'size'
      ? `${label} (too large here)`
      : label

export const removeAskedText = (label: string) =>
  `Show ${label} as length only again`

const others = (k: number) => `${k} ${plural(k, 'other', 'others')}`

type Missing = Pick<AbridgedCut, 'haplotypes' | 'missed' | 'unread'>

type Missed = Missing & { missed: MissedWalks }

const listed = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : names.length <= 3
      ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      : `${names[0]} and ${others(names.length - 1)}`

const tooLargeOf = ({ missed }: Missed) =>
  missed.names.filter(name => name.reason === 'size')

const unreadOf = ({ missed }: Missed) =>
  missed.names.filter(name => name.reason === 'unread')

const tooLargeCount = (abridged: Missed) => {
  const names = tooLargeOf(abridged)
  return abridged.missed.all
    ? new Set(names.flatMap(name => name.haplotypes)).size
    : names.length
}

function tooLargeSentence(abridged: Missed, label: Label) {
  const names = tooLargeOf(abridged).map(name => label(name.name))
  const together = names.length > 1
  return names.length === 0
    ? ''
    : abridged.missed.all
      ? `Not every haplotype can be read in full here: ${tooLargeCount(abridged)} of ${abridged.haplotypes} stay ${LENGTH_ONLY_TEXT}.`
      : `${listed(names)} ${together ? 'are' : 'is'} too large to read in full here${together ? ' together' : ''}, so ${together ? 'they stay' : 'it stays'} ${LENGTH_ONLY_TEXT}.`
}

function unreadSentence(abridged: Missed, label: Label) {
  const names = unreadOf(abridged)
  const covered = new Set(names.flatMap(name => name.haplotypes))
  const error = abridged.unread.find(walk =>
    covered.has(panSNHaplotypeOrSample(walk.name)),
  )?.error
  const message = unreadErrorText(error)
  const why = message === '' ? '' : ` (${message})`
  const who = names.map(name => label(name.name))
  return who.length === 0
    ? ''
    : who.length === 1
      ? `${sequenceUnreadText(who[0] ?? '')}${why}, so it stays ${LENGTH_ONLY_TEXT}.`
      : `The sequence of ${listed(who)} could not be read${why}, so they stay ${LENGTH_ONLY_TEXT}.`
}

const sentences = (...parts: string[]) =>
  parts.filter(part => part !== '').join(' ')

export function missedAdviceText(abridged: Missed, app: WalkApp) {
  const { missed } = abridged
  const count = tooLargeCount(abridged)
  const read = `to read ${plural(count, 'it', 'them')}.`
  return count === 0
    ? ''
    : missed.zoomHelps
      ? app === 'plugin'
        ? `Zoom in to about ${sizeReadout(missed.fitsBp)} ${read}`
        : `Open a region of about ${sizeReadout(missed.fitsBp)} or smaller ${read}`
      : app === 'pantubemap'
        ? 'No smaller region would fit.'
        : `Show fewer haplotypes ${read}`
}

export function missedText(abridged: Missing, app: WalkApp, label = asNamed) {
  const { missed } = abridged
  const asked = missed ? { ...abridged, missed } : undefined
  return asked
    ? sentences(
        tooLargeSentence(asked, label),
        missedAdviceText(asked, app),
        unreadSentence(asked, label),
      )
    : undefined
}

export const missedErrorText = (abridged: Missed, label = asNamed) =>
  sentences(
    tooLargeSentence(abridged, label),
    tooLargeCount(abridged) === 0
      ? ''
      : abridged.missed.zoomHelps
        ? 'Use a smaller region.'
        : 'Show fewer haplotypes.',
    unreadSentence(abridged, label),
  )

export function hollowMessageText(
  abridged: Pick<AbridgedCut, 'hollow' | 'hollowHaplotypes' | 'haplotypes'>,
  region: string,
  label = asNamed,
) {
  const { hollowHaplotypes: n, haplotypes } = abridged
  const held = hollowHaplotypes(abridged)
  const shown = held.slice(0, 5)
  return [
    `${n} of ${haplotypes} haplotypes ${plural(n, 'is', 'are')} drawn as ${LENGTH_ONLY_TEXT} over ${region}: the sequence there was not read, to keep the cut small.`,
    ...shown.map(
      ({ haplotype, bp }) => `- ${label(haplotype)}: ${bpReadout(bp)}`,
    ),
    ...(held.length > shown.length
      ? [`- and ${held.length - shown.length} more`]
      : []),
    `unabridged = c("${held[0]?.haplotype ?? ''}") reads the ones you name; unabridged = TRUE reads every one and can be slow.`,
  ].join('\n')
}

export function hollowNoteText(
  abridged: Pick<AbridgedCut, 'hollow' | 'hollowHaplotypes' | 'haplotypes'>,
  label = asNamed,
) {
  const { hollowHaplotypes: n, haplotypes } = abridged
  const held = hollowHaplotypes(abridged)
  const first = held[0]?.haplotype ?? ''
  return `note: ${n} of ${haplotypes} haplotypes ${plural(n, 'is', 'are')} drawn as ${LENGTH_ONLY_TEXT} (${label(first)}${held.length > 1 ? ` and ${others(held.length - 1)}` : ''}). --unabridged ${first} reads the ones you name.`
}

export const docsFirstMentionText = (label: string) =>
  `Where haplotypes carry long extra sequence, such as a repeat array, a region can be too large to read whole. The viewer reads as many haplotypes in full as it can and draws the rest of that sequence as hollow marks that show only its length. ${loadInFullText(label)} reads one.`
