# Structural forms

A form is a group of haplotypes that make the same structural changes over a
window. Use forms to show which structural changes the haplotypes of a region
have, and how many haplotypes have each combination. Two calls make them:

- `getFormsForRange` reads each haplotype's departures from the reference.
  `getWholeFormsForRange` reads on past the range's edges until each change
  touching it is whole
- `structuralForms` groups the haplotypes by those departures

```ts
import { describeForm, formTag, structuralForms } from '@gmod/gfa-tabix'

const region = { refName: 'chr1', start: 109_680_000, end: 109_715_000 }
const haplotypes = await walks.getFormsForRange(
  region.refName,
  region.start,
  region.end,
)
const result = structuralForms(haplotypes, { window: region })
result.forms.map(f => `${f.members.length} ${describeForm(f)}`)
// ['306 del 18.4kb', '156 ref']
result.forms.map(f => formTag(f, result))
// ['del 18.4kb', 'ref']
```

| Term      | Meaning                                                                                              |
| --------- | ---------------------------------------------------------------------------------------------------- |
| Window    | The region the forms are made for                                                                    |
| Departure | A place where a walk leaves the reference at one breakpoint and rejoins at another                   |
| Mark      | One structural change of one haplotype, made of one or more departures                               |
| Floor     | The smallest change a form tells apart, `floorBp`                                                    |
| Site      | A span of the reference where the haplotypes' marks overlap                                          |
| State     | One kind of change at one size at a site                                                             |
| Carrier   | A haplotype whose marks give a state                                                                 |
| Call      | A haplotype has a call at a site where its walks span the site inside the window once (`calledOver`) |
| Form      | A group of haplotypes that make the same structural changes over the window                          |

## Reading the departures

- `getFormsForRange` returns, for each haplotype:
  - Its departures, with exact REF span and ALT length
  - The bp it walks inverted
  - The bp it walks again
  - `covered`, the reference one of its walks spans
  - `passedTwice`, the reference it passes two or more times, such as a tandem
    copy, absent where there is none
  - `gaps`, the places where its walks stop at a departure with `gap: true` or
    start again past one, absent where there are none
- A visit to a far copy is an insertion where the walk leaves for it, with the
  copy a second pass over the reference it lies on
  - A walk makes one where a short stretch of a contig aligns to a copy
    elsewhere on the chromosome, and the contig carries on from where it left
  - A stretch counts as one where it lies further off on the reference than the
    contig is long between leaving and returning. Several copies in turn count
    together. A tandem copy starts at its junction, so it never counts
  - A contig reads the same whichever way the file stores it
  - Read as two jumps, it would be a deletion and a tandem copy of all the
    reference between, with no call anywhere there
- `calledOver(haplotype, start, end, window)` says whether a haplotype has a
  call over a span: `covered` holds it, each stretch of `passedTwice` touching
  it lies wholly inside it, clear of the window's edges, and no departure with
  `loaded: false` touches it
- `getFormsForRange` keeps to `FORMS_STEP_BUDGET` steps, or to a larger
  `stepBudget`
- `getFormsForRange` also takes `byteBudget`, and throws a `RegionTooLargeError`
  past either budget
- `referenceGaps` takes the runs of N in the reference sequence, as
  `[start, end]` pairs. A departure that leaves one out states no change
