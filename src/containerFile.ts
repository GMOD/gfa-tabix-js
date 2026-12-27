import {
  MissingSequenceError,
  refNameLookup,
  resolveRefName,
} from './refNames.ts'
import { once, raceAbort } from './walkContainer.ts'

import type { WalkContainer } from './walkContainer.ts'

/**
 * What a walk file and a coarse walk file answer alike: the header, once its
 * kind has read and checked it, and the reference sequences by name and length
 */
export abstract class ContainerFile<Header extends { references: string[] }> {
  protected readonly container: WalkContainer

  constructor(container: WalkContainer) {
    this.container = container
  }

  protected abstract readonly readHeader: () => Promise<Header>

  private readonly readLookup = once(async () =>
    refNameLookup(await this.container.sequences()),
  )

  // Drops every unit the file holds, which the next read of each fetches again
  clearCache() {
    this.container.clearCache()
  }

  // The header, read once for every caller: one caller giving up stops only
  // its own wait, and a read that fails is tried again by the next caller
  getHeader(opts: { signal?: AbortSignal } = {}) {
    return raceAbort(this.readHeader(), opts.signal)
  }

  // The reference sequences the file holds windows on
  getReferenceSequences(opts: { signal?: AbortSignal } = {}) {
    return raceAbort(this.container.sequences(), opts.signal)
  }

  /**
   * The file's sequence for `contig` on `sample`, or for `contig` as the file
   * spells it: `chr6` on `GRCh38` is `GRCh38#0#chr6`. Undefined when the file
   * holds neither.
   */
  async getSequenceName(
    sample: string,
    contig: string,
    opts: { signal?: AbortSignal } = {},
  ) {
    const lookup = await raceAbort(this.readLookup(), opts.signal)
    return resolveRefName(lookup, sample, contig)
  }

  // The length of `refName`, the file's name for it, as the directory or
  // the sequence's table states it; 0 for a sequence the file lacks
  async getSequenceLength(
    refName: string,
    opts: { signal?: AbortSignal } = {},
  ) {
    const [length = 0] = await raceAbort(
      this.container.lengths([refName]),
      opts.signal,
    )
    return length
  }

  /**
   * Each reference sequence's length, by the file's name for it, in the
   * directory's order. A directory with `#length` lines states them; for
   * one without, the tables are read together, those near each other by
   * one range request
   */
  async getSequenceLengths(opts: { signal?: AbortSignal } = {}) {
    const names = await this.getReferenceSequences(opts)
    const lengths = await raceAbort(this.container.lengths(names), opts.signal)
    return new Map(names.map((name, k) => [name, lengths[k] ?? 0]))
  }

  // The file's name for `refName` and the reference sample it was read on
  protected async resolve(
    refName: string,
    opts: { referenceSample?: string; signal?: AbortSignal },
  ) {
    const { signal } = opts
    const header = await this.getHeader({ signal })
    const sample = opts.referenceSample ?? header.references[0] ?? ''
    const name = await this.getSequenceName(sample, refName, { signal })
    if (name === undefined) {
      throw new MissingSequenceError(
        refName,
        sample,
        await this.getReferenceSequences({ signal }),
        this.container.noun,
      )
    }
    return { refName: name, sample }
  }
}
