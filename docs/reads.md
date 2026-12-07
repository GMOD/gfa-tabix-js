# Large genomic regions and abridged walks

A cut reads every selected haplotype's walk through the region, so the bytes it
downloads and the nodes it returns grow with the region's width and the number
of haplotypes. A region can be too large in two ways:

- **The cut is over one of its limits.** The cut throws an error that says how
  wide a region would fit. [Large genomic regions](#large-genomic-regions) lists
  the limits
- **The file abridges some walks in the region.** The cut succeeds, and returns
  some walks with their length and without their nodes.
  [Abridged walks](#abridged-walks) covers the `unabridged` option, which
  chooses the walks to read in full

## Large genomic regions

| Limit                 | Counts                                                           | Error                 |
| --------------------- | ---------------------------------------------------------------- | --------------------- |
| `byteBudget`          | Compressed bytes of the tiles and `blocks` units the cut fetches | `RegionTooLargeError` |
| `stepBudget`          | Steps the cut keeps, the own steps of departures included        | `RegionTooLargeError` |
| `nodeLimit`           | Nodes the cut keeps, placeholders not among them                 | `RegionTooLargeError` |
| `placeholderLimit`    | Placeholders the cut keeps                                       | `RegionTooLargeError` |
| `tableNodeLimit`      | Nodes and placeholders the cut keeps, together                   | `RegionTooLargeError` |
| `departureByteBudget` | Compressed bytes of the departure blocks over the window         | `DepartureReadError`  |

- A `RegionTooLargeError` has `limit`, the limit the cut passed, `fitsBp`, about
  how wide a window would fit, and `zoomHelps`, which is false where no narrower
  window fits
- Over `byteBudget` the error also has `bytes`, what the window would fetch. The
  cut knows the bytes from the file's unit table and throws before fetching, so
  a viewer with a fixed window can offer to load it anyway with `byteBudget`
  raised to `bytes`
- A window that is surely over `stepBudget` is refused before the cut decodes
  it, so refusing it takes the time of its fetch
- A narrow window reads whole tiles. A cut whose rows hold more than 8 times
  `stepBudget` steps throws a `RegionTooLargeError` too
- A `DepartureReadError` is a separate class because zooming in does not help: a
  departure's record is filed over its whole stretch. The usual cause is a
  collapsed repeat whose copies the haplotypes jump between
- `nodeLimit` does not count placeholders, so a cut of a file with abridged
  walks can return far more table nodes than the limit. At a `nodeLimit` of
  30,000, 20 kb of HLA class II in the HPRC file returns 214,636 nodes, of which
  209,147 are placeholders. A reader that lays out every node of the tables
  passes `tableNodeLimit`, which counts both
- `unabridgedNodeLimit` counts what `tableNodeLimit` does but only lowers the
  walks read in full, and refuses no read. See
  [Which walks a cut reads in full](#which-walks-a-cut-reads-in-full)

## Abridged walks

gfa-to-tabix stores a walk file in tiles. Where a tile is over its size budget,
it moves the rows of the costliest paths out of the tile into detail records. A
satellite array in a pggb graph is the usual case. The paths it moves are the
file's abridged walks.

A cut does one of two things with each abridged walk:

- **The cut reads the walk in full.** It fetches the walk's detail records and
  returns its steps as it does any other walk's
- **The cut leaves the walk hollow.** It returns the walk's steps on the
  reference, and one placeholder step for each run off the reference. A
  placeholder has the run's length in bp and no node, so a viewer can draw how
  long the run is and nothing of its sequence. The apps label a hollow walk
  `length only`

The `unabridged` option chooses the walks to read in full, and `abridged` in the
result lists the walks left hollow.

```ts
const cut = await walks.getCutForRange('chr6', start, end, {
  unabridged: ['HG002'],
})
hollowWalks(cut.abridged) // the walks left hollow, each with its bp
missedWalks(cut.abridged) // the walks of HG002 that did not fit
```

| Term          | Meaning                                                                    |
| ------------- | -------------------------------------------------------------------------- |
| Abridged walk | A walk the file stores partly in detail records                            |
| Detail unit   | The part of the file that holds a walk's detail records                    |
| Read in full  | The cut read the walk's detail records, so it has every step               |
| Hollow        | The cut did not, so each run off the reference is a placeholder            |
| Placeholder   | A step that stands for a run off the reference, with its bp and no node    |
| Missed        | A walk asked for by name or by `"all"` that the cut left hollow            |
| Stated steps  | The step count the file gives for an abridged piece, known before any read |

### Placeholders

- `isPlaceholder(id)` identifies a placeholder step. Its node, in `graph.nodes`
  and in the tables' `nodes` with `placeholders` set, has the run's bp as its
  length and the name `walk:start-end`. The name is the same in every cut, and
  the id is valid in its cut alone
- Two placeholders of equal bp may stand for different sequence, and a
  placeholder can stand for nodes of the reference where the reference passes a
  node more than once. Reading the walk in full is the way to tell
- A cut that reads every walk it keeps in full returns what a file written
  without abridging returns, within its budgets
- A fragment's `abridged`, and a departure's, list the pieces the cut did not
  load, each with its `steps` and the `detail` unit that holds it. The tables
  have the step counts as `walks.abridgedSteps` and `departures.abridgedSteps`

### Which walks a cut reads in full

| `unabridged`             | Reads in full                                     | A walk that does not fit    |
| ------------------------ | ------------------------------------------------- | --------------------------- |
| `"auto"` (the default)   | As many walks as fit the budgets                  | Stays hollow                |
| `["HG002", "HG00097#1"]` | The named walks first, then as many others as fit | Stays hollow, and is missed |
| `"all"`                  | Every walk                                        | Stays hollow, and is missed |
| `{ only: ["HG002"] }`    | The named walks, and no others                    | Stays hollow, and is missed |
| `"none"`                 | None                                              |                             |

- **`"auto"`** takes the walks with the fewest stated steps first. A hollow walk
  is never an error under `"auto"`
- **A list** names walks by PanSN prefix: `HG002` is every walk of the sample,
  `HG002#1` one haplotype and `HG002#1#chr6` one contig. The cut takes them in
  the list's order, then fills the room left as `"auto"` does
- A name that matches no abridged walk of the region asks for nothing, and is
  not missed. A name that matches no walk of the read at all, such as a misspelt
  sample, is in `abridged.unmatched`
- **`"all"`** reads every walk that fits the cut's own budgets, which can be
  slow where the budgets are raised
- **`{ only }`** takes a list and reads no walk beside it. An empty `only` is
  `"none"`
- **`"none"`** reads no detail record
- Leaving the option out and an empty list both mean `"auto"`
- `unabridgedStepBudget` is the most steps the walks read in full may add to the
  read, as their pieces state, whatever `unabridged` asks. It has no limit by
  default. A host with a limit on what it draws sets it without lowering
  `stepBudget`, and a walk asked for that does not fit it is missed
- The steps a piece states have no fixed relation to the steps the read keeps.
  On the HPRC GRCh38 file a stated step became 2.7 to 2.9 kept steps at the
  KIV-2 repeat (chr6:160.56-160.68 Mb) and about 0.01 at HLA class II
  (chr6:32.60-32.62 Mb). So one `unabridgedStepBudget` that suits one region can
  leave another hollow that would read whole. A viewer that serves every region
  passes none, or sets it only after a read proves too large to draw
- `unabridgedNodeLimit` is the most nodes and placeholders a read that reads
  walks in full may keep. It reads fewer walks in full to keep to it, down to
  none, and a read that reads none is never refused for it. A host that draws a
  read too large to show in full folded passes it in place of `tableNodeLimit`,
  so the read still returns
- Before a read chooses, it counts the nodes and placeholders a read keeps
  whichever walks it reads in full: those of the read with no walk in full, less
  the placeholders of its hollow walks. Where that count is over
  `unabridgedNodeLimit`, it reads none in full on its first try, since no choice
  of walks can bring it under
- Reading a walk in full can lower the count, where its placeholders outnumber
  the nodes its steps add. In a region of many hollow walks, as at KIV-2, a read
  under `unabridgedNodeLimit` that reads fewer in full can keep more nodes and
  placeholders than one that reads more
- A named walk, or one under `"all"`, that does not fit is missed, and
  `missedWalks` lists it:
  [A walk asked for that stays hollow](#a-walk-asked-for-that-stays-hollow)
- A cut that is over a limit with no walk read in full throws
  `RegionTooLargeError` whatever `unabridged` is, before it reads a detail unit

### How a cut chooses

These rules explain why a cut left a walk hollow, and most callers can skip
them.

- **Budgets.** A walk counts the steps its pieces state against the step budget,
  the read budget of 8 times the step budget, and the byte budget for its detail
  units. A piece of a tile the cut draws part of counts by the share drawn. Ties
  take file order, so the choice is the same every time
- **Whose budgets.** Walks named, and every walk under `"all"`, are chosen
  against the cut's own budgets. The rest are chosen against the cut's budgets
  where they are finite and against `WALK_BUDGETS` where they are not. A
  figure's cut has no budget to pass once it has read its walks, so it keeps
  every walk chosen and can read more in full than the browser preset
- **Two stages.** The cut chooses before it reads a detail unit, from each
  abridged piece's walk, stated steps and detail unit. It chooses again for the
  pieces of tiles it fetches to attach, which it meets after the window's detail
  reads. A walk left hollow at the first stage stays hollow
- **Named walks first.** Walks named, and every walk under `"all"`, come before
  the others at both stages. Where the second stage would leave a named walk
  hollow for room the others took at the first, the cut retries with fewer of
  the others
- **Retries.** Stated steps can understate what a cut keeps. A cut that is over
  a budget or `nodeLimit` once it has read its walks retries, reading fewer.
  These retries read their units from the file's [cache](caching.md)
  - The walks not named give way first
  - The named walks after the first give way next, and the cut keeps those
    earlier in the list first
  - The first named walk is left hollow once the cut has read it with no other
    walk and was still too large
  - A named walk left hollow leaves the others as they would be without it
  - After 12 retries the cut reads no walk in full
- **Unreadable detail.** A walk whose detail unit cannot be read or fails its
  checks stays hollow. Under `"auto"` that never fails a cut, and a named walk
  is then missed. A caller's abort still rejects the cut

### What a cut left hollow

The result of a cut, a graph read or a runs read has `abridged`, an
`AbridgedCut`:

| Field        | What it holds                                                                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `walks`      | One entry for each abridged walk the read read in full or left hollow                                                                                                  |
| `haplotypes` | How many haplotypes the read holds, the reference aside                                                                                                                |
| `requested`  | What `unabridged` asked for: `"all"`, or the names of a list or of `only`; no name under `"auto"` and `"none"`                                                         |
| `unmatched`  | The names in `requested` that match no walk of the read                                                                                                                |
| `advice`     | Set where a walk asked for is too large: `fitsBp` and `zoomHelps`                                                                                                      |
| `region`     | The `refName`, `start`, `end`, `context`, `contained` and `attachBp` of the read                                                                                       |
| `replay`     | What `unabridged: { sameAs }` reads: `read`, the walks the read took, and `windowOnly`, those it took at the region's tiles and left at the tiles it fetched to attach |

Each entry of `walks` has the walk's `name`, its `haplotype`, the `bp` of it
that are hollow, `fragmentBp`, those of them on the walk's fragments, and a
`status`:

| `status`     | Meaning                                                                         |
| ------------ | ------------------------------------------------------------------------------- |
| `'full'`     | The read has every step, and `bp` is 0                                          |
| `'loadable'` | Hollow, and nothing the read knows says naming its haplotype would not read it  |
| `'crowded'`  | Hollow, to make room for the walks read in full; read alone, it may fit         |
| `'tooLarge'` | Hollow, and known not to fit this region even with no other walk in full        |
| `'failed'`   | Hollow, because its detail unit could not be read; `error` has the read's error |

```ts
import { hollowWalks, missedWalks } from '@gmod/gfa-tabix'

const cut = await walks.getCutForRange('chr6', start, end, {
  unabridged: ['HG002'],
})
for (const walk of hollowWalks(cut.abridged)) {
  console.log(walk.name, walk.bp, walk.status)
}
missedWalks(cut.abridged) // the walks of HG002 that stayed hollow
```

- A walk asked for has `requestedAs`: the name as the list gave it, or the
  walk's haplotype under `"all"`
- The hollow bp beyond `fragmentBp` lie only on the walk's departures. A drawing
  of the fragments alone, such as a tube map, cannot place them, and counts the
  walks with `fragmentBp` above 0. A runs read has every hollow bp on its runs
- A `'tooLarge'` walk has `advice` of its own, asked for or not: how wide a
  region would read that walk alone, and whether a narrower region helps. A
  `'crowded'` or `'loadable'` walk has none, since the read does not know it to
  be too large for the region
- `hollowWalks(abridged)` is the entries with hollow bp, and
  `missedWalks(abridged)` those of them that were asked for. A walk whose detail
  could not be read and that has no hollow bp in the read is in `walks` as
  `'failed'` with `bp` 0, for its error
- `hollowByHaplotype(abridged)` sums the hollow walks by haplotype, for a list
  with one row a haplotype. A haplotype is `'failed'` where every hollow walk of
  it is, `'loadable'` where every one is, `'crowded'` where one is and none is
  `'tooLarge'`, and `'tooLarge'` otherwise
- A walk is `'tooLarge'` only where the read knows that naming it would leave it
  hollow:
  - A try of the read took it with no other walk in full and was over a limit
  - Its pieces have no detail unit, or state more steps or bytes than the
    budgets allow a walk read alone, so a read refuses it before reading it
  - A try that read it beside the walks the read took counted more nodes than
    the read by enough that the walk alone is over the node limit. A walk adds
    no fewer nodes alone than beside others
  - A try kept more steps of it in full, with the steps of the walks left
    hollow, than `stepBudget`
  - The nodes and placeholders the read keeps whichever walks it reads in full
    are already over `unabridgedNodeLimit`. The read with no walk in full can be
    over it by the placeholders of its hollow walks alone, and a walk is not
    `'tooLarge'` for those
  - It was asked for and stayed hollow, and the read took no other walk in full
- `'loadable'` and `'crowded'` are what is left, and both mean a load is worth
  offering. An estimate chooses between them: whether the walks of the haplotype
  fit the budgets beside the named walks the read took, from the steps their
  pieces state. A walk that was asked for and stayed hollow is never
  `'loadable'`
- A walk the estimate has not fit is `'crowded'` where the read took another
  walk in full, and `'loadable'` where it took none. So is a walk under a list
  that a try read in full and the read then left hollow beside a named walk,
  such as one a load pushed out. Under `"all"`, or for a list that names more
  than fit, a walk left for the room the walks before it took is `'crowded'`
- Where the read has a node limit, `nodeLimit` or `unabridgedNodeLimit`, the
  estimate also keeps to it, from the most nodes the read or a try of it kept
  for each step. That share is one for every walk of a read, and the nodes a
  walk adds depend on which walks are read beside it, so it can err both ways.
  It only chooses between `'loadable'` and `'crowded'`, and never makes a walk
  `'tooLarge'`
- So `'loadable'` and `'crowded'` can be wrong, where `'tooLarge'` rests on a
  refusal or a count of this read. A read that took no try with a walk cannot
  tell whether it fits a node limit: under `"none"` every hollow walk is
  `'loadable'` unless its stated steps or bytes rule it out, and a load of one
  too large comes back `'tooLarge'` with its advice. An app can then say why in
  one click, where a walk wrongly called `'tooLarge'` would have no load to try
- `advice.fitsBp` is about how wide a region reads the walks asked for that are
  too large, with no other walk in full. The region is centred on the middle of
  the read's, as a viewer zooms
- Where a try of the read built its cut with those walks in full and was
  refused, the advice counts where on the reference that cut kept their steps,
  so a region that wide reads them. Otherwise it estimates from the steps their
  pieces state
- Where the read has a node limit, the advice keeps to it from the most nodes
  the read or a try of it kept for each step, or from the nodes the walk is
  known to keep alone where that is more
- `advice.zoomHelps` is false where the region already fits, or where the region
  that would fit is narrower than `MIN_REGION_BP`, 1 kb. There the advice is to
  show fewer haplotypes. `abridged.advice` counts the `'tooLarge'` walks asked
  for, not the `'crowded'` ones
- `displacedSince(previous, next)` gives the haplotypes the `previous` read read
  in full that `next` leaves hollow, such as those a load pushed out. An app
  keeps the `abridged` of the cut it drew and passes it here

### A walk asked for that stays hollow

A read returns its result whether or not the walks asked for were read in full.
A caller that needs them checks `missedWalks`:

```ts
import { missedWalks } from '@gmod/gfa-tabix'
import { missedErrorText } from '@gmod/gfa-tabix/text'

const missed = missedWalks(cut.abridged)
if (missed.length > 0) {
  throw new Error(missedErrorText(cut.abridged))
}
```

- `missedWalks` is empty under `"auto"`, which asks for no walk by name
- A missed walk with `'tooLarge'` comes with `abridged.advice`. One with
  `'crowded'` may fit alone, so reading fewer haplotypes in full may read it.
  One with `'failed'` has the read's error as `error`, and a narrower region
  does not help it
- `missedErrorText(abridged)` names the walks and, where one is too large, says
  to use a smaller region or to show fewer haplotypes, and where one was crowded
  out, to read fewer haplotypes in full

### Counts and runs of a cut's region

- `getCountsForRange` and `getRunsForRange` take `unabridged` as a cut does, and
  runs return `abridged` too
- Both also take `unabridged: { sameAs: cut.abridged }`, which reads the walks
  that cut read, as far as it read them, and no others, whatever the budgets, so
  the three results agree
- `sameAs` throws a `TypeError` where the sequence, the region, `context`,
  `contained` or `attachBp` is not the cut's
- [Counts](counts.md) and [runs](runs.md) say where their own choice can differ
  from a cut's

### Values from a flag, URL or config

- `readUnabridged(value)` reads a flag, URL key or config value. A lone `auto`,
  `all` or `none` in any case is that value, `true` is `"all"` and `false` is
  `"none"`. Anything else is a comma-separated list of names, so a sample called
  `auto` inside a list is a name. Nothing, `null` and an empty string are
  `"auto"`
- The option itself reads `true` as `"all"`, `false` as `"none"` and `null` as
  `"auto"`, for a caller that passes a value from R or JSON as it is. Their
  types are not in the option's type
- Any other value, such as an unknown word or `{ only: 'HG002' }` with no list,
  throws a `TypeError`

### Words for hollow walks

Every string a viewer shows for a hollow walk is built by a function of
`@gmod/gfa-tabix/text`, so the apps and the R packages say the same thing. A
label is a haplotype, such as `IAI39#1`, and a bp readout is `bpReadout(bp)`,
such as `11 bp` or `106 kb`.

| Function                                      | Text                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| `hollowKeyText('app', 'loadable')`            | `length only: sequence not read yet`                                          |
| `hollowKeyText('app', 'crowded')`             | `length only: not read, to make room for the others`                          |
| `hollowKeyText('app', 'tooLarge')`            | `length only: too large to read here`                                         |
| `hollowKeyText('app', 'failed')`              | `length only: sequence could not be read`                                     |
| `hollowKeyText('print', 'tooLarge')`          | `length only: sequence not read`                                              |
| `hollowCountText(abridged)`                   | `3 of 90 haplotypes`                                                          |
| `hollowMarkText(bp)`                          | `106 kb · length only`                                                        |
| `offReferenceKeyText(ref)`                    | `sequence not on GRCh38 chr6's path`                                          |
| `ONE_WIDTH_NOTE_TEXT`                         | `one width: some haplotypes are length only here`                             |
| `hollowHoverText(label, bp, status)`          | `IAI39#1: 11 bp here, not read yet`                                           |
| `hollowHoverText(label, bp, status, 'print')` | `IAI39#1: 11 bp here, not read`                                               |
| `hollowHoverActionText(label, app)`           | `Click for details and Load IAI39#1 in full`                                  |
| `hollowDetailsTitleText(label, bp, status)`   | `IAI39#1: 11 bp not read yet`                                                 |
| `hollowDetailsBodyText(status)`               | `Only the length of this stretch has been read so far.`                       |
| `hollowTotalText(bp, status)`                 | `106 kb not read yet`, a haplotype's total                                    |
| `loadInFullText(label)`                       | `Load IAI39#1 in full`                                                        |
| `loadAllInFullText(n)`                        | `Load all 4 in full`                                                          |
| `loadingText(label)`                          | `Loading IAI39#1…`                                                            |
| `tooLargeHereText(label)`                     | `IAI39#1 is too large to read here`                                           |
| `crowdedHereText(label)`                      | `IAI39#1 was not read here, to make room for the others`                      |
| `CROWDED_ADVICE_TEXT`                         | `Read fewer haplotypes in full to read it.`                                   |
| `tooLargeAdviceText(advice, app)`             | `Zoom in to about 12 kb to read it.`                                          |
| `regionTooLargeText(advice, app)`             | `Open a region of about 12 kb or smaller to see the graph.`                   |
| `sequenceUnreadText(label)`                   | `IAI39#1's sequence could not be read`                                        |
| `unreadErrorText(error)`                      | The error's message, for the line under it                                    |
| `loadedInFullText(label, displaced)`          | `Loaded IAI39#1 in full. To make room, 1 other haplotype is length only now`  |
| `LENGTH_ONLY_HEADER_TEXT`, `notReadYetText`   | `Length only`, `11 bp not read yet`                                           |
| `ALWAYS_IN_FULL_TEXT`, `askedForText`         | `Always read in full:`, `IAI39#1 (too large here)`, `(could not be read)`     |
| `askedForText(label, 'crowded')`              | `IAI39#1 (no room beside the others)`                                         |
| `removeAskedText(label)`                      | `Show IAI39#1 as length only again`                                           |
| `ALL_ASKED_TEXT`, `REMOVE_ALL_ASKED_TEXT`     | `every haplotype`, `Read as many haplotypes in full as fit`                   |
| `missedText(abridged, app, label)`            | `IAI39#1 is too large to read in full here, so it stays length only. …`       |
| `missedErrorText(abridged, label)`            | The missed sentence, then `Use a smaller region.` or `Show fewer haplotypes.` |
| `unmatchedText(abridged)`                     | `No haplotype here matches Nope. Name a sample, such as IAI39, …`             |
| `unmatchedText(abridged, 'print', region)`    | `No haplotype over c:1-30 matches "Nope" in unabridged: name each by …`       |
| `hollowMessageText(abridged, region, label)`  | The R message, with no "yet"                                                  |
| `hollowNoteText(abridged, label)`             | The CLI note, with no "yet"                                                   |
| `docsFirstMentionText(label)`                 | The first mention in an app's docs                                            |

- A function that takes a `status` words each status its own way. Pass the
  walk's or the haplotype's status, so a walk crowded out or too large is not
  described as one not read yet. The `'loadable'` words give no reason, since a
  walk can be hollow for speed, because `unabridged` asked for none, or because
  the read could not tell whether it fits
- A stretch's hover and title give that stretch's bp. `hollowTotalText` gives a
  haplotype's bp summed over its stretches in the read, for a list or a menu.
  The read is the region with its context, so the total can pass what lies in
  the region alone, and the text names no stretch
- `tooLargeAdviceText` takes a walk's `advice`, and `regionTooLargeText` the
  `fitsBp` and `zoomHelps` of a `RegionTooLargeError`. Both word the advice by
  app as `missedText` does
- `missedText` advises by app: panbandage and pantubemap to open a smaller
  region, the plugin to zoom in, and where no smaller region would read the
  walks, to show fewer haplotypes, or in pantubemap that no smaller region would
  fit
- Where a named walk's detail unit could not be read, the notice says
  `IAI39#1's sequence could not be read (network down), so it stays length only.`,
  with no advice, and `missedErrorText` says the same in place of telling a
  figure to use a smaller region
- The hover, the details title, the key row and the asked-for list say
  `sequence could not be read` in place of `too large` where `status` is
  `'failed'`; a key row says so where every hollow walk in it failed
- `unmatchedText` is undefined where `abridged.unmatched` is empty. Its examples
  are the first walk of the read with a haplotype field, or `HG002#1#chr6` where
  none has one. `region` is the print form's name for the read, such as
  `chr6:1-30`

```ts
const cut = await walks.getCutForRange('R#0#c', 0, 30, {
  context: 0,
  unabridged: 'none',
})
hollowWalks(cut.abridged).map(walk =>
  hollowHoverText(walk.haplotype, walk.bp, walk.status),
)
// ownends.R over R#0#c:0-30 with no context, among others:
// 'S#1: 70 kb here, not read yet'
// 'V#1: 20 bp here, not read yet'
```

- `abridgedWalks(tables)` lists the same walks from a cut's tables, as
  `{ name, bp }`

`pnpm blocks-equality <walks.gz or URL>` checks a walk file: over random windows
on its abridged tiles, the cut that reads no walk in full must agree with the
cut that reads every walk in full.

## Units a cut reads

A cut reads these units of the file, each once:

- **The window's tiles and departure blocks,** which are the units that overlap
  the window and its context
- **`blocks` units,** one for each of those tiles that abridges a walk the cut
  keeps and does not read in full
- **Detail units,** for the pieces of the walks `unabridged` reads in full
- **Tiles fetched to attach,** for each departure that leaves or rejoins on the
  window or its context ([Departures](cut.md#departures)) and has its own steps
  in a tile outside the window's

A departure that only lies over the window, with both ends elsewhere, adds its
line in the departure blocks and no tile.

`getBytesForRange(refName, start, end, { context, attachBp })` adds these up
before a cut is made:

- The result is exact for a cut that keeps every walk and reads none in full,
  `unabridged: 'none'`
- With `keep` or `haplotypes` it is an upper bound, since fewer walks need fewer
  `blocks` units and attached tiles
- A cut that reads walks in full also reads their detail units, which
  `getBytesForRange` does not count, and no `blocks` unit for them
- It reads the departure blocks, so it throws a `DepartureReadError` past
  `departureByteBudget`

### Serving a walk file

- The reader fetches units by single-range HTTP requests, merging ranges that
  touch
- At open it checks the directory against the file's length, which over HTTP
  comes from `Content-Range`. A server must expose that header to cross-origin
  readers, or the reader skips the check
- A unit or table that does not match the directory throws a `WalkFormatError`
- gfa-to-tabix's
  [walks-format.md](https://github.com/GMOD/gfa-to-tabix/blob/main/docs/walks-format.md)
  describes the file
