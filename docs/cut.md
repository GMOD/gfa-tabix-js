# Cut objects

`getCutForRange` reads a range and returns the cut as objects. Call it when the
[tables](api.md#tables) of `getGraphForRange` are not enough, and you need each
walk's fragments, its departures from the reference, or the gaps between its
fragments as separate objects.

```ts
const { fragments, departures, gaps, tables } = await walks.getCutForRange(
  'chr6',
  160_614_797,
  160_647_758,
)
```

| Term         | Meaning                                                                            |
| ------------ | ---------------------------------------------------------------------------------- |
| Window       | The range the call asks for                                                        |
| Context      | The bp of reference the cut keeps past each end of the window, `context`           |
| Step         | One node a walk visits, with whether the walk takes it reversed                    |
| Fragment     | One walk's stretch through the cut, from its first step on the window to its last  |
| Departure    | A place where a walk leaves the reference at one breakpoint and rejoins at another |
| Own sequence | The walk's sequence between a departure's two breakpoints, `ownBp` long            |
| Own steps    | The steps of a departure's own sequence                                            |
| Gap          | A stretch of a walk's contig that is in none of its fragments                      |
| Placeholder  | A step with a length and no node, for sequence the cut did not load                |
| Tile         | A unit of the walk file that holds the reference and the walks over one span of it |

## Options and result

- `getCutForRange` takes the [options](api.md#options) of `getGraphForRange`,
  `haplotypes` among them
- It also takes `keep`, a filter on `sample#haplotype#contig`, for a caller that
  chooses walks by more than their haplotype. `keep` also decides whether the
  cut keeps the reference walk, and wins where both are given
- `walksKept(haplotypes, refName)` builds the filter that `haplotypes` uses

| Result field   | Contents                                                      |
| -------------- | ------------------------------------------------------------- |
| `fragments`    | The [fragments](#fragments) of every kept walk                |
| `departures`   | The [departures](#departures) over the window and its context |
| `gaps`         | The [gaps](#gaps) of every kept walk                          |
| `tables()`     | Writes the tables `getGraphForRange` returns                  |
| `abridged`     | The abridged walks the cut read in full or left hollow        |
| `refName`      | The full name of the sequence it cut                          |
| `graph`        | The cut's graph, whose `nodes` the fragments' ids refer to    |
| `kept`         | The nodes the cut keeps                                       |
| `placeholders` | The cut's placeholders                                        |

[What a cut left hollow](reads.md#what-a-cut-left-hollow) describes `abridged`.

## Fragments

A fragment is one walk's stretch through the cut, from the walk's first step on
the window and its context to its last. A walk that leaves for a part of the
file the cut did not read and comes back has one fragment on each side.

| Field                           | Meaning                                                           |
| ------------------------------- | ----------------------------------------------------------------- |
| `name`                          | The walk, `sample#haplotype#contig`                               |
| `fragStart`                     | The start of the walk's W line                                    |
| `hapStart`, `hapEnd`            | The fragment's stretch of the contig                              |
| `ids`, `rev`                    | The steps: node ids and whether each is reversed                  |
| `refStarts`, `against`          | Each step's position on the reference, NaN off it, and its strand |
| `trimmedBefore`, `trimmedAfter` | bp of the walk the cut read past either end of the fragment       |

- A walk's fragments depend on the window, its context and the file
- A walk's fragments are the same whichever other walks the cut keeps
- `fragments` come in no stated order

### Contained cuts

`contained` chooses how much of a walk a fragment keeps when the walk goes far
from the window and comes back.

- **Default.** A fragment keeps whatever the walk visits between its first and
  last step on the window, including steps on the reference far from the window
- **`contained: true`.** The cut splits a walk wherever it steps onto the
  reference off the window and its context
  - It keeps `context` bp of the walk past either end of each piece
  - A detour that comes back to the window stays whole
- At AMY1, haplotypes go from a 4 kb window to the other copies of the gene and
  back. The default cut keeps 9,928 nodes there, and the contained cut keeps 182

## Departures

A departure is where a walk leaves the reference at one breakpoint and rejoins
it at another. A cut returns each departure over the window and its context
once.

| Field                             | Meaning                                                                 |
| --------------------------------- | ----------------------------------------------------------------------- |
| `name`                            | The walk                                                                |
| `leavePos`, `rejoinPos`           | The breakpoints on the reference                                        |
| `leaveReversed`, `rejoinReversed` | Whether the step at each end runs against the reference                 |
| `leavePasses`, `rejoinPasses`     | How many times the reference passes each end's node                     |
| `hapStart`, `ownBp`               | Where the walk's own sequence starts on its contig and how far it runs  |
| `missingBp`                       | The part of `ownBp` between the contig's W lines, which the graph lacks |
| `nBp`                             | The part of `missingBp` that is N in the walk's assembly, where any is  |
| `steps`                           | The own steps, `ids` and `rev`, where the cut attaches them             |
| `breakAt`                         | The index where `steps` is not one run from the leave to the rejoin     |
| `fromSteps`                       | True where the cut computed the departure from a piece's steps          |

### Gaps in an assembly

- A departure with `nBp` crosses a run of N: the assembler put the two sides in
  order and did not read what lies between them. The run's length is often a
  placeholder, so don't join the two sides
- A walk file has `nBp` where its writer read a list of the runs, and
  `(await walks.getHeader()).nRuns` is then how many it read. Where `nRuns` is
  undefined, a departure with no `nBp` says nothing about N
- In the tables, `nBp` is a column of `departures` and of a gap's segments, 0
  where none is stated
- A departure with `missingBp` and no `nBp` runs over contig that the graph's
  builder left out. That contig may be the reference's own sequence, so such a
  departure shows no change either
  ([Reading changes whole](structural-forms.md#reading-changes-whole))

### Kinds of departure

`departureKind(d)` names what the departure does:

| Kind       | Meaning                                                  |
| ---------- | -------------------------------------------------------- |
| `switch`   | The strands at the two ends differ                       |
| `back`     | The walk jumps back over reference it walks again        |
| `adjacent` | The walk has own sequence between adjacent steps         |
| `forward`  | The walk jumps forward over reference that it leaves out |

- `placementChoice(d)` is true where the reference passes either end's node more
  than once
- At such a node the writer chose which pass the step takes, as on a collapsed
  repeat, so the departure may not be a jump the walk makes

### Which departures get steps

- A departure gets `steps` where both of these hold:
  - It leaves or rejoins on the window or its context
  - It has at most `attachBp` of own sequence
- The nodes of those steps are in the cut, and the steps count against
  `stepBudget`
- A departure that jumps over the whole window, or has more than `attachBp` of
  own sequence, has every other field and no `steps`
- Own steps in an abridged piece the cut did not load are a placeholder. Naming
  the walk in `unabridged` reads them in full
  ([Abridged walks](reads.md#abridged-walks))

### Own bases

`departureBases` returns a departure's own sequence as bases. It needs a cut
made with `sequences: true`.

```ts
const { tables, sequences } = await walks.getGraphForRange('chr6', start, end, {
  sequences: true,
})
const bases = departureBases(tables, sequences, k)
```

- `departureBases(tables, sequences, k)` takes row `k` of `tables.departures`
- `departureBases` joins the bases of the departure's own steps in the walk's
  order, with a reversed step's bases reverse-complemented
- The result is the walk's contig from `hapStart` for `ownBp`
- `departureBases` returns undefined wherever the cut cannot state every base:
  - `missingBp` is not 0
  - The departure has no steps
  - Its steps break (`breakAt`)
  - A step is a placeholder
  - A step's node has no bases of its length
  - The steps' bp do not sum to `ownBp`
- `sameBases(bases, contig)` is true where the two strings are the same length
  and the same bases. It ignores case, since a soft-masked assembly has
  lower-case bases
- Comparing a departure's bases with the assembly's bases over the same stretch
  of the contig checks the contig position that the walk file states

## Gaps

`gaps` lists the parts of each walk's contig that are in none of its fragments:

- Between two of its fragments
- Past its first and last fragment
- In its departures outside them

Each gap has these fields:

| Field      | Meaning                                                              |
| ---------- | -------------------------------------------------------------------- |
| `name`     | The walk                                                             |
| `start`    | Where the gap starts on the contig                                   |
| `end`      | Where the gap ends on the contig                                     |
| `fragment` | The fragment the gap follows, or precedes at the start of a walk row |
| `edge`     | Where the gap lies, in the table below                               |
| `segments` | The gap's parts in contig order, whose `bp` sum to `end - start`     |

| `edge` | The gap lies                   |
| ------ | ------------------------------ |
| 0      | Between two fragments          |
| 1      | At the start of a walk row     |
| 2      | At the end of a walk row       |
| 3      | In a departure outside the row |

| Segment kind | Meaning                                                                               |
| ------------ | ------------------------------------------------------------------------------------- |
| `steps`      | Own steps the cut attached to a departure, with `ids` and `rev`; their nodes are kept |
| `read`       | Steps the cut read and left out, such as reference steps off the window               |
| `own`        | A departure's own sequence the cut did not read, with its `missingBp` and `nBp`       |
| `unread`     | Pieces the cut did not read, with the reference breakpoints `before` and `after` them |
