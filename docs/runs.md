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
  `unabridged`, `referenceSample`, `signal` and `budgetNames`
- `getRunsForRange` throws past `byteBudget` or `departureByteBudget` as a cut
  does
- `getRunsForRange` never throws for a step budget, node limit or placeholder
  limit
- A file whose header does not state `revisited:i:0` throws a
  `RunsRefusedError`. In such a file a run off the reference could hold a node
  the reference passes. Cut the window for such a file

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
