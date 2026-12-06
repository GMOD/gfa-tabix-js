import { groupedBy, hollowByHaplotype, missedWalks } from './abridgedWalks.ts'
import { panSNHaplotype, panSNMatchesPrefix, panSNSample } from './util.ts'

import type { AbridgedCut, FitAdvice, HollowStatus } from './abridgedWalks.ts'

export type WalkApp = 'panbandage' | 'pantubemap' | 'plugin'

type Label = (name: string) => string

const asNamed: Label = name => name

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

const FOR_ROOM = 'to make room for the others'

export const hollowDetailsBodyText = (status: HollowStatus) =>
  status === 'loadable'
    ? 'Only the length of this stretch was read, to keep the region quick to open.'
    : status === 'crowded'
      ? 'Only the length of this stretch was read, to make room for the haplotypes read in full. Read alone, this haplotype would likely fit here.'
      : status === 'tooLarge'
        ? 'Only the length of this stretch was read: it is too large to read in this region.'
        : 'Only the length of this stretch is drawn: its sequence could not be read.'

const cannotReadText = (status: HollowStatus, where: string) =>
  status === 'failed'
    ? 'sequence could not be read'
    : status === 'crowded'
      ? `not read, ${FOR_ROOM}`
      : `too large to read ${where}`

export const hollowKeyText = (medium: 'app' | 'print', status: HollowStatus) =>
  medium === 'print'
    ? `${LENGTH_ONLY_TEXT}: sequence not read`
    : status === 'loadable'
      ? `${LENGTH_ONLY_TEXT}: sequence not read yet`
      : `${LENGTH_ONLY_TEXT}: ${cannotReadText(status, 'here')}`

type Hollow = Pick<AbridgedCut, 'walks' | 'haplotypes'>

export const hollowCountText = (abridged: Hollow) =>
  `${hollowByHaplotype(abridged).length} of ${abridged.haplotypes} haplotypes`

export const hollowMarkText = (bp: number) =>
  `${bpReadout(bp)} · ${LENGTH_ONLY_TEXT}`

export const offReferenceKeyText = (ref: string) =>
  `sequence not on ${ref}'s path`

export const hollowHoverText = (
  label: string,
  bp: number,
  status: HollowStatus,
  medium: 'app' | 'print' = 'app',
) =>
  `${label}: ${bpReadout(bp)} here, ${
    medium === 'print'
      ? 'not read'
      : status === 'loadable'
        ? 'not read yet'
        : cannotReadText(status, 'in this region')
  }`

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
  status: HollowStatus,
) =>
  `${label}: ${bpReadout(bp)} ${
    status === 'loadable'
      ? 'not read yet'
      : status === 'crowded'
        ? `not read, ${FOR_ROOM}`
        : status === 'failed'
          ? 'could not be read'
          : 'too large to read in this region'
  }`

export const hollowTotalText = (
  bp: number,
  status: HollowStatus,
  medium: 'app' | 'print' = 'app',
) =>
  `${bpReadout(bp)} not read${
    medium === 'print'
      ? ' across the region'
      : status === 'loadable'
        ? ' yet across the region'
        : status === 'crowded'
          ? ` across the region, ${FOR_ROOM}`
          : status === 'failed'
            ? ' across the region: its sequence could not be read'
            : ' across the region: too large to read here'
  }`

export const loadInFullText = (label: string) => `Load ${label} in full`

export const loadAllInFullText = (n: number) => `Load all ${n} in full`

export const loadingText = (label: string) => `Loading ${label}…`

export const tooLargeHereText = (label: string) =>
  `${label} is too large to read here`

export const crowdedHereText = (label: string) =>
  `${label} was not read here, ${FOR_ROOM}`

export const CROWDED_ADVICE_TEXT = 'Read fewer haplotypes in full to read it.'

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

export const askedForText = (
  label: string,
  missed?: Exclude<HollowStatus, 'loadable'>,
) =>
  missed === 'failed'
    ? `${label} (could not be read)`
    : missed === 'tooLarge'
      ? `${label} (too large here)`
      : missed === 'crowded'
        ? `${label} (no room beside the others)`
        : label

export const removeAskedText = (label: string) =>
  `Show ${label} as length only again`

// The entry of the asked-for list under `unabridged: 'all'`, and what
// removing it does: the read goes back to "auto"
export const ALL_ASKED_TEXT = 'every haplotype'

