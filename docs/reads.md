# Large genomic regions and abridged walks

A cut reads every selected haplotype's walk through the region, so the bytes to
download and the nodes to draw grow with the region's width and the number of
haplotypes. A cut over one of its limits throws. Where a stretch of the graph is
too large for any window, the file stores its costliest paths as abridged walks,
which a cut reads in full where `unabridged` asks and they fit.

## Large genomic regions

| Limit                 | Counts                                                           | Error                 |
| --------------------- | ---------------------------------------------------------------- | --------------------- |
| `byteBudget`          | Compressed bytes of the tiles and `blocks` units the cut fetches | `RegionTooLargeError` |
| `stepBudget`          | Steps the cut keeps, the own steps of departures included        | `RegionTooLargeError` |
| `nodeLimit`           | Nodes the cut keeps, placeholders not among them                 | `RegionTooLargeError` |
| `placeholderLimit`    | Placeholders the cut keeps                                       | `RegionTooLargeError` |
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
  passes both limits

## Abridged walks

In a tile over its budget, gfa-to-tabix moves the rows of the costliest paths
out of the tile into detail records. A satellite array in a pggb graph is the
usual case.

- By default a cut returns an abridged piece with its steps on the reference and
  one placeholder step for each run off the reference. The placeholder has the
  run's bp and no node
- `unabridged` names the walks a cut reads from their detail records. A cut that
  reads every walk it keeps in full returns what a file written without
  abridging returns, within its budgets
- `isPlaceholder(id)` identifies a placeholder step. Its node, in `graph.nodes`
  and in the tables' `nodes` with `placeholders` set, has the run's bp as its
  length and the name `walk:start-end`. The name is the same in every cut, and
  the id is valid in its cut alone
- Two placeholders of equal bp may stand for different sequence, and a
  placeholder can stand for nodes of the reference where the reference passes a
  node more than once. Reading the walk in full is the way to tell
- A fragment's `abridged`, and a departure's, list the pieces the cut did not
  load, each with its `steps` and the `detail` unit that holds it. The tables
  have the step counts as `walks.abridgedSteps` and `departures.abridgedSteps`

### Which walks a cut reads in full

`unabridged` takes what a spec states, and `null` and `[]` are `"auto"`:

| `unabridged`             | Reads in full                                                    | A walk that does not fit |
| ------------------------ | ---------------------------------------------------------------- | ------------------------ |
| `"auto"` (the default)   | As many walks as fit, fewest stated steps first                  | Stays hollow             |
| `["HG002", "HG00097#1"]` | The walks under each PanSN prefix, in list order, then as `auto` | Missed, if it is named   |
| `true`                   | Every walk, fewest stated steps first                            | Missed                   |
| `false`                  | None                                                             |                          |

- The cut chooses per walk from each abridged piece's walk, stated steps and
  detail unit before it reads a detail unit. It chooses again for the pieces of
  tiles it fetches to attach, which it meets only after the window's detail
  reads, and a walk left hollow at the first stage stays hollow
- Walks named, and every walk under `true`, come before the others at both
  stages. Where the second stage would leave a named walk hollow for room the
  others took at the first, the cut cuts again with fewer of the others
- A walk counts the steps its pieces state, a piece of a tile the cut draws part
  of by the share it draws, against the step budget, the read budget of 8 times
  the step budget, and the byte budget for its detail units. Ties take file
  order, so the choice is the same every time
- Walks named, and every walk under `true`, are chosen against the cut's own
  budgets. The rest are chosen against the cut's budgets where they are finite
  and against `WALK_BUDGETS` where they are not. A figure's cut, with no budget
  to pass once it has read them, keeps every walk so chosen, so it can read more
  in full than the browser preset, which cuts again where its reads prove too
  large
- A cut that proves too large once it has read its walks, over a budget or
  `nodeLimit`, cuts again reading fewer. The walks not named give way first;
  then the named walks after the first, in the list's order; and the first named
  walk is left hollow only once it was read with no other. A named walk left
  hollow leaves the others as they would be without it. After 12 tries that
  prove too large, the cut cuts once more reading no walk in full. These cuts
  read their units from the file's [cache](caching.md)
- A walk whose detail unit cannot be read or fails its checks stays hollow.
  Under `auto` that never fails a cut; a named walk is then missed. A caller's
  abort still rejects the cut
- A cut too large with no walk in full throws `RegionTooLargeError`, before it
  reads a detail unit, whatever `unabridged` says

### What a cut left hollow

The cut's result has `abridged`, an `AbridgedCut`:

