# API reference

To read a region of a pangenome graph, open a `WalkFile` and call
`getGraphForRange`. This page covers that call: the file, the method, its
options, the tables it returns and the errors it throws.
[Going further](#going-further) lists the other methods.

Coordinates are 0-based half-open throughout, so the region
`chr6:160,614,798-160,647,758` is `160_614_797, 160_647_758`.

| Term      | Meaning                                                                     |
| --------- | --------------------------------------------------------------------------- |
| Walk file | The file `gfa-to-tabix --walks` writes, with each haplotype's walk          |
| Directory | The walk file's `.idx` file                                                 |
| Node      | A piece of sequence in the graph                                            |
| Link      | A connection between two nodes                                              |
| Walk      | One contig's path through the nodes, named `sample#haplotype#contig`        |
| Step      | One node a walk visits, with whether the walk takes it reversed             |
| Haplotype | `sample#haplotype`, such as `HG002#1`                                       |
| PanSN     | The `sample#haplotype#contig` naming of walks; a prefix of it names several |
| Reference | The sample whose contigs give the coordinates of a range                    |
| Window    | The range a call asks for                                                   |
| Context   | The bp of reference kept past each end of the window                        |
| Cut       | What a read of a range returns: the nodes, links and walks over the window  |
| Unit      | One compressed part of the walk file, which the reader fetches whole        |

## Opening a walk file

```ts
import { WalkFile } from '@gmod/gfa-tabix'

const walks = new WalkFile({
  walksUrl:
    'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38.walks.gz',
})
```

| Option                                                 | Effect                                                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `walksUrl`                                             | The walk file by URL, read by HTTP range requests                                        |
| `walksPath`                                            | The walk file by local path                                                              |
| `walksFilehandle`                                      | The walk file already open, as a generic-filehandle2 handle                              |
| `idxUrl`                                               | The directory by URL; by default `walksUrl` plus `.idx`, before any query string         |
| `idxPath`                                              | The directory by local path; by default `walksPath` plus `.idx`                          |
| `idxFilehandle`                                        | The directory already open, which a `walksFilehandle` needs                              |
| `eventsUrl`, `eventsPath`, `eventsFilehandle`          | The events file beside the walk file ([Events](#events)); none by default                |
| `eventsIdxUrl`, `eventsIdxPath`, `eventsIdxFilehandle` | Its directory; by default the events file plus `.idx`, which an `eventsFilehandle` needs |

| Cache option         | Effect                                                                     | Default |
| -------------------- | -------------------------------------------------------------------------- | ------- |
| `maxCacheBytes`      | The most compressed bytes of units this file keeps once read               | 64 MiB  |
| `cacheIdleTimeoutMs` | How long a unit no cut reads is kept; `0` for until evicted                | 3 min   |
| `cacheBudget`        | A `SharedBudget` of bytes this file's units share with other files' caches | none    |

- A `WalkFile` takes exactly one of the three `walks` options and at most one of
  the three `idx` options, and throws a `TypeError` otherwise
- `WalkFile` reads walk format 8, which gfa-to-tabix 5.0 and later write
- jbrowse.org hosts the HPRC release 2.1 walk files, each with its `.idx`:
  - `https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38.walks.gz`
  - `https://jbrowse.org/demos/hprc/hprc-v2.1-mc-chm13-f8.CHM13.walks.gz`

### The cache

- A `WalkFile` keeps the compressed bytes of each unit it reads
- A cut of a window the file has read, or of a window beside it, therefore
  fetches the units it lacks
- `clearCache()` drops the cached units
- A host that opens several walk files passes each the same `cacheBudget`.
  `maxCacheBytes` bounds one file, so every open file can keep that much
- [Caching](caching.md) has the measurements behind the defaults

## Reading a range

```ts
const { tables, refName, sample } = await walks.getGraphForRange(
  'chr6',
  160_614_797,
  160_647_758,
  { haplotypes: ['HG00097', 'HG00133'] },
)
```

- `getGraphForRange(refName, start, end, opts)` returns the graph over the range
  as [tables](#tables), with the sequence's full `refName` and the reference
  `sample`
- `haplotypes` is a list of PanSN prefixes such as `HG00097` or `HG002#1`
- The cut keeps the reference and the haplotypes named, or every haplotype when
  the list is empty
- `sequences: true` adds `sequences`, each node's bases by id, from a file
  written with `--sequences`
- `holes` in the result lists the stretches of the sequence that no line of the
  reference covers
- `abridged` in the result lists each abridged walk with a `status`. The status
  is `'full'` for a walk read in full. Any other status is a hollow walk, which
  has its length and no nodes
- [What a cut left hollow](reads.md#what-a-cut-left-hollow) describes `abridged`
  and the helpers that read it, `hollowWalks` and `missedWalks`

### Naming the range

- `refName` is a contig of the reference sample, `chr6`, or the file's full name
  for it, `GRCh38#0#chr6`
- The reference sample is the header's first reference unless `referenceSample`
  names another
- A sequence the file lacks throws a `MissingSequenceError`, whose `sequences`
  lists the ones it has
- A contig on more than one haplotype of the reference sample throws an
  `AmbiguousSequenceError`
  - In a file built with `--refs HG002`, `chr1` is both `HG002#1#chr1` and
    `HG002#2#chr1`
  - `referenceSample: 'HG002#1'` or the full name picks one
- A file with a diploid reference sample has one coordinate system per reference
  haplotype
  - Where both reference haplotypes pass a node, another haplotype's step there
    may be filed under either
  - That haplotype's walk can therefore show in windows of one reference
    haplotype and in none of the other
- `refNameLookup` and `resolveRefName` resolve a contig the same way against any
  list of sequence names

## Options

| Option                 | Effect                                                                                                                     | Default        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `haplotypes`           | The walks to keep beside the reference, by PanSN prefix                                                                    | every walk     |
| `referenceSample`      | The sample whose contig `refName` names                                                                                    | header's first |
| `context`              | bp of reference kept past each end of the range                                                                            | 1000           |
| `contained`            | `true` keeps each walk within the window; see [Contained cuts](cut.md#contained-cuts)                                      | false          |
| `attachBp`             | The most bp of own sequence a [departure](cut.md#departures) gets its steps for                                            | 65,536         |
| `stepBudget`           | The most steps a cut keeps                                                                                                 | 4,000,000      |
| `unabridgedStepBudget` | The most steps the walks read in full add; see [Which walks a cut reads in full](reads.md#which-walks-a-cut-reads-in-full) | no limit       |
| `byteBudget`           | The most compressed bytes the walk and attach reads fetch                                                                  | 8 MB           |
| `departureByteBudget`  | The most compressed bytes the departure read fetches                                                                       | 2 MB           |
| `nodeLimit`            | The most nodes a cut keeps, placeholders not among them                                                                    | no limit       |
| `placeholderLimit`     | The most placeholders a cut keeps                                                                                          | no limit       |
| `tableNodeLimit`       | The most nodes and placeholders a cut keeps, together                                                                      | no limit       |
| `unabridgedNodeLimit`  | The most nodes and placeholders a cut that reads walks in full keeps; it reads fewer, down to none, and is never refused   | no limit       |
| `links`                | `'walked'`, `'between'` or `'none'`; see [Links](#links)                                                                   | `'walked'`     |
| `sequences`            | `true` returns each node's bases, from a file written with `--sequences`                                                   | false          |
| `unabridged`           | The [abridged walks](reads.md#abridged-walks) to read in full; see below                                                   | `"auto"`       |
| `signal`               | An `AbortSignal` that stops the reads                                                                                      |                |
| `budgetNames`          | The words a `RegionTooLargeError` message uses for the step and byte budgets                                               |                |

- A cut over a budget or limit throws a `RegionTooLargeError`, whose `fitsBp` is
  about how wide a window would fit
- [Large genomic regions](reads.md) covers the error, placeholders and
  `unabridged`

`unabridged` takes one of five values.
[Which walks a cut reads in full](reads.md#which-walks-a-cut-reads-in-full) has
the rules for each:

| `unabridged`             | Reads in full                                     |
| ------------------------ | ------------------------------------------------- |
| `"auto"`                 | As many walks as fit the budgets                  |
| `["HG002", "HG00097#1"]` | The named walks first, then as many others as fit |
| `"all"`                  | Every walk                                        |
| `{ only: ["HG002"] }`    | The named walks, and no others                    |
| `"none"`                 | None                                              |

- A list and `only` name walks by PanSN prefix
- `getCountsForRange` and `getRunsForRange` also take
  `unabridged: { sameAs: cut.abridged }`, which reads the walks that cut read
- The functions that write the text a viewer shows for a hollow walk are in
  `@gmod/gfa-tabix/text`
  ([Words for hollow walks](reads.md#words-for-hollow-walks))

## Cut presets

```ts
import { CUT_PRESETS } from '@gmod/gfa-tabix'

const { tables } = await walks.getGraphForRange('chr6', start, end, {
  ...CUT_PRESETS.browser,
  haplotypes: ['HG00097'],
})
```

| Option                | `browser` | `figure` |
| --------------------- | --------- | -------- |
| `context`             | 1000      | 1000     |
| `contained`           | false     | false    |
| `attachBp`            | 65,536    | 65,536   |
| `stepBudget`          | 4,000,000 | Infinity |
| `byteBudget`          | 8,000,000 | Infinity |
| `departureByteBudget` | 2,000,000 | Infinity |

- `CUT_PRESETS.browser` is what a cut does with no options, for a track that
  follows a browser window
- `CUT_PRESETS.figure` lifts the budgets, for a static figure of one region
- `context`, `contained` and `attachBp` are the same in both, so a cut within
  the browser's budgets returns the same tables with either preset
- `WALK_BUDGETS` holds the default budgets and `attachBp`
- `WALK_CONTEXT` is the default context
- `CUT_PRESETS`, each preset and `WALK_BUDGETS` are frozen, so spread a preset
  into the options as above

## Tables

`tables` holds the cut as typed arrays, one entry per node, link or walk.
`graphTablesGFA` in
[@jbrowse/bandage-core](https://github.com/GMOD/bandage-core) writes the nodes,
links and walks as GFA.

```ts
const { nodes, walks } = tables
walks.names.forEach((name, w) => {
  for (let k = walks.offsets[w]; k < walks.offsets[w + 1]; k++) {
    const node = walks.steps[k]
    console.log(name, nodes.names[node], walks.reversed[k], nodes.lengths[node])
  }
})
```

| Column                                      | Meaning                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------- |
| `nodes.names`, `nodes.lengths`              | Each node's name and bp, sorted by position                                           |
| `nodes.refs`, `nodes.refNames`              | The sequence the node is placed on, as an index into `refNames`                       |
| `nodes.starts`                              | The node's position on that sequence                                                  |
| `nodes.ranks`                               | 0 for a node on the reference                                                         |
| `nodes.passes`                              | How many times the reference passes the node                                          |
| `nodes.reversed`                            | 1 where the reference steps the node reversed                                         |
| `nodes.placeholders`                        | 1 for a [placeholder](reads.md#abridged-walks)                                        |
| `links.from`, `links.to`                    | The two nodes of each link, as node indices                                           |
| `links.strands`                             | Bit 0 is set where the `from` end is reversed, and bit 1 where the `to` end is        |
| `walks.names`                               | Each walk, `sample#haplotype#contig`, the reference first and the rest by name        |
| `walks.starts`, `walks.ends`                | The walk's stretch of its contig                                                      |
| `walks.offsets`                             | Walk `w` has the steps from `offsets[w]` up to `offsets[w + 1]`                       |
| `walks.steps`, `walks.reversed`             | Each step's node index, and 1 where the walk steps the node reversed                  |
| `walks.refStarts`                           | Each step's position on the reference, NaN for a step off it                          |
| `walks.trimmedBefore`, `walks.trimmedAfter` | bp of the walk the cut read past either end of what it kept                           |
| `departures`, `gaps`                        | One row per [departure](cut.md#departures) and per [gap](cut.md#gaps)                 |
| `revisited`                                 | How many nodes the reference passes more than once, NaN where the header has no count |

- A walk that leaves the part of the file the cut read and comes back has more
  than one entry in `walks`, one per [fragment](cut.md#fragments)
- A node the reference passes more than once is placed at its pass over the
  window, the earliest of several
- A node off the reference is placed on the walk whose name sorts first among
  those that step it, so its place can change with the window and the walks kept
- Unless `revisited` is 0, a run of steps off the reference may be a copy of
  sequence the reference passes elsewhere

### Links

- `'walked'` lists a link for each two consecutive steps of a fragment or of a
  departure's own steps. A link that no kept walk takes is left out even when
  both its nodes are in the cut
- `'between'` adds the links other walks take between the cut's nodes, such as a
  deletion that no kept walk has. The links it adds depend on which tiles the
  cut read
- `'none'` lists no links, for a caller that draws no edges
- Each link is written the way round with more `+` ends, and with the smaller
  first handle on a tie. A walk `>7>3` gives `L 7 + 3 +`

## Folding a cut

`foldGraphInput` turns a read of `getGraphForRange` into the input of
`foldGraph` from [@jbrowse/graph-fold](https://github.com/GMOD/graph-fold),
which merges the differences under a threshold into the reference:

```ts
import { foldGraphInput } from '@gmod/gfa-tabix'
import { foldGraph } from '@jbrowse/graph-fold'

const cut = await walks.getGraphForRange('chr1', 109_680_000, 109_715_000, {
  contained: true,
})
const { nodes, tracks, options } = foldGraphInput(cut)
const fold = foldGraph(nodes, tracks, { ...options, threshold: 1000 })
```

- `tracks` has an entry for each of the tables' `walks`, in their order, with
  its `name`, `haplotype`, `indexOfFirstBase` and `sequence`
- `options` has `ends`, what each walk does past its two ends, and
  `referenceRevisits`. Without `ends`, a deletion across the edge of the range
  is a `walk-end` of 0 bp
- It throws where a walk steps reference outside the range, which a fold would
  count as inserted sequence. A read with `contained: true` has no such step
- It throws where the reference has a [hole](runs.md) in the range or its
  `context`. A hole past them is taken out of `ends`, and so out of a branch's
  `beyond`, since no walk skips it
- Where the reference passes a node twice, `foldGraph` returns the graph
  unfolded with a `reason`. Where the file's header has no `revisited` count, it
  finds only the nodes passed twice in the range
- A [placeholder](reads.md#placeholders) between two reference steps is marked
  `lengthOnly`. The fold lists it as a `length-only` branch of its own, so the
  haplotypes of one insertion can be split over several branches. One at a
  walk's end is not marked, so a change across the edge of the range keeps its
  size. It is drawn as sequence that was read is, and can share a branch with
  other haplotypes. `tables.nodes.placeholders` marks it
- To fold megabases, see [Runs for a fold](runs.md#runs-for-a-fold)

## The GFA tabix file

```ts
import { GfaTabixFile } from '@gmod/gfa-tabix'
import { TabixIndexedFile } from '@gmod/tabix'

const gfaTabix = new GfaTabixFile({
  graph: new TabixIndexedFile({ url: graphUrl, tbiUrl: `${graphUrl}.tbi` }),
})
const gfa = await gfaTabix.getGraphForRange(
  'GRCh38#0#chr6',
  160_614_797,
  160_647_758,
  { hops: 1 },
)
```

The GFA tabix file holds the graph's segments and links with no walks.
`GfaTabixFile` reads it as GFA text, for a viewer that draws the graph itself.

| Format | Option                | Files                                              |
| ------ | --------------------- | -------------------------------------------------- |
| 2      | `{ graph }`           | `<prefix>.graph.bed.gz`                            |
| 1      | `{ segments, links }` | `<prefix>.segs.bed.gz` and `<prefix>.links.bed.gz` |

- Each file is a `TabixIndexedFile` of
  [@gmod/tabix](https://github.com/GMOD/tabix-js), which the caller installs
- `getGraphForRange` returns the segments and links over the range as GFA text,
  sorted, with LN, SN, SO and SR tags on each segment
- Format 1 and format 2 give the same text
- `hops` is for gfa-to-tabix's contig layout, where each round follows links out
  from the window. The default anchored layout needs none
- A segment tagged `mv:i:1` belongs to a component that gfa-to-tabix's
  `--max-component` left on separate coordinates, for a viewer to draw as a stub
- The anchored layout's text carries `wb:i:1` in its header: every bubble under
  the range is whole, so an allele end with no link is a dead end of the graph,
  except on a segment tagged `mv:i:1`, whose links to the rest of its moved
  component the text lacks. The contig layout's text has no such tag, since its
  cut can stop partway through an allele
- `parseSegmentRow`, `parseLinkLine` and `segmentSamples` read single rows of
  format 1
- `parseGraphHeader` and `parseGraphRow` read single rows of format 2

## Moved copies

```ts
import { MovedCopiesFile, withoutMovedCopies } from '@gmod/gfa-tabix'
import { RemoteFile } from 'generic-filehandle2'

const list = new MovedCopiesFile({ file: new RemoteFile(url), walks })
const moved = await list.getMovedCopies('chr11')
// [{ start: 5249062, end: 5253982, copies: [{ start: 5254009, end: 5254035 }],
//    haplotypes: ['HG00097#1', ...] }, ...]
const haplotypes = withoutMovedCopies(
  await walks.getFormsForRange('chr11', 5_240_000, 5_260_000),
  moved,
)
```

A graph can have a haplotype skip a stretch of the reference that its own contig
has near by, turned round or a little further on. The
[list of moved copies](https://github.com/GMOD/gfa-to-tabix/blob/main/docs/moved-copies.md)
beside a walk file names these haplotypes.

- `getMovedCopies` returns every listed stretch of a sequence, named as the walk
  file names it or by its contig. It reads the whole file, once:
  - `start` and `end` are the stretch that is skipped
  - `copies` are the places on the reference where the haplotypes' own sequence
    is that stretch
  - `haplotypes` have the stretch near by, or it could not be told
- `withoutMovedCopies` takes the haplotypes of `getFormsForRange` or
  `getWholeFormsForRange`. One that the list names has no call where its skip
  lies inside the stretch, and where what it adds stands inside one of the
  `copies`. `structuralForms` then counts neither a deletion nor an insertion
- A list that does not fit the walk file, is cut short or has a broken line is
  refused as a whole. Without the list no skip can be called a deletion, so do
  not go on as if it were empty

## Pairing two walks

`pairWalks` finds the stretches two haplotypes share, for a ribbon between two
rows or an alignment record. It reads arrays and no file, so it is in a module
of its own:

```ts
import { pairWalks } from '@gmod/gfa-tabix/pairs'

const chains = pairWalks(first, second, { cut: 'chains' })
```

- A `PairedWalk` has an entry a step: the node in `ids`, the strand in `strands`
  (1, -1, or 0 where it is not known), and where the step lies along the
  haplotype in `starts` and `ends`
- A `WalkChain` lists the paired steps of both walks in `first` and `second`,
  with `strand` -1 where the second walk runs the stretch backwards
- The heaviest chain comes first, then the heaviest of the steps still unpaired,
  so an inversion or a moved block is a chain of its own
- Each step pairs at most once. Where one walk has more copies of a repeat, the
  extra copies stay unpaired, and which ones do can change when the walks are
  swapped
- `minSharedBp` leaves out short chains, `cut: 'runs'` cuts a chain at wide
  gaps, and `maxChains` bounds the work on walks that share many nodes in no
  common order

## Errors

| Error                    | Thrown when                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `WalkFormatError`        | The file is not walk format 8, or a unit does not match the directory                                       |
| `WalkRowError`           | A row of the file lacks a column, holds a node id out of range, or is not a departure row where one is read |
| `MissingSequenceError`   | The file has no sequence of that name                                                                       |
| `AmbiguousSequenceError` | The contig is on more than one haplotype of the reference sample                                            |
| `RegionTooLargeError`    | A cut is over a budget or limit ([Large genomic regions](reads.md))                                         |
| `DepartureReadError`     | The departure read is over `departureByteBudget`                                                            |
| `EventsPairingError`     | The events file's `walks:Z:` is not the hash of the walk file's directory                                   |
| `RunsRefusedError`       | `getRunsForRange` on a file whose header does not state `revisited:i:0`                                     |
| `NoLinesError`           | [`getLineRunsForRange`](lines.md) or `lines` with no events file, or one that has no lines                  |
| `MovedCopiesError`       | The list of moved copies is not for this walk file, is cut short or has a broken line                       |

## File information

| Method                            | Returns                                                               |
| --------------------------------- | --------------------------------------------------------------------- |
| `getHeader()`                     | The reference sample, every haplotype with rows, and the tile size    |
| `getReferenceSequences()`         | The sequences a range can be on, in full PanSN: `GRCh38#0#chr6`       |
| `getSequenceName(sample, contig)` | The file's name for a contig on a sample, undefined where it has none |
| `getSequenceLength(refName)`      | The sequence's length, 0 for a sequence the file lacks                |
| `getSequenceLengths()`            | Every sequence's length, by name, in few requests                     |
| `getUnits(refName)`               | The sequence's unit table, empty for a sequence the file lacks        |

A list of contigs with lengths should call `getSequenceLengths()` once. A
sequence's length is in the walk file's directory when gfa-to-tabix wrote
`#length` lines there. For a file without them, it is in the sequence's unit
table, and calling `getSequenceLength` for each sequence costs one range request
per table. `getSequenceLengths()` reads the tables together, so on the HPRC
GRCh38 file all 195 lengths take 25 requests in place of 196.

## Events

An events file, which `gfa-to-tabix events` writes beside a walk file, draws a
whole chromosome without reading its tiles: which haplotypes step the reference
over each run of tiles, and each place a haplotype leaves the sequence and
rejoins it by 1,000 bp or more, or on the other strand. gfa-to-tabix's
`docs/events-format.md` defines the rows and what they may and may not be read
to mean.

```ts
const walks = new WalkFile({
  walksUrl: url,
  eventsUrl: `${url}.events.gz`,
})
const { length, cover, events } = await walks.getEvents('chr1')
```

| Option  | Effect                                                                                                   | Default  |
| ------- | -------------------------------------------------------------------------------------------------------- | -------- |
| `level` | `coarse` reads the cover rows and the events of 100 kb or more; `all` adds the rest, merged in row order | `coarse` |

- `cover` is `{ start, end, haps }` per run of tiles with the same haplotypes
- `events` is
  `{ start, end, leavePos, leaveStrand, rejoinPos, rejoinStrand, ownBp, missingBp, haps, times }`,
  where haplotype `haps[k]` takes the event `times[k]` times
- A haplotype is a number: its place in `getHeader().haplotypes`
- `getEvents` gives undefined for a `WalkFile` opened with no events file, and
  looks for none
- It throws `EventsPairingError` where the events file was built from another
  walk file: its `walks:Z:` is not the hash of the walk file's `.idx`
- `level` is checked: anything else throws a `TypeError`
- Each unit's rows are parsed once and kept within the cache options, as the
  units' bytes are. The arrays returned are the caller's; each row is frozen
- On the HPRC GRCh38 walk file, chr1 at `coarse` takes 6 requests and 69 kB, 44
  kB of them its coarse unit; at `all` 362 kB. Every sequence's rows hold about
  137 MB, so the default 64 MiB keeps about half of them

## Calls over a span

`getFormsForRange` gives each haplotype `covered`, the reference one of its
walks spans, and `passedTwice`, the reference it passes two or more times, such
as a tandem copy or a stretch it walks forward and again inverted. `passedTwice`
is absent where there is none. A stretch passed twice is still in `covered`. A
jump to a far copy and back passes none of the reference between (see
[Reading the departures](structural-forms.md#reading-the-departures)).

`calledOver(haplotype, start, end, window?)` says whether the haplotype has a
call over `start`-`end`. It needs `covered` to hold the span and each stretch of
`passedTwice` that touches it to lie wholly inside it, clear of the edges of
`window` where one is given. A site holding a whole copy is entered and left
once, as VCF callers see it; a site inside a copy is passed twice. A span that
one of the haplotype's departures with `loaded: false` touches has no call: the
read did not load the walk there, or the departure has `gap: true`, whose two
sides [cannot be compared](structural-forms.md#reading-changes-whole). Nor has a
point that `gaps` lists, where a walk stops at such a departure.

```ts
import { calledOver } from '@gmod/gfa-tabix'

const window = { start: 103_540_000, end: 103_780_000 }
const haplotypes = await walks.getFormsForRange(
  'chr1',
  window.start,
  window.end,
)
haplotypes.filter(h => calledOver(h, 103_620_000, 103_621_000, window))
```

## Going further

| To get                                                    | Call                               | Page                                            |
| --------------------------------------------------------- | ---------------------------------- | ----------------------------------------------- |
| Fragments, departures and gaps as objects                 | `getCutForRange`                   | [Cut objects](cut.md)                           |
| The input of graph-fold, to simplify a graph              | `foldGraphInput`                   | [Folding a cut](#folding-a-cut)                 |
| A region too large to load, or a file with abridged walks | `unabridged`, budgets              | [Large genomic regions](reads.md)               |
| Each walk as stretches of reference, with no step decoded | `getRunsForRange`                  | [Runs](runs.md)                                 |
| The same for a fold, its small changes folded away        | `getRunsForRange` with `threshold` | [Runs for a fold](runs.md#runs-for-a-fold)      |
| The same over megabases, to draw changes of 1 kb or more  | `getLineRunsForRange`              | [Runs over a whole chromosome](lines.md)        |
| How many haplotypes pass through each node and link       | `getCountsForRange`                | [Counts](counts.md)                             |
| Haplotypes grouped by the structural changes they make    | `getFormsForRange`                 | [Structural forms](structural-forms.md)         |
| The same at a floor of 1 kb or more, in less time         | `getFormsForRange` with `lines`    | [Structural forms](structural-forms.md)         |
| The same, with each change touching the range read whole  | `getWholeFormsForRange`            | [Structural forms](structural-forms.md)         |
| The bytes a cut would read, before making it              | `getBytesForRange`                 | [Units a cut reads](reads.md#units-a-cut-reads) |
| Every pass of the reference over a range                  | `getReferenceNodes`                |                                                 |
| The skips of the reference that are not deletions         | `MovedCopiesFile`                  | [Moved copies](#moved-copies)                   |
| The stretches two haplotypes share                        | `pairWalks`                        | [Pairing two walks](#pairing-two-walks)         |
