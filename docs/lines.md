# Runs over a whole chromosome

An events file can hold each line of the walk file without its small changes.
`getLineRunsForRange` reads those lines as [runs](runs.md), for a caller that
folds them: that draws the changes of some number of bp or more and leaves out
the rest. It reads all of chr1 for the 463 haplotypes of the HPRC graph in about
two seconds.

```ts
import { WalkFile, foldRunsInput } from '@gmod/gfa-tabix'
import { APART_BP, foldRuns } from '@jbrowse/graph-fold'

const walks = new WalkFile({ walksUrl, eventsUrl: `${walksUrl}.events.gz` })
const lines = await walks.getLinesHeader()
if (lines?.apart === APART_BP) {
  const runs = await walks.getLineRunsForRange('chr1', 0, 248_956_422, {
    threshold: 10_000,
    contained: true,
  })
  const fold = foldRuns(foldRunsInput(runs), { threshold: 10_000 })
}
```

| Term      | Meaning                                                                         |
| --------- | ------------------------------------------------------------------------------- |
| Line      | A walk of the graph as the walk file holds it, one or more for each contig      |
| Change    | A place where a line leaves the reference and rejoins it                        |
| Stretch   | Reference that a line reads one way from one end to the other                   |
| Fold      | To draw the changes of a threshold in bp or more, and leave out the rest        |
| Floor     | The bp from which every change of a line is in the file                         |
| Contained | A read with `contained: true`, which splits a line where it goes off the window |

gfa-to-tabix's `docs/events-format.md` has the format, under "Lines".

## Before you read

- `getLinesHeader()` gives `floor`, `apart` and `nRuns`, or undefined where the
  `WalkFile` has no events file or the file has no lines. Read runs of the walk
  file then
- `apart` is the distance within which changes were kept or left out together. A
  fold has to join changes by the same one. Compare it with your fold's, which
  graph-fold exports as `APART_BP`, and do not use the lines where they differ
- `nRuns` is how many runs of N the walk file was built with. Without it, a
  change can be a gap in the assembly
- **The lines are not confirmed by anything outside the graph,** though the
  events of the same file can be. Do not present a change as confirmed