| Field              | What it holds                                                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hollow`           | Each walk with a hollow stretch: `name`, its `bp` here, its `haplotype`, `loadable`, whether naming the haplotype would read it here, and `reason`, `'size'` or `'unread'` |
| `hollowHaplotypes` | How many haplotypes have a hollow stretch                                                                                                                                  |
| `haplotypes`       | How many haplotypes the cut holds, the reference aside                                                                                                                     |
| `inFull`           | The walks the cut read in full                                                                                                                                             |
| `unread`           | Each walk whose detail unit could not be read, with the `error`                                                                                                            |
| `missed`           | Where a named walk, or one under `true`, stays hollow: `names`, `all` for `true`, and `fitsBp` and `zoomHelps`                                                             |

- A walk's `reason` is `'unread'` where its detail unit could not be read or
  failed its checks, and `'size'` where it was left hollow to keep the cut
  within its budgets
- Each of `missed.names` has the `name` as the list gave it, or a haplotype
  under `true`, the hollow `haplotypes` it covers, and a `reason`, `'unread'`
  where every walk it covers could not be read
- `fitsBp` is about how wide a region reads the names missed for their size,
  each read with what every cut keeps, from what their pieces state. A list and
  `true` give the same advice for the same walk. `zoomHelps` is false where the
  window already fits that estimate, or where the region that would fit is
  narrower than `MIN_REGION_BP`, 1 kb: there the advice is to show fewer
  haplotypes
- `onMissed: 'report'`, the default and the browser preset's, returns the cut
  with `abridged.missed` set. `onMissed: 'throw'`, the figure preset's, throws
  an `UnabridgedMissedError`, a `RegionTooLargeError` with `abridged` and its
  `zoomHelps`, and with `cause` where an unread detail unit left a named walk
  hollow. The cut checks for a miss before it does anything more
- `loadable` is false for a walk that was named, or under `true`, and missed,
  for a walk whose detail unit could not be read, and for a named walk the cut
  read and then left hollow. For any other walk it estimates, before the reads,
  whether the named walks the cut read with that walk fit the budgets, each
  likely step counted as many times over as a try that proved too large kept
- `displacedSince(previous, next)` gives the haplotypes the `previous` cut read
  in full that `next` leaves hollow, such as those a load pushed out. An app
  keeps the cut it drew and passes it here; the reader makes no second cut
- `getCountsForRange` and `getRunsForRange` take `unabridged` the same way, and
  runs return `abridged` too. Both take `inFull`, a cut's `abridged.inFull`, to
  read exactly the walks that cut read in full: [counts](counts.md) and
  [runs](runs.md) say where their own choice can differ from a cut's
- `readUnabridged(value)` reads a flag, URL key or config value: a lone `auto`,
  `true` or `false` in any case is that, and anything else is a comma-separated
  list of names, so a sample called `auto` inside a list is a name

### Words for hollow walks

Every string a viewer shows for a hollow walk is built by an exported function,
so the apps and the R packages say the same thing. A label is a haplotype, such
as `IAI39#1`, and a bp readout is `bpReadout(bp)`, such as `11 bp` or `106 kb`.

| Function                                     | Text                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------- |
| `hollowKeyText('app', true, 'size')`         | `length only: sequence not read yet`                                          |
| `hollowKeyText('app', false, 'size')`        | `length only: too large to read here`                                         |
| `hollowKeyText('app', false, 'unread')`      | `length only: sequence could not be read`                                     |
| `hollowKeyText('print', false, 'size')`      | `length only: sequence not read`                                              |
| `hollowCountText(abridged)`                  | `3 of 90 haplotypes`                                                          |
| `hollowMarkText(bp)`                         | `106 kb · length only`                                                        |
| `offReferenceKeyText(ref)`                   | `sequence not on GRCh38 chr6's path`                                          |
| `ONE_WIDTH_NOTE_TEXT`                        | `one width: some haplotypes are length only here`                             |
| `hollowHoverText(label, bp, loadable, why)`  | `IAI39#1: 11 bp here, not read yet`                                           |
| `hollowHoverActionText(label, app)`          | `Click for details and Load IAI39#1 in full`                                  |
| `hollowDetailsTitleText(label, bp, ok, why)` | `IAI39#1: 11 bp not read yet`                                                 |
| `HOLLOW_DETAILS_BODY_TEXT`                   | `Only the length of this stretch was read, to keep the region quick to open.` |
| `loadInFullText(label)`                      | `Load IAI39#1 in full`                                                        |
| `loadAllInFullText(n)`                       | `Load all 4 in full`                                                          |
| `loadingText(label)`                         | `Loading IAI39#1…`                                                            |
| `tooLargeHereText(label)`                    | `IAI39#1 is too large to read here`                                           |
| `sequenceUnreadText(label)`                  | `IAI39#1's sequence could not be read`                                        |
| `unreadErrorText(error)`                     | The error's message, for the line under it                                    |
| `loadedInFullText(label, displaced)`         | `Loaded IAI39#1 in full. To make room, 1 other haplotype is length only now`  |
| `LENGTH_ONLY_HEADER_TEXT`, `notReadYetText`  | `Length only`, `11 bp not read yet`                                           |
| `ALWAYS_IN_FULL_TEXT`, `askedForText`        | `Always read in full:`, `IAI39#1 (too large here)`, `(could not be read)`     |
| `removeAskedText(label)`                     | `Show IAI39#1 as length only again`                                           |
| `missedText(abridged, app, label)`           | `IAI39#1 is too large to read in full here, so it stays length only. …`       |
| `missedErrorText(abridged, label)`           | The missed sentence, then `Use a smaller region.` or `Show fewer haplotypes.` |
| `hollowMessageText(abridged, region, label)` | The R message, with no "yet"                                                  |
| `hollowNoteText(abridged, label)`            | The CLI note, with no "yet"                                                   |
| `docsFirstMentionText(label)`                | The first mention in an app's docs                                            |

- `missedText` advises by app: panbandage and pantubemap to open a smaller
  region, the plugin to zoom in, and where no smaller region would read the
  walks, to show fewer haplotypes, or in pantubemap that no smaller region would
  fit
- Where a named walk's detail unit could not be read, the notice says
  `IAI39#1's sequence could not be read (network down), so it stays length only.`,
  with no advice, and `missedErrorText` says the same in place of telling a
  figure to use a smaller region
- The hover, the details title, the key row and the asked-for list say
  `sequence could not be read` in place of `too large` where `reason` is
  `'unread'`; a key row says so where every hollow walk in it is unread
- `hollowHaplotypes(abridged)` sums the hollow walks by haplotype, for a list
  with one row a haplotype

```ts
const cut = await walks.getCutForRange('R#0#c', 0, 30, {
  context: 0,
  unabridged: false,
})
cut.abridged.hollow.map(walk =>
  hollowHoverText(walk.haplotype, walk.bp, walk.loadable, walk.reason),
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
  `unabridged: false`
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