export const REMOVE_ALL_ASKED_TEXT = 'Read as many haplotypes in full as fit'

const others = (k: number) => `${k} ${plural(k, 'other', 'others')}`

type Missing = Pick<
  AbridgedCut,
  'walks' | 'haplotypes' | 'requested' | 'advice'
>

const listed = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : names.length <= 3
      ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      : `${names[0]} and ${others(names.length - 1)}`

// The names asked for that stayed hollow, in the order asked, or under "all"
// the haplotypes, each with the haplotypes it covers: failed where every walk
// under it could not be read, crowded where every other walk was left hollow
// only for room, and else too large
function missedNames(abridged: Missing) {
  const missed = missedWalks(abridged)
  const groups =
    abridged.requested === 'all'
      ? [...groupedBy(missed, walk => walk.haplotype)]
      : [...new Set(abridged.requested)].map(
          (name): [string, typeof missed] => [
            name,
            missed.filter(walk => panSNMatchesPrefix(walk.name, name)),
          ],
        )
  return groups
    .filter(([, walks]) => walks.length > 0)
    .map(([name, walks]) => ({
      name,
      haplotypes: [...new Set(walks.map(walk => walk.haplotype))],
      failed: walks.every(walk => walk.status === 'failed'),
      crowded: walks.every(
        walk => walk.status === 'crowded' || walk.status === 'failed',
      ),
      error: walks.find(walk => walk.error !== undefined)?.error,
    }))
}

const tooLargeOf = (abridged: Missing) =>
  missedNames(abridged).filter(name => !name.crowded)

const crowdedOf = (abridged: Missing) =>
  missedNames(abridged).filter(name => name.crowded && !name.failed)

const failedOf = (abridged: Missing) =>
  missedNames(abridged).filter(name => name.failed)

const countOf = (abridged: Missing, names: ReturnType<typeof missedNames>) =>
  abridged.requested === 'all'
    ? new Set(names.flatMap(name => name.haplotypes)).size
    : names.length

const tooLargeCount = (abridged: Missing) =>
  countOf(abridged, tooLargeOf(abridged))

const crowdedCount = (abridged: Missing) =>
  countOf(abridged, crowdedOf(abridged))

function tooLargeSentence(abridged: Missing, label: Label) {
  const names = tooLargeOf(abridged).map(name => label(name.name))
  const together = names.length > 1
  const missing = countOf(abridged, [
    ...tooLargeOf(abridged),
    ...crowdedOf(abridged),
  ])
  return abridged.requested === 'all'
    ? missing === 0
      ? ''
      : `Not every haplotype can be read in full here: ${missing} of ${abridged.haplotypes} stay ${LENGTH_ONLY_TEXT}.`
    : names.length === 0
      ? ''
      : `${listed(names)} ${together ? 'are' : 'is'} too large to read in full here${together ? ' together' : ''}, so ${together ? 'they stay' : 'it stays'} ${LENGTH_ONLY_TEXT}.`
}

function crowdedSentence(abridged: Missing, label: Label) {
  const names = crowdedOf(abridged).map(name => label(name.name))
  return abridged.requested === 'all' || names.length === 0
    ? ''
    : `${listed(names)} ${names.length > 1 ? 'stay' : 'stays'} ${LENGTH_ONLY_TEXT} to make room for the haplotypes read in full.`
}

const crowdedAdviceText = (abridged: Missing) => {
  const count = crowdedCount(abridged)
  return count === 0 ||
    (abridged.requested === 'all' && tooLargeCount(abridged) > 0)
    ? ''
    : `Read fewer haplotypes in full to read ${plural(count, 'it', 'them')}.`
}

