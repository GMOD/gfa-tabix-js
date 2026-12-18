import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

import { expect, test } from 'vitest'

import { WalkFile } from '../src/walkFile.ts'

// A hosted walk file's events file read whole: every sequence at both
// levels, against the rows of the events file gunzipped in one piece.
// WALKS=<walk file path or URL> EVENTS=<its events file>, by default
// <WALKS>.events.gz
const walks = process.env.WALKS ?? ''
const events = process.env.EVENTS ?? `${walks}.events.gz`

const remote = walks.startsWith('http')

const reader = () =>
  remote
    ? new WalkFile({ walksUrl: walks, eventsUrl: events })
    : new WalkFile({ walksPath: walks, eventsPath: events })

async function rowsBySequence() {
  const bytes = remote
    ? new Uint8Array(await (await fetch(events)).arrayBuffer())
    : readFileSync(events)
  const counts = new Map<string, { cover: number; event: number }>()
  for (const line of gunzipSync(bytes).toString('utf8').split('\n')) {
    const [seq = '', , , kind] = line.split('\t')
    if (kind === 'cover' || kind === 'event') {
      const count = counts.get(seq) ?? { cover: 0, event: 0 }
      count[kind]++
      counts.set(seq, count)
    }
  }
  return counts
}

test.runIf(walks !== '')(
  'every sequence of the events file reads at both levels, pairs with the walk file and holds every row',
  async () => {
    const file = reader()
    const counts = await rowsBySequence()
    const sequences = await file.getReferenceSequences()
    const lengths = await file.getSequenceLengths()
    for (const refName of sequences) {
      const coarse = await file.getEvents(refName, { level: 'coarse' })
      const all = await file.getEvents(refName, { level: 'all' })
      const count = counts.get(refName) ?? { cover: 0, event: 0 }
      expect(coarse?.length, refName).toBe(lengths.get(refName))
      expect(all?.cover, refName).toEqual(coarse?.cover)
      expect(all?.cover.length, refName).toBe(count.cover)
      expect(all?.events.length, refName).toBe(count.event)
      const inAll = new Set(all?.events.map(e => JSON.stringify(e)))
      expect(
        coarse?.events.every(e => inAll.has(JSON.stringify(e))),
        refName,
      ).toBe(true)
      for (const [k, e] of (all?.events ?? []).entries()) {
        const before = all?.events[k - 1]
        expect(
          !before ||
            before.start < e.start ||
            (before.start === e.start && before.end <= e.end),
          refName,
        ).toBe(true)
      }
    }
  },
)
