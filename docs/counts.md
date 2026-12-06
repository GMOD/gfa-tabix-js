# Counts

`getCountsForRange` counts how many of the file's haplotypes step each node and
link over a region. Call it to label a node or link with a number of haplotypes,
as in "N of the M haplotypes in the file step this node". It counts every walk
in the file, so it takes no `keep` or `haplotypes` filter.

```ts
import { CUT_PRESETS, countReasons } from '@gmod/gfa-tabix'

const counts = await walks.getCountsForRange(
  'chr6',
  160_614_797,
  160_647_758,
  CUT_PRESETS.browser,
)
const k = counts.nodes.ids.indexOf(id)
counts.nodes.haplotypes[k] // haplotypes stepping the node
counts.nodes.passes[k] // their steps on it
countReasons(counts.nodes.haplotypeReasons[k]) // [] where exact
counts.haplotypes.window // haplotypes over the window
```

| Term        | Meaning                                                                         |
| ----------- | ------------------------------------------------------------------------------- |
| Haplotype   | What the file's header lists a path under, such as `HG002#1`                    |
| Step        | One visit of a walk to a node                                                   |
| Link        | Two nodes that a walk steps one after the other                                 |
| Window      | The range the call asks for                                                     |
| Context     | The bp of reference read past each end of the window, `context`                 |
| Exact count | A count that is the whole number for the file                                   |
| Lower bound | A count that can be short, because the call did not read every step that counts |
| Reason mask | A number whose bits say why a count is a lower bound, 0 for an exact count      |

## Returned fields

`counts.nodes` and `counts.links` each have one entry per node or link:

| Field                    | Meaning                                                                          |
| ------------------------ | -------------------------------------------------------------------------------- |
| `nodes.ids`              | Node ids, ascending                                                              |
| `links.from`, `links.to` | Link ends as handles, `2 × id + 1` where reversed, ascending by `from` then `to` |
| `haplotypes`             | How many haplotypes step the node or link                                        |
| `passes`                 | How many steps all of them take on it                                            |
| `haplotypeReasons`       | 0 where `haplotypes` is exact, else why it is a lower bound                      |
| `passReasons`            | The same for `passes`                                                            |

`counts.haplotypes` describes the file and the window:

| Field                   | Meaning                                                                    |
| ----------------------- | -------------------------------------------------------------------------- |
| `haplotypes.file`       | How many haplotypes the file has rows for                                  |
| `haplotypes.window`     | How many have a piece or a departure over the window and its context       |
| `haplotypes.unloaded`   | The haplotypes with a run off the reference the counts did not load        |
| `haplotypes.unattached` | The haplotypes with a departure whose own sequence the counts did not read |

- A haplotype that steps a node three times adds one to `haplotypes` and three
  to `passes`
- The contigs of one haplotype count as one haplotype
- A link counts whichever way a walk takes it: `>3>4` and `<4<3` are one link
- `haplotypes.file` can be fewer than the graph's haplotypes, since a haplotype
  that steps no reference node has no row in the file

## Options

- `getCountsForRange` takes a cut's `context`, `contained`, `attachBp`, budgets,
  `unabridgedStepBudget` and `unabridged`
- `getCountsForRange` has no `keep`
- Every node and link of a cut of the same region with the same options has a
  count

## Abridged walks in counts

[Abridged walks](reads.md#abridged-walks) explains which walks a file abridges
and what reading one in full means.

- Counts choose the walks they read in full as a cut does before it reads a
  detail unit. They choose at the window's tiles, and again at the tiles fetched
  to attach
- A cut can read fewer walks in full than counts do. A cut that is too large
  once it has read its walks reads fewer, and counts cannot tell that it did
- `unabridged: { sameAs: cut.abridged }` reads exactly the walks that cut read
  in full, so the counts agree with the cut
- Counts list the haplotypes they left hollow, in `haplotypes.unloaded`, and
  return no `abridged`. A cut states the bp of each hollow walk from rows that
  counts skip under `"none"`
- The haplotype of a walk named in `unabridged` that does not fit is in
  `haplotypes.unloaded`

## Exact counts and lower bounds

A count is exact where its reason mask is 0. Otherwise it is a lower bound, and
`countReasons(mask)` names the `COUNT_REASONS` bits:

| Reason       | Meaning                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `elsewhere`  | The node is off the reference, or off the window, so a step on it can be in a part of the file the counts did not read |
| `unloaded`   | A haplotype over the window has a run off the reference the counts did not load: an abridged piece not read in full    |
| `unattached` | A haplotype over the window has a departure whose own sequence the counts did not read, such as one past `attachBp`    |
| `revisited`  | The reference passes the node more than once, so a step on it can be at a pass the counts did not read                 |

Whether a count can be exact depends on the `revisited` count in the file's
header, which `(await walks.getHeader()).revisited` returns:

- In a file whose header states `revisited:i:0`, `revisited` is 0 and a count is
  exact for:
  - A node the reference steps on the window and its context
  - A link between two such nodes
- In a file that states `revisited` above 0, or does not state it, every count
  has `elsewhere` and is a lower bound
- A haplotype count equal to `haplotypes.file` is exact in any file
- `unabridged: 'all'` removes `unloaded` wherever the budgets hold
- An exact count is of the lines the file has. gfa-to-tabix's checks compare the
  file against its GFA

## Wording a count

| Count                        | Wording                                            |
| ---------------------------- | -------------------------------------------------- |
| `haplotypes`, mask 0         | "N of the M haplotypes in the file step this node" |
| `haplotypes`, any other mask | "at least N haplotypes step this node"             |
| `passes`, mask 0             | "stepped P times"                                  |
| `passes`, any other mask     | "stepped at least P times"                         |

- M is `haplotypes.file`. `haplotypes.window` depends on which tiles the window
  reads, so do not use it as M
- A lower bound supports no ratio, percentage, complement, sum over nodes or
  comparison with another count. Draw it as a different kind of mark from an
  exact count
- A count is of the whole file, so the walks a cut shows may not add up to it
- A haplotype can be in a node's count although its drawn fragment does not step
  the node. That never happens on a node marked exact

## Reads and budgets

- Counts read the units that a cut keeping every walk reads with the same
  options ([Units a cut reads](reads.md#units-a-cut-reads))
- Counts decode each walk row once and build no fragment, table or graph
- Memory is one bit per haplotype for each node and link, and a pass count
- `byteBudget` and `departureByteBudget` apply as in a cut, and the counts throw
  before reading
- Walk rows past 8 times `stepBudget` steps throw a `RegionTooLargeError`, whose
  message is worded for counting
- The haplotypes of the pieces `unabridged` leaves hollow are `unloaded`. A
  piece is hollow because of the budgets or because its detail unit cannot be
  read
- A file whose rows disagree with its header or its `abridged` rows throws a
  `WalkFormatError`
