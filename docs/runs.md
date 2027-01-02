# Runs

`getRunsForRange` returns a range's walks as stretches of the reference and the
bp between them. It decodes no step and makes no node, so call it for a view
that draws where each haplotype follows the reference and how much sequence it
has in between, and needs no graph.

```ts
import { WalkFile } from '@gmod/gfa-tabix'

const walks = new WalkFile({ walksUrl })
const runs = await walks.getRunsForRange('chr6', 32_510_000, 32_600_000, {
  contained: true,
})
```

| Term          | Meaning                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Window        | The range the call asks for                                                                              |
| Context       | The bp of reference read past each end of the window, `context`                                          |
| Fragment      | One walk's part of the result, as in a [cut](cut.md#fragments)                                           |
| Stretch       | Consecutive steps on the reference, each starting on the base where the last ended, all in one direction |
| Run           | What lies between two stretches of a fragment: the walk's bp off the reference                           |
| Hole          | A stretch of a reference sequence that no line of the reference covers                                   |
| Drawn stretch | The span of the reference's nodes over the window and its context, `drawn`                               |
| Departure     | A place where a walk leaves the reference at one breakpoint and rejoins at another                       |
| Own sequence  | The walk's sequence between a departure's two breakpoints                                                |

## Walks and options

- The runs are the walks of `getCutForRange` over the same range with the same
  `context`, `contained`, `attachBp` and `unabridged`
- The walks are the reference's walk and the walks of the `haplotypes` asked
  for, which is every haplotype by default