function unreadSentence(abridged: Missing, label: Label) {
  const names = failedOf(abridged)
  const message = unreadErrorText(
    names.find(name => name.error !== undefined)?.error,
  )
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

// What to do about `advice`, as each app words it, `to` what end
const adviceText = (advice: FitAdvice, app: WalkApp, to: string) =>
  advice.zoomHelps
    ? app === 'plugin'
      ? `Zoom in to about ${sizeReadout(advice.fitsBp)} ${to}`
      : `Open a region of about ${sizeReadout(advice.fitsBp)} or smaller ${to}`
    : app === 'pantubemap'
      ? 'No smaller region would fit.'
      : `Show fewer haplotypes ${to}`

function tooLargeAdviceOf(abridged: Missing, app: WalkApp) {
  const { advice } = abridged
  const count = tooLargeCount(abridged)
  const which =
    abridged.requested === 'all' && crowdedCount(abridged) > 0
      ? `the ${count === 1 ? 'one' : count} too large here`
      : plural(count, 'it', 'them')
  return count === 0 || advice === undefined
    ? ''
    : adviceText(advice, app, `to read ${which}.`)
}

export const missedAdviceText = (abridged: Missing, app: WalkApp) =>
  sentences(tooLargeAdviceOf(abridged, app), crowdedAdviceText(abridged))

// The sub-line for one walk that is too large to read here, asked for or not
export const tooLargeAdviceText = (advice: FitAdvice, app: WalkApp) =>
  adviceText(advice, app, 'to read it.')

// What to do about a region too large to read, from a RegionTooLargeError's
// `fitsBp` and `zoomHelps`, for an app where zooming does not read again
export const regionTooLargeText = (advice: FitAdvice, app: WalkApp) =>
  adviceText(advice, app, 'to see the graph.')

export const missedText = (abridged: Missing, app: WalkApp, label = asNamed) =>
  missedWalks(abridged).length > 0
    ? sentences(
        tooLargeSentence(abridged, label),
        tooLargeAdviceOf(abridged, app),
        crowdedSentence(abridged, label),
        crowdedAdviceText(abridged),
        unreadSentence(abridged, label),
      )
    : undefined

export const missedErrorText = (abridged: Missing, label = asNamed) =>
  sentences(
    tooLargeSentence(abridged, label),
    tooLargeCount(abridged) === 0
      ? ''
      : abridged.advice?.zoomHelps === true
        ? 'Use a smaller region.'
        : 'Show fewer haplotypes.',
    crowdedSentence(abridged, label),
    crowdedAdviceText(abridged) === '' ? '' : 'Read fewer haplotypes in full.',
    unreadSentence(abridged, label),
  )

const eitherOf = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : names.length <= 3
      ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
      : `${names[0]} or ${others(names.length - 1)}`

// A sample, haplotype and sequence to name, from the first walk by name that
// has all three, so every read of a view gives the same
function namingExamples(abridged: Pick<AbridgedCut, 'walks'>) {
  const [walk] = abridged.walks
    .filter(({ name }) => panSNHaplotype(name) !== undefined)
    .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const sequence = walk?.name ?? 'HG002#1#chr6'
  return {
    sample: panSNSample(sequence),
    haplotype: panSNHaplotype(sequence) ?? 'HG002#1',
    sequence,
  }
}

// The names `unabridged` asked for that match no walk of the read, such as a
// misspelt sample, and how to name one; `region` is where the print form
// says the read was, such as `chr6:1-30`
export function unmatchedText(
  abridged: Pick<AbridgedCut, 'unmatched' | 'walks'>,
  medium: 'app' | 'print' = 'app',
  region = 'here',
) {
  const { unmatched } = abridged
  const n = unmatched.length
  const { sample, haplotype, sequence } = namingExamples(abridged)
  return n === 0
    ? undefined
    : medium === 'print'
      ? `No haplotype over ${region} matches ${eitherOf(unmatched.map(name => `"${name}"`))} in unabridged: name each by sample ("${sample}"), haplotype ("${haplotype}") or sequence ("${sequence}")`
      : `No haplotype here matches ${eitherOf(unmatched)}. Name a sample, such as ${sample}, a haplotype, such as ${haplotype}, or a sequence, such as ${sequence}.`
}

export function hollowMessageText(
  abridged: Hollow,
  region: string,
  label = asNamed,
) {
  const { haplotypes } = abridged
  const held = hollowByHaplotype(abridged)
  const n = held.length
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

export function hollowNoteText(abridged: Hollow, label = asNamed) {
  const { haplotypes } = abridged
  const held = hollowByHaplotype(abridged)
  const n = held.length
  const first = held[0]?.haplotype ?? ''
  return `note: ${n} of ${haplotypes} haplotypes ${plural(n, 'is', 'are')} drawn as ${LENGTH_ONLY_TEXT} (${label(first)}${held.length > 1 ? ` and ${others(held.length - 1)}` : ''}). --unabridged ${first} reads the ones you name.`
}

export const docsFirstMentionText = (label: string) =>
  `Where haplotypes carry long extra sequence, such as a repeat array, a region can be too large to read whole. The viewer reads as many haplotypes in full as it can and draws the rest of that sequence as hollow marks that show only its length. ${loadInFullText(label)} reads one.`