- **A skip is not by itself a loss.** Where the graph has a
  [list of moved copies](api.md#moved-copies), check the fold's deletions
  against it, since graph-fold does not take the list. The places are the walk
  file's, so the list matches. If the list can't be read, call no skip a
  deletion

## Options

| Option            | Effect                                                                       | Default        |
| ----------------- | ---------------------------------------------------------------------------- | -------------- |
| `threshold`       | The bp the runs are folded at, or less. Needed, and `floor` or more          |                |
| `haplotypes`      | The walks to read beside the reference, by PanSN prefix. No other is decoded | every walk     |
| `context`         | bp of reference read past each end of the range                              | 1000           |
| `contained`       | `true` keeps each stretch on the window, which graph-fold needs              | false          |
| `referenceSample` | The sample whose contig `refName` names                                      | header's first |
| `signal`          | An `AbortSignal` that stops the read                                         |                |

The changes that a fold at `threshold` hides are left out of the runs, by the
rule the file's writer uses at `floor`. A change that the window's edge cuts, or
that lies within `apart` bp of the edge, is left as the file has it.

You can join a line of a contig to the one before it and fold the two as one
walk, except in these cases, for which the runs don't have what the fold needs:

- there is N between them, an `nBp` above 0
- `threshold` bp or more of the contig lie between them
- the graph lacks some of the contig between them, a `missingBp` above 0, and
  the later line reads on further along the same strand. Joined, that would be a
  deletion that nobody knows of

## What comes back

The [fields of runs](runs.md#returned-fields), but for `abridged`: every walk is
read whole. These differ or are more:

| Field                                  | In runs of lines                                                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `floor`                                | As in `getLinesHeader()`: the file's, whatever the `threshold`                                                                                                     |
| `foldedAway`                           | `{ kind: 'totals', threshold, apart, addedBp, skippedBp }`: what was left out of each stretch, in bp, with the read's `threshold` and the file's `apart`           |
| `stretches.bp`                         | Holds the reference that is skipped inside the stretch, and not the bp added there                                                                                 |
| `stretches.hapStarts`                  | Where on its contig the walk comes on to the stretch                                                                                                               |
| `drawn`                                | The window and its context to the base. The walk file's reaches to the ends of nodes                                                                               |
| `reference`                            | A node from each place where a stretch starts or ends to the next, `<start>-<end>`                                                                                 |
| `leadBp`, `tailBp` of a contained read | At most `context`. The walk file's are whole nodes, and 0 where a read lacks the tile                                                                              |
| `trimmedBefore`, `trimmedAfter`        | The bp of the whole line past either end of the fragment. The walk file's are of the part of the line that its read holds, so they differ in nearly every fragment |

- `reference.names` are names of no node of the graph, so nothing can be looked
  up by them
- [`foldRunsInput`](runs.md#runs-for-a-fold) makes the input of graph-fold's
  `foldRuns` from these runs too. Where you pick some of the stretches yourself,
  pick the same rows of `foldedAway`, or the fold gives walks lengths they do
  not have
- Fold at `foldedAway.threshold` or more. The changes a fold at less would draw
  are not there. To fold at less, read again at that threshold, which makes no
  request
- Places on the reference are exact, but
  [at the window's edge](#at-the-windows-edge), and so are a change's own bp,
  `missingBp` and `nBp`

### Where a place on the contig is exact

At every change, and at the ends of a line. `ownRuns(runs)` works on these runs
and gives exact `hapStarts`. The bp of the stretches do not add up to a place on
the contig: use `stretches.hapStarts`.

The file has the bp folded away in a stretch as two sums with no places. So
where the window's edge cuts a stretch, how much of them lies on either side is
not known. The part in the window gets the share of both that it has of the
stretch's length. Then these are not exact, and are off by about the greater of
the two sums of the whole stretch at most:

- `foldedAway` of a stretch that is cut
- `starts` or `ends` of a fragment that the window's edge cuts

### A walk that reads about as much each way

graph-fold calls the side of a walk inverted that reads less of the reference.
Where both sides read about as much, the bp of a stretch that the window's edge
cuts can decide it, so a fold of these runs can draw the other side as the
inversion. It is then at another place, which can be far inside the window. In
chr2:91,194,633-91,594,633 of the HPRC file, the inversion of NA18959#1 is at
91,407,342-91,415,838 from the walk file and at 91,500,316-91,525,742 from the
lines.

### A hole in the reference

A stretch goes on over a [hole](runs.md), where one of the walk file's is in
two. What was folded away in it could not be told apart on either side.

- Its `bp` leave the hole out. So it ends at `starts` and `bp` added up, and the
  bp of the `holes` in it more. `ownRuns` counts them
- graph-fold refuses a reference with a gap in it. To fold a window with a hole,
  take the hole out of every place first: subtract the bp of the holes before it
  from the `starts` of the stretches and of the reference's nodes, and from the
  `pos` of the ends. Leave `bp` as they are

### At the window's edge

Most changes under `floor` are in the file as bp alone, with no place. So where
one crosses the edge of the window and its context, the runs read on to the
edge:

- **A breakpoint can move to the edge,** by less than `floor`. A walk that stops
  reading the reference at 8,878 and goes on past an edge at 9,270 has a stretch
  to 9,270. An inversion that ends there is then drawn 392 bp longer
- The fragment's end is `edge`, where the walk file's is `beyond` or `elsewhere`

Changes of `floor` or more are not moved. With a `context` of `floor` or more,
no place inside the range you ask for is. What a fold calls inverted can still
differ there, in
[a walk that reads about as much each way](#a-walk-that-reads-about-as-much-each-way).

A window that lies wholly inside a change that was left out has a stretch there.
`departing` does not list that change. With a `context` of `threshold` or more
this can't happen.

### What these runs can't say

- **Which haplotypes skip the whole of a reference node.** A stretch goes on
  over what was left out of it, so a haplotype can lack a node that its stretch
  covers, and nothing here says so. Do not count or name the haplotypes on a
  node of the reference from these runs
- **How many variants a fold hides.** What was left out has no places, so
  graph-fold gives no `mergedSites`. Do not read that as none

## One fragment or two

A line is held whole, so which fragments it is in follows from the line and the
window, and never from what was read:

- **With `contained`,** a fragment for each time the line is on the window. It
  ends where the line steps on to reference off the window, its context counted
  in. Own sequence between two steps on the window splits nothing, whatever its
  length
- **Without,** one fragment, from the line's first base on the window to its
  last, with all that it reads between them, off the window too

A contig that is in several lines has a fragment or more for each. Runs of the
walk file can also split a walk where it went through a tile that was not read.

## Requests

The first read makes six: both directories, both headers, the sequence's table
in the events file, and its lines. On the HPRC file chr1's lines are 1.5 MB. Any
later read of the sequence, for any range and haplotypes, makes none while they
are held.

- The two files' directories and headers are read once
- The reader makes no `stat()` call
- What is decoded is kept in typed arrays, apart from the compressed bytes, each
  within `maxCacheBytes`, `cacheIdleTimeoutMs` and `cacheBudget`
  ([Caching](caching.md)). A haplotype is decoded once
- There is no byte budget: a sequence's lines are read whole or not at all

## Errors

| Error                | Thrown where                                                                     |
| -------------------- | -------------------------------------------------------------------------------- |
| `NoLinesError`       | The `WalkFile` has no events file, or the events file has no lines               |
| `EventsPairingError` | The events file was built from another walk file                                 |
| `TypeError`          | `threshold` is missing                                                           |
| `RangeError`         | `threshold` is under `floor`                                                     |
| `WalkFormatError`    | A row does not follow the format, or its bp do not add up to the end of its line |
| `RunsRefusedError`   | The walk file's reference passes a node twice, as for `getRunsForRange`          |