- The options are `haplotypes`, `context`, `contained`, `attachBp`,
  `stepBudget`, `unabridgedStepBudget`, `byteBudget`, `departureByteBudget`,
  `unabridged`, `referenceSample`, `signal`, `budgetNames` and `threshold`
  ([Runs for a fold](#runs-for-a-fold))
- `getRunsForRange` throws past `byteBudget` or `departureByteBudget` as a cut
  does
- `getRunsForRange` never throws for a step budget, node limit or placeholder
  limit
- A file whose header does not state `revisited:i:0` throws a
  `RunsRefusedError`. In such a file a run off the reference could hold a node
  the reference passes. Cut the window for such a file

## Runs for a fold

A fold draws the changes of some number of bp or more and hides the rest. Over
megabases nearly every run is one it hides. Give `getRunsForRange` that number
as `threshold`, and it folds the small changes away as it reads them, in a
fraction of the time and memory:

```ts
import { panSNHaplotypeOrSample } from '@gmod/gfa-tabix'
import { foldRuns } from '@jbrowse/graph-fold'

import type { WalkRuns } from '@gmod/gfa-tabix'

// The first walk is the reference. foldRuns takes it apart from the others, so
// each column of `walks` is passed from its second entry
function foldInput({ walks, stretches, reference, foldedAway }: WalkRuns) {
  const track = (name: string) => ({
    name,
    haplotype: panSNHaplotypeOrSample(name),
  })
  const ends = (end: WalkRuns['walks']['before']) => ({
    kinds: end.kinds.subarray(1),
    pos: end.pos.subarray(1),
    reversed: end.reversed.subarray(1),
    ownBp: end.ownBp.subarray(1),
    missingBp: end.missingBp.subarray(1),
  })
  return {
    reference: {
      track: track(walks.names[0]!),
      nodes: reference.names.map((name, i) => ({
        name,
        sequenceLength: reference.lengths[i]!,
      })),
      starts: reference.starts,
    },
    tracks: walks.names.slice(1).map(track),
    offsets: walks.offsets.subarray(1),
    leadBp: walks.leadBp.subarray(1),
    tailBp: walks.tailBp.subarray(1),
    ends: { before: ends(walks.before), after: ends(walks.after) },
    stretches: {
      ...stretches,
      // names each run that the read has the length of and not the sequence
      lengthOnlyBefore: Array.from(stretches.loaded, (loaded, k) =>
        loaded ? undefined : `unread:${k}`,
      ),
    },
    foldedAway,
  }
}

const runs = await walks.getRunsForRange('chr6', 30_500_000, 32_500_000, {
  contained: true,
  threshold: 1000,
})
const fold = foldRuns(foldInput(runs), { threshold: 1000 })
```

These mistakes change the fold and raise no error:

- Leaving out `contained: true`. `foldRuns` has the reference's nodes over the
  window and no others
- Leaving out `lengthOnlyBefore`. The fold then treats sequence that was not
  read as known
- Leaving out `ends`. A deletion across the edge of the window is then a
  `walk-end` of 0 bp

The reference has to be in one piece. Where `holes` is not empty, see
[A hole in the reference](lines.md#a-hole-in-the-reference). `getRunsForRange`
throws a `RunsRefusedError` for a file whose header does not state
`revisited:i:0`.

A change is a place where a walk leaves the reference and comes back to it,
where it skips reference, adds sequence of its own, or both. What the read folds
away is in the result, so the fold of these runs is the fold of the whole runs:
the same variants, haplotypes, places, sizes and amounts folded away. Fold at
the read's `threshold` or a larger one. graph-fold refuses a smaller one, since
the changes it draws can be among those folded away.

**Pass `foldedAway` on.** `@jbrowse/graph-fold` reads it from 6.3.0 on. An
earlier one ignores it, gives walks other lengths than they have, and says
nothing was folded away, so with an earlier one leave `threshold` out.

### What differs with a threshold

Without `threshold` the result is as it was before there was one. With it:

| Field           | What differs                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `stretches`     | A stretch goes on over the changes folded away in it. There are fewer, and `bp` holds the reference skipped inside, not the bp added there |
| `foldedAway`    | Is there: the changes, and which of them each stretch holds                                                                                |
| `reference`     | Nodes are joined where no stretch or change starts or ends between them. A joined node is named `first~last`, by the ids of its ends       |
| `ownRuns(runs)` | Gives no row for a change folded away. `hapStarts` is exact                                                                                |

- Everything else is value for value what the read without `threshold` gives:
  `walks` but for `offsets`, with every contig position and end, `drawn`,
  `holes`, `departing` and `abridged`
- A reference node beside a stretch's end is not joined, so a fold gives what it
  draws the same names, save where it opens a change. The fold's `members` lists
  the reference's nodes as this read gives them, joined ones by their joined
  name
- Where a stretch starts on a walk's contig is the fragment's start, its
  `leadBp`, and for each stretch before it `offBefore`, `bp`, and the `addedBp`
  less the `skippedBp` of the changes inside it. Every contig position is exact

### Columns of `foldedAway`

| Column      | Meaning                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------- |
| `kind`      | `'changes'`, the form of `foldRuns`' input with a place for each change                        |
| `threshold` | The threshold of the read                                                                      |
| `apart`     | 50, the bp of reference read that part two changes. graph-fold refuses another                 |
| `from`,`to` | Per stretch: its changes are entries `from[k]` up to `to[k]` of `order`                        |
| `order`     | The numbers of the changes, in the walk's order, so down the reference in a stretch against it |
| `starts`    | Per change: where it leaves the reference, at its lower end                                    |
| `skippedBp` | Per change: the bp of reference skipped, under `threshold`                                     |
| `addedBp`   | Per change: the walk's bp in place of it, under `threshold`                                    |

A change many walks take is listed once for each tile of the file. A caller that
picks some of the stretches picks their `from` and `to` too, and passes the
other columns as they are.

### What is folded away

A change is folded away where it adds and skips less than `threshold` bp each.
These are kept as runs between two stretches:

- Changes less than 50 bp of reference from each other that together add or skip
  `threshold` bp or more, as graph-fold joins the pieces of one change
  (`APART_BP`)
- A change less than 50 bp from one that is kept, from a turn or a jump, or from
  where the walk leaves the reference for good, and any that hangs together with
  such a change by gaps of less than 50 bp. The edge of a tile of the file
  counts as a jump, so a group that crosses one is kept for the fold to judge
- Every change of an [abridged walk](#abridged-walks-in-runs) left hollow, whose
  bp `loaded` marks as not read
- Every change in a tile where the reference has a hole

Where the edge of the read cuts a stretch, a change less than 50 bp from it can
be folded away, since that is no end of the walk.

### Time and memory

The read decodes one tile at a time and keeps the changes folded away as
numbers. It makes the requests a read without `threshold` makes, and no `stat()`
more.

The time of the read and of the fold of its runs at 1 kb, and the most memory
the process took, without `threshold` and with one of 1000. The file is HPRC
v2.1's, on a laptop's disk, with other work on the laptop. Runs of one case
differed by up to a quarter, a few by more.

| Range             | Haplotypes | Read           | Fold           | Memory             |
| ----------------- | ---------- | -------------- | -------------- | ------------------ |
| chr2:100-102 Mb   | 4          | 0.2 s, 0.2 s   | 0.2 s, 0.1 s   | 220 MB, 170 MB     |
|                   | 32         | 0.6 s, 0.3 s   | 0.7 s, 0.2 s   | 340 MB, 180 MB     |
|                   | 463        | 3.6 s, 1.3 s   | 7.3 s, 1.1 s   | 820 MB, 320 MB     |
| chr6:30.5-32.5 Mb | 463        | 9.9 s, 2.8 s   | 16.7 s, 2.8 s  | 1,740 MB, 450 MB   |
| chr2:96-106 Mb    | 32         | 2.4 s, 1.2 s   | 3.0 s, 0.6 s   | 650 MB, 320 MB     |
|                   | 463        | 13.1 s, 3.7 s  | 29.8 s, 4.8 s  | 2,560 MB, 650 MB   |
| chr6:26.5-36.5 Mb | 463        | 42.5 s, 12.7 s | 71.9 s, 16.4 s | 5,530 MB, 1,230 MB |
| chr22             | 4          | 6.9 s, 4.9 s   | 5.9 s, 1.3 s   | 1,920 MB, 520 MB   |
|                   | 32         | 14.8 s, 7.8 s  | 16.5 s, 3.9 s  | 2,000 MB, 810 MB   |
| chr1              | 4          | 30.0 s, 18.2 s | 23.7 s, 5.8 s  | 5,910 MB, 1,760 MB |
|                   | 32         | 60.0 s, 23.0 s | 83.6 s, 15.3 s | 7,260 MB, 2,370 MB |

Where the walks differ in groups that reach the threshold, as in the HLA genes
or beside a centromere, more changes are kept and the read gains less.

## Abridged walks in runs

[Abridged walks](reads.md#abridged-walks) explains which walks a file abridges
and what reading one in full means.

- Runs read a walk in full from its detail units, and any other abridged walk
  from its `blocks` rows
- Runs return `abridged` as a cut does
- Runs fetch no tile to attach. They choose the walks they read in full from the
  window's pieces alone, before any detail read
- A cut can read fewer walks in full than runs do. A cut that is too large once
  it has read its walks reads fewer, and runs cannot tell that it did
- `unabridged: { sameAs: cut.abridged }` reads exactly the walks that cut read
  in full, so the runs agree with the cut

## Returned fields

| Field       | Contents                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------- |
| `walks`     | One fragment per walk, in the order of the cut's tables, with `offsets` into `stretches` |
| `stretches` | `starts` and `bp` on the reference, `against`, `offBefore` and `loaded`                  |
| `reference` | The reference's nodes over its fragments                                                 |
| `drawn`     | The span of those nodes, NaN where the reference has no node over the window             |
| `holes`     | The file's holes on the sequence                                                         |
| `departing` | The departures over the window of walks that have no fragment there                      |
| `revisited` | Always 0                                                                                 |
| `abridged`  | The abridged walks the read took in full or left hollow                                  |

With `threshold` there is `foldedAway` too
([Runs for a fold](#runs-for-a-fold)).

### Columns of `walks`

| Column                          | Meaning                                                              |
| ------------------------------- | -------------------------------------------------------------------- |
| `names`                         | The walk of each fragment                                            |
| `starts`, `ends`                | The fragment's start and end on the contig                           |
| `trimmedBefore`, `trimmedAfter` | The walk row's bp past either end of the fragment                    |
| `leadBp`, `tailBp`              | The bp off the reference before the first stretch and after the last |
| `before`, `after`               | The fragment's [ends](#ends)                                         |

- `trimmedBefore` and `trimmedAfter` include the walk row's steps on the
  reference, so they do not measure sequence off the reference
- `leadBp` and `tailBp` are the bp that a contained cut's context keeps, with
  `leadLoaded` and `tailLoaded`

### Columns of `stretches`

| Column      | Meaning                                                             |
| ----------- | ------------------------------------------------------------------- |
| `starts`    | Where the stretch starts on the reference                           |
| `bp`        | How long the stretch is                                             |
| `against`   | 1 where the walk takes the stretch against the reference            |
| `offBefore` | The bp of the run before the stretch, 0 for a fragment's first      |
| `loaded`    | 0 where the run before the stretch is an abridged piece of the file |

- Stretches either side of a hole follow on with `offBefore` 0. Take `holes` out
  before calling the gap between two stretches a deletion

### Columns of `departing`

- `departing` has the columns of the cut's departure table: `names`,
  `hapStarts`, `ownBp`, `missingBp`, `nBp`, `leavePos`, `leaveReversed`,
  `rejoinPos` and `rejoinReversed`
- With `departing`, a host can tell a walk that jumps over the whole window from
  a haplotype with no walk there

### Contained runs

- In a plain cut, a walk that goes away and comes back has stretches off the
  window
- `contained: true` splits the walk there and keeps every stretch on the window
- Use `contained: true` for a consumer that has the reference's nodes and no
  others

## Ends

Each fragment has two ends, `before` and `after`. An end has a kind, which is an
index into `END_KINDS`:

| Kind        | Meaning                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| `beyond`    | The walk is next on the reference past the drawn stretch on that side, the same way round                        |
| `elsewhere` | Any other departure: reversed, back on the other side, or with its far end inside the drawn stretch              |
| `edge`      | No departure, and the fragment reaches the drawn stretch's edge, so whatever the walk does next lies off it      |
| `nowhere`   | No departure, and the end lies inside the drawn stretch: the walk has no step on this reference sequence past it |

The other columns of an end depend on its kind:

| Column      | `beyond` and `elsewhere`                                   | `edge` | `nowhere`                                                         |
| ----------- | ---------------------------------------------------------- | ------ | ----------------------------------------------------------------- |
| `pos`       | The departure's far breakpoint                             | NaN    | NaN                                                               |
| `reversed`  | 1 where the step at `pos` runs against the reference       | 0      | 0                                                                 |
| `ownBp`     | The walk's bp between the fragment's stretch and that step | NaN    | The rest of the run past the stretch, all of it off the reference |
| `missingBp` | The part of `ownBp` between the contig's W lines           | 0      | 0                                                                 |
| `nBp`       | The part of `missingBp` that is N in the walk's assembly   | 0      | 0                                                                 |

## Where a run lies on its contig

`ownRuns(runs)` lists each place where a fragment leaves the reference for
sequence of the walk's own. Call it to place a run on the walk's contig. Its
rows have the columns of the cut's departure table: `names`, `hapStarts`,
`ownBp`, `missingBp`, `nBp`, `leavePos`, `leaveReversed`, `rejoinPos` and
`rejoinReversed`.

A row comes from one of two places:

- **A run.** A stretch past a fragment's first whose `offBefore` is over 0
- **An end.** The fragment's `after` end where it is `beyond` or `elsewhere`.
  That end is the departure to the walk's next fragment, or past the window. The
  next fragment can be across two W lines that abut, or across own sequence on
  another reference sequence

| Column      | For a run                                                                          | For an end                           |
| ----------- | ---------------------------------------------------------------------------------- | ------------------------------------ |
| `hapStarts` | The fragment's start, its `leadBp`, and the bp of the stretches and runs before it | The fragment's end less its `tailBp` |
| `rejoinPos` | The next stretch's start, or its end where the walk takes it against the reference | The end's                            |
| `ownBp`     | The stretch's `offBefore`                                                          | The end's                            |
| `missingBp` | 0                                                                                  | The end's                            |
| `nBp`       | 0                                                                                  | The end's                            |

- `hapStarts` is where the own sequence starts on the contig
- The leave is the end of the stretch before the own sequence, or that stretch's
  start where the walk takes it against the reference

`ownRuns` and the cut's departure table agree over the drawn stretch:

- Each `ownRuns` row over the drawn stretch is a row of the cut's departure
  table
- Each row of the cut's departure table is an `ownRuns` row where all of these
  hold:
  - It has own bp, and none missing
  - Both its breakpoints are inside the drawn stretch
  - Its walk has a fragment
- A contained cut keeps every stretch on the window, so all its rows lie over
  the drawn stretch
- A plain cut's stretches off the window give rows the cut does not list

## Reading a cut back as runs

`fragmentRuns(tables, refName, holes)` converts a cut's tables to runs, for a
caller that already has the cut.

- `holes` are the walk file header's, which the tables lack
- `fragmentRuns` returns what `getRunsForRange` returns for the same cut,
  without `abridged`
- `fragmentRuns` copies the tables' `revisited` and never throws a
  `RunsRefusedError`, so the caller checks that `revisited` is 0

`scripts/runs-equality.ts` makes two checks:

- `getRunsForRange` equals `fragmentRuns` of the cut, over every fixture window
  and over the hosted GRCh38 file
- `ownRuns` matches the cut's departure table
