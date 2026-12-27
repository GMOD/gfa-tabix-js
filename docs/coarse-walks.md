# Coarse walk files

A coarse walk file sits beside a walk file and holds the same walks without
their changes under 1 kb. `gfa-to-tabix coarse` writes it, as
`<walk file>.coarse.gz` and `<walk file>.coarse.gz.idx`. Read it to draw
haplotypes over megabases, where the walk file's tiles take seconds to minutes
to read.

`CoarseWalksFile` reads one. It returns [runs](runs.md) for a caller that folds
them: that draws the changes of some number of bp or more and leaves out the
rest.

```ts
import { CoarseWalksFile, WalkFile } from '@gmod/gfa-tabix'

const walks = new WalkFile({ walksUrl })
const coarse = new CoarseWalksFile({
  coarseUrl: `${walksUrl}.coarse.gz`,
  walks,
})
const { apart } = await coarse.getHeader()
const runs = await coarse.getRunsForRange('chr22', 20_000_000, 30_000_000, {
  threshold: 5000,
  haplotypes: ['HG002#1', 'HG002#2'],
})
```

| Term      | Meaning                                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------------------- |
| Change    | A place where a walk leaves the reference and rejoins it                                                         |
| Fold      | To draw the changes of a threshold in bp or more, and leave out the rest                                         |
| Floor     | The bp under which the writer took changes out, `floor`                                                          |
| Directory | A file's `.idx`                                                                                                  |
| Own bp    | Sequence of the walk between the two places where it leaves and rejoins the reference                            |
| Contained | A read with `contained: true`, which splits a walk where it goes off the window ([Runs](runs.md#contained-runs)) |

## What it may be used for

- Some changes under `floor` in the file are made up. The writer adds them so
  that the ends of the longer changes stay in place. The file does not mark them
- So `getRunsForRange` needs a `threshold`, the bp the caller folds at, and
  rejects one under `floor`. It does not fold: the runs it returns hold every
  change in the file. Never draw one under the threshold
- A fold has to join changes that lie near each other by the distance the writer
  joined them by, which is the header's `apart`. Compare it with the distance
  your fold uses, and refuse the file where they differ. The reader can't check
  this
- There is no call for a cut, a graph, counts, forms, reference nodes, sequences
  or events. The file would answer each of them wrongly, so read them from the
  walk file

## Opening a coarse walk file

| Option                                                 | Meaning                                                                          |
| ------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `coarseUrl`, `coarsePath`, `coarseFilehandle`          | The file, by one of these                                                        |
| `coarseIdxUrl`, `coarseIdxPath`, `coarseIdxFilehandle` | Its directory; by default the file plus `.idx`, which a `coarseFilehandle` needs |
| `walks`                                                | The `WalkFile` it should have been made from                                     |
| `maxCacheBytes`, `cacheIdleTimeoutMs`, `cacheBudget`   | As for a `WalkFile` ([Caching](caching.md))                                      |

- Pass `walks` wherever you have the walk file. Every call then rejects with a
  `CoarsePairingError` where the coarse file was made from another walk file, or
  from an earlier build of it. Without `walks` nothing is compared
- `walks` costs one request, for the walk file's directory. The `WalkFile` keeps
  the directory, so its own calls do not read it again
- Nothing looks for a coarse file that the caller did not name

## Calls

| Call                                                         | Returns                                                                                       |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `getHeader()`                                                | `tile`, `floor`, `apart`, `nRuns`, `walks`, `references`, `haplotypes`, `holes` and `leftout` |
| `getRunsForRange(refName, start, end, options)`              | The runs                                                                                      |
| `getBytesForRange(refName, start, end, options)`             | The compressed bytes those runs read, without reading them                                    |
| `getReferenceSequences()`, `getSequenceName(sample, contig)` | As a `WalkFile`'s                                                                             |
| `getSequenceLength(refName)`, `getSequenceLengths()`         | As a `WalkFile`'s                                                                             |
| `clearCache()`                                               | Nothing. Drops the units held                                                                 |

- `nRuns` is how many runs of N in the assemblies the walks were ended at. With
  it stated, a departure that has no `nBp` is not a gap
- `walks` in the header is the hash of the directory of the walk file it was
  made from. `WalkFile.getDirectoryHash()` gives the hash to compare it with
- `getRunsForRange` takes `threshold` and, as a `WalkFile`'s does, `haplotypes`,
  `context`, `contained`, `byteBudget`, `departureByteBudget`, `budgetNames`,
  `referenceSample` and `signal`. The budgets' defaults suit a browser window.
  Pass `Infinity` for both to read a whole chromosome
- `ownRuns(runs)` works on the runs. Use its rows of the threshold or more

## How the runs differ from the walk file's

| Field                                  | In a coarse walk file                                                                           |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Places on the reference                | Exact                                                                                           |
| Changes of `floor` or more             | Exact, with their own bp, `missingBp` and `nBp`                                                 |
| Changes under `floor`                  | May be made up, and most are missing                                                            |
| `starts`, `ends`, `hapStarts`          | Off by less than three times `floor`. Exact at a gap, a turn or an end of the walk's line       |
| `drawn`                                | Up to a node past the window and its context at each end, and its nodes are longer: to 8,192 bp |
| `reference.names`                      | Ids of no node of the graph                                                                     |
| `leadBp`, `tailBp` of a contained read | At most `context` ([below](#own-sequence-past-the-window))                                      |
| `abridged`                             | Absent. Every walk is read whole                                                                |

### Near the edge of the drawn stretch

Both files widen the window and its context to whole nodes, and their nodes end
at other places. So `drawn` ends less than a node apart in the two, and a node
of the reference in a coarse file is at most 8,192 bp, or as long as the walk
file's own node where that is longer. Two things follow for a fold:

- A change that the edge cuts can be whole in one and cut in the other
- A fold compares the reference left between a place and the edge with its
  threshold. graph-fold draws a walk's end only where the reference goes on for
  the threshold or more past it. So a real end less than the threshold inside
  the walk file's edge can be drawn from the coarse file and not from the walk
  file, however long the node at the edge is. At a threshold of 10 kb that is up
  to 10 kb inside

With a `context` of the threshold or more, neither reaches into the window but
for a change that runs from the window to the edge.

### Walks that jump over the window

`departing` lists the jumps over the window of the walks that have no fragment
there. With a `context` under `floor`, the read can lie wholly inside a change
that is made up. `departing` can then list a jump that the walk file lacks, give
a jump other own bp, or leave out one that the walk file has. On the HPRC file,
`getRunsForRange('chr22', 24_238_800, 24_238_900)` with a `context` of 0 lists
HG01175#1 with a `leavePos` of 24,238,786 and a `rejoinPos` of 24,238,907. The
walk file has no such jump.

So a caller that shows `departing` should read with a `context` of `floor` or
more. The reader does not refuse less.

### Own sequence past the window

A contained read keeps the own sequence a walk has past its last step on the
window, up to `context` bp, as `leadBp` and `tailBp`.

- From a walk file it keeps whole nodes until they add up to `context`, as a cut
  does, so the length can be a few bp or a whole node over
- A coarse walk file has each stretch of own sequence as one node, which can be
  hundreds of kb. So the coarse read stops at `context` bp, partway through the
  node

So where both reads have such a stretch, a fold draws it at the same place, but
its length can differ. Haplotypes whose lengths differ only past `context` are
drawn as one branch from the coarse file and as several from the walk file.

Over 62 windows of 700 kb of chr22, each with 16 of its 463 haplotypes, 20 of
the windows in the segmental duplications at 17.5 to 22.5 Mb, both files were
folded at 1, 5 and 20 kb with a context of 1,000 bp. A place past the context
counted as the window's edge:

- Lengths differed by at most 361 bp. Without the limit, a coarse file's ran to
  301,780 bp
- At 1 kb, 29 of the walk file's 829 branches had no equal in the coarse file's
  fold. 24 of the 29 differ in the length past the window alone
- The other 5 also differ from a walk file read with the same limit. Four are
  stretches of 1 to 14 bp at the window's edge, where the two files' nodes end
  at other places, and one is in a duplication

A read counts only the own sequence that the tiles it reads hold. Where a walk
leaves the reference in a tile the window and its context do not reach, its own
sequence can be filed there, and `leadBp` is then 0 although `before.ownBp` is
not. A read from a walk file has the same limit, but its tiles can hold what the
coarse file's do not, and the other way round. So one file can give a stretch
that the other does not, and a stretch can come and go as a window moves. To say
how much a walk has there, take `ownBp` of `before` and `after`.

The default read, `contained: false`, has no such stretches.

## Requests

The first read makes, one after the other:

1. the coarse file's directory and, beside it, the walk file's, where `walks` is
   given and has not read it yet
2. the coarse file's header
3. the sequence's table
4. the tiles and departure blocks over the window, one request for each run of
   them that touch in the file

A later read of the same sequence makes the last alone, for what it does not
hold.

- The reader makes no `stat()` call, and no request to see whether the file
  exists. Where there is none, each call rejects with the error of the
  directory's read, such as `HTTP 404 fetching <url>`
- The directory states the length of the data in `bytes:i:`. The reader does not
  compare it with the data, since a `RemoteFile` gives the length by `stat()`
  alone. A file cut short fails at the first unit it lacks bytes of, and the
  error says so. It does compare it with where the directory's last unit ends,
  so a directory cut short is refused

## Errors

| Error                | Thrown where                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `WalkFormatError`    | The file is not a coarse walk file, lacks a tag the format requires, or holds an abridged walk |
| `CoarsePairingError` | It was made from another walk file than `walks`                                                |
| `TypeError`          | `threshold` is missing                                                                         |
| `RangeError`         | `threshold` is under `floor`                                                                   |

`RegionTooLargeError`, `DepartureReadError` and `MissingSequenceError` are as
for a [`WalkFile`](api.md#errors). A `WalkFile` refuses a coarse walk file with
a `WalkFormatError`.