- Its other options are `departureByteBudget`, `referenceSample`, `signal` and
  `onProgress` (see [Progress](#progress))
- `getFormsForRange` reads no abridged walk in full. It returns the departures
  that a cut reading every abridged walk in full gives
- `walkDepartures` reads the same departures from a cut you already have
- The result of `getFormsForRange` is plain data, so a worker can post it
- Grouping again at another floor needs no new cut
- `structuralForms` took under 0.1 s in every window we measured

## Reading changes whole

A change that runs past a window's edge makes no mark, since what the haplotype
does past the edge is unread, and a haplotype whose walk in the window lies
under such a change has no call there. A change under the floor on both sides,
with the walks read 50 bp (`joinBp`) past its far end, is known whole: the
haplotype keeps its call under it, and the change counts as any other where a
site sums its changes. A departure over contig the read did not load, between
two pieces of a walk the read holds, has `loaded: false`: its sides are sums
over that contig, which may hold any number of changes, so it makes no mark and
its haplotype has no call where it lies, as for a change past an edge.

So does a departure whose two sides cannot be compared, which has `gap: true`
too:

- One across a [gap in the assembly](cut.md#gaps-in-an-assembly), whose
  `altLength` leaves the N out
- One over contig the graph left out (`missingBp`). Minigraph-Cactus leaves out
  a stretch of 10 kb or more that it aligned nowhere, and that stretch can be
  the reference's own sequence. At chr2:88,807,032-88,817,606 HPRC's v2.1 graph
  lacks 10,571 bp of HG00128#2 that match GRCh38 at all but 5 bases
- One that leaves out a run of N in the reference, where `referenceGaps` lists
  it. How long the reference is there is not known
- One that leaves or rejoins the reference under 50 bp from where its walk stops
  at one of these, and the next one as near to that. A graph's builder may match
  1 to 4 bp between contig it left out and the next jump, and the jump would
  then read as a deletion. Arabidopsis Rabacal-1 has 2 bp at Chr2:3,557,246,
  after 482 kb its graph lacks, and the 1,343 bp it jumps next are in those

A haplotype's `gaps` lists the places where its walks stop at such a departure
or start again past one, and a site at such a point has no call either.

For the changes past an edge, `getWholeFormsForRange` reads on to their far
ends:

```ts
const read = await walks.getWholeFormsForRange(
  'chr1',
  103_645_519,
  103_674_554,
  {
    maxBp: 150_000,
  },
)
const result = structuralForms(read.haplotypes, { window: read })
```

- Past an edge a change crosses, the read widens to the change's far end and 1
  kb more, and on until no change crosses either edge
- `start` and `end` give the window read. Pass the result as `window`, so the
  forms are made for that window
- `whole` is false where that window would be wider than `maxBp`, 300 kb by
  default, or past a budget. The read is then the range alone, and a change
  running past its edge states nothing
- A departure with `loaded: false` whose far end lies past `maxBp` widens
  nothing. The other changes are still read whole, and its haplotype has no call
  where it lies
- A departure with `gap: true` never widens the read, since no read shows it
  whole
- `exclude` names samples whose changes widen nothing, as `structuralForms`
  takes it
- `crossedSpan(haplotypes, window)` is one widening step on departures you
  already have
- A range no change crosses reads as `getFormsForRange` reads it

## Reading from the lines of an events file

A walk file holds every change of every haplotype. For forms at a floor of 1 kb
that is more than is needed, and most of a read's time goes on it. An
[events file](lines.md) can hold each walk without its small changes, and both
reads take the departures from there with `lines`:

```ts
const walks = new WalkFile({ walksUrl, eventsUrl })
const lines = { floorBp: 1000 }
const read = await walks.getWholeFormsForRange('chr6', 32_485_358, 32_600_000, {
  lines,
})
const result = structuralForms(read.haplotypes, {
  window: read,
  floorBp: lines.floorBp,
})
```

- `floorBp` is the floor you pass to `structuralForms`, or less. It has to be
  the `floor` of `getLinesHeader()` or more, or the read throws a `RangeError`
- The read throws a `NoLinesError` where there is no events file, it has no
  lines, or the sequence has a [hole](runs.md). It does not go to the walk file
  by itself
- Pass `referenceGaps` here too. The file does not say where a walk leaves out a
  short run of N in the reference, so each walk over one gets a departure with
  `gap: true` there
- The first read of a sequence fetches its lines whole. Later ones make no
  request, and the step and byte budgets do not apply

The marks at `floorBp` are the ones the walk file gives, but for these:

- A change under the floor is not there. Two of them on two passes of one
  stretch do not add up to a mark, and one beside a `gap` on another pass has no
  `gap`
- A read of the walk file does not load the contig a haplotype reads far from
  the window, and can so leave a change with no call that the lines hold whole
- Where a haplotype leaves out a run of N in the reference and less than the
  floor beside it, only the N has no call. From the walk file, what it leaves
  out beside the N has none either
- `getWholeFormsForRange` reads the other changes whole where one of them is too
  wide for `maxBp`. From the walk file the read is then the range alone. A
  change under the floor widens no read. So the window read can be another one
- The haplotypes come in the order of their paths' names

To check forms against the walk file, read them again without `lines`.

## Progress

`onProgress` is called as a read moves to its next phase. Most of a read's time
goes in decoding after its bytes arrive, so a byte count says little; the phase
is what changes.

```ts
const read = await walks.getWholeFormsForRange('chr6', 32_485_358, 32_600_000, {
  onProgress: p => {
    console.log(p.phase, p.start, p.end, 'read' in p ? p.read : '')
  },
})
```

| `phase`      | What the read is doing                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------- |
| `records`    | Reading the departure records over `start`–`end`, to learn how far the changes touching it run |
| `fetching`   | Fetching the compressed tiles of the window `start`–`end`                                      |
| `cutting`    | Decoding the walks out of the tiles. Not reported with `lines`                                 |
| `departures` | Tracing each haplotype against the reference                                                   |

- `records` comes from `getWholeFormsForRange` alone, once per widening the
  records call for
- `fetching`, `cutting` and `departures` carry `read`, the window's read counted
  from 1. `getFormsForRange` makes one read
- No phase carries a total: a whole-forms read learns whether it needs another
  read only when the one before ends
- The calls are made from the reading thread, so a worker can post each one
  while it goes on reading

## Options

| Option          | Effect                                                                             | Default          |
| --------------- | ---------------------------------------------------------------------------------- | ---------------- |
| `window`        | The region. Marks must touch it, and `auto` reads its width                        |                  |
| `floorBp`       | The smallest change a form tells apart                                             | `'auto'`         |
| `minCarriers`   | The fewest haplotypes a state or form needs                                        | 1%, at least one |
| `joinBp`        | Departures of one haplotype nearer than this on the reference join into one change | 50               |
| `exclude`       | Samples to leave out, such as a second reference stored as a haplotype             | none             |
| `foldRareForms` | Fold states and forms under `minCarriers` into a common one they agree with        | true             |

`floorBp: 'auto'` depends on the window's width:

| Window width | Floor |
| ------------ | ----- |
| Under 25 kb  | 50 bp |
| 25 to 300 kb | 1 kb  |
| Above 300 kb | 10 kb |

Forms that become identical at a higher floor merge.

## Result fields

| Field          | Contents                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `forms`        | Each form's `members`, `marks`, `net` change, and `states`, one key per informative site                                    |
| `sites`        | Each site's span, its `states`, and whether it is `edge` or `shared`                                                        |
| `informative`  | The indices of the sites that tell forms apart                                                                              |
| `placed`       | How many haplotypes are in a form, so a form's share is its members over `placed`                                           |
| `unplaced`     | The haplotypes with no call in the window and no form                                                                       |
| `pastEdge`     | Those of `unplaced` with a change touching the window that runs past one of its edges, or over contig the read did not load |
| `rareCarriers` | The haplotypes with a state or form under `minCarriers` that does not stand as a state                                      |

- A mark has `kind`, `refStart`, `refEnd`, `refLength`, `altLength` and `delta`
- A mark in a result also has its `site` and its `state` key at that site
- `formStateAt(result, form, site)` is a form's state key at any site
- A site's state lists `members`, the haplotypes of the forms in it, and
  `carriers`, those whose own change is exactly that state. A rare change folds
  into a common one it agrees with, so print `members` beside a form
- The last form can be `other`, with key `OTHER_STATE`. It holds the haplotypes
  no common form fits, and has no marks

| State key constant | Meaning                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `REFERENCE_STATE`  | No change                                                                                                   |
| `NO_CALL_STATE`    | No call                                                                                                     |
| `RARER_STATE`      | A rare change that agrees with no state the site keeps, where too few others agree with it closely to stand |
| `OTHER_STATE`      | The key of the `other` form                                                                                 |

## Mark kinds

| Kind          | Meaning                                                                      | Label                 |
| ------------- | ---------------------------------------------------------------------------- | --------------------- |
| `deletion`    | Leaves out reference and has 0 bp of the haplotype's sequence in its place   | `del 18.4kb`          |
| `insertion`   | Has sequence of the haplotype and leaves out 0 bp of reference               | `ins 22kb`            |
| `replacement` | Has bp on both sides, at any ratio                                           | `repl 32.7kb->58.7kb` |
| `inversion`   | Net change under the floor, with inverted bp at or over it                   | `inv 12kb`            |
| `duplication` | A step back along the reference; `repeatedBp` and `copied` describe the copy | `dup 94.1kb`          |

- `refLength` is the bp of reference the mark leaves out
- `altLength` is the bp of the haplotype in their place
- `delta` is their difference, `altLength - refLength`. A caller colours a
  replacement as a loss or a gain by the sign of `delta`
- A replacement stays a replacement at any size on either side. GSTT1's
  departure of 37,159 bp of reference against 6 bp is `repl 37.2kb->6bp`
- A deletion and an insertion elsewhere are two changes, however near they are
- A mark is made of the departures that change the reference's length, walk it
  backwards or walk it again. A SNP beside a deletion therefore neither widens
  the deletion nor changes its label

## Labels

- `markTag(mark)` is the label of one mark, as in the table above
- `formTag(form, result)` labels a form in about 20 characters, for a row label
  - It gives the form's largest change, then ` +N` for the rest, as in
    `del 32.7kb +1`. ` +N` counts changes only: `no call` and `rarer` are named
    once, where they are all a form has or tell it from another
  - It leaves out the changes every form shares
  - Where two forms would get the same label, it gives the changes that tell
    them apart, as in `del 32.7kb, del 6.37kb`
- `describeForm(form)` lists every change, largest first
- `sizeTag` writes sizes to 3 significant figures: `94bp`, `6.46kb`, `1.2Mb`

| Form or state                   | Label     |
| ------------------------------- | --------- |
| A form with no change           | `ref`     |
| A form with only shared changes | `shared`  |
| The rare state                  | `rarer`   |
| The no-call state               | `no call` |

## Grouping rules

| Rule         | Decision                                                                                                                                                                                                                                                                |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Floor        | Changes under 50 bp are left out. At a site up to 1 kb wide the floor applies to a haplotype's net change over the site                                                                                                                                                 |
| Join         | Departures of one haplotype less than `joinBp` apart join. One under 50 bp on both sides joins only another such                                                                                                                                                        |
| Sites        | A mark that `minCarriers` haplotypes share is common, and overlapping common marks form one site                                                                                                                                                                        |
| States       | A state is one kind of change at one size, to 2 significant figures. At a site wider than 1 kb it also has a place                                                                                                                                                      |
| Rare states  | A state under `minCarriers` folds into the nearest common state it agrees with. Where it agrees with none, a rare state that `minCarriers` of those left over agree with closely stands as a state and takes them; the rest are `rarer`                                 |
| Rare forms   | A haplotype in a form under `minCarriers` joins the largest common form it agrees with at every site, and `other` where none fits                                                                                                                                       |
| No calls     | A haplotype has no call at a site its walks do not span inside the window. It has none either where it passes the same reference twice, in two walks or in one, unless the site holds the whole of that stretch away from the window edges, as VCF callers treat a copy |
| Edge sites   | A site where most haplotypes have no call is marked `edge`. It is keyed as any other, a haplotype with no call there stating `no call`                                                                                                                                  |
| Shared sites | A site where every form has the same state is `shared`, left out of the key and out of `formTag`                                                                                                                                                                        |

- Two marks are shared where each covers at least half of the other on the
  reference, or where they overlap and their starts and their ends each lie
  under `joinBp` apart, since departures that near join into one change
- Two changes agree in any of four cases:
  - Both are under the floor
  - They differ by less than the floor
  - They differ by less than a tenth of the larger
  - They differ by less than the last figure a state key gives their size: 1 kb
    for 10-99 kb
- Two changes agree closely in the last two cases. A rare state stands only with
  changes that agree with it closely, since no common state vouches for its size
- `foldRareForms: false` keeps every haplotype's state at every site. Use it for
  a scorer that compares sizes
- A haplotype is placed where its walks reach the window and it has a call at a
  site that is not `edge`, or every site is `edge`. Since a copy the haplotype
  walks twice takes its call at the sites inside the copy, a haplotype whose
  tandem copy covers every site that is not `edge` is unplaced
- A haplotype is placed by the sites it has a call at. One with a gap or a
  contig's end over the rest of the window can so be in the form with no change,
  which its `covered` and `departures` show
- A drawing of the forms draws every site, `edge` ones included, and a
  haplotype's `no call` there as no call. Before 14.0.0 no form stated anything
  at an `edge` site

## Limits

- **A window inside an inversion.** A walk lying wholly inside an inverted block
  looks the same as a contig the graph stores back to front
  - A window inside an inversion therefore reports the haplotypes with the
    inversion as reference
  - A window that reaches either flank by one step tells the two apart
- **Extra copies of a repeat.** Whether an extra copy of a repeat is a
  `duplication` or an `insertion` depends on how the graph collapsed the repeat.
  AMY1's copies are duplications, and LPA's and MHC's are insertions
- **Adjacent copies of single nodes.** A walk such as `+1 +2 +2 +3 +3 +4` passes
  the reference of nodes 2 and 3 twice as one stretch, so it has no call over
  node 2 alone, though it enters and leaves that span once. The rule errs toward
  no call there

- **A far copy at a contig's end.** A contig that ends at a far copy never
  returns, so its jump there is still read as a deletion or a tandem copy. A
  window that sees only one of the two jumps reads it the same way

## Validation

We scored the forms on the published HPRC v2.1 GRCh38 walk file against the
assemblies. The file has 462 haplotypes once GRCh38 and CHM13 are left out.

| Window | Walk net = assembly | Forms at 50 bp / 1 kb |
| ------ | ------------------- | --------------------- |
| GSTM1  | 405/405             | 2 / 2                 |
| C4     | 407/407             | 11 / 10               |
| LPA    | 406/406             | 26 / 30               |
| MHC    | 407/407             | 29 / 14               |

On the same file in 14.0.0, read with `getFormsForRange` on 2026-12-11:

- At chr9:43,379,635-43,399,635 every site is `edge`. 13.4.2 put 144 haplotypes
  in one `ref` form, 44 of them carrying a called change there
- At chr22:20,329,748-20,379,249 HG03540#1 walks a 32 kb tandem copy,
  20,340,048-20,372,520. 13.4.2 gave it one call over the copy holding both
  copies' departures; HPRC's raw VCF calls each site there once. It now has no
  call inside the copy

[The design notes](../agent-docs/structural-forms-design.md) have the
measurement behind each grouping rule and the full validation.
