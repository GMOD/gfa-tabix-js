## [14.11.1](https://github.com/GMOD/gfa-tabix-js/compare/v14.11.0...v14.11.1) (2027-01-02)

### Bug Fixes

- A read of runs holds the haplotypes that jump its window ([0f1ce3f](https://github.com/GMOD/gfa-tabix-js/commit/0f1ce3f1e1794246c79cb8f4b151ba9ebc8396f9))

  - `abridged.haplotypes` of `getRunsForRange` counts a haplotype that leaves the
    reference before the range and rejoins it after, as `getGraphForRange` does
  - Such a haplotype named in `unabridged` is no longer listed in
    `abridged.unmatched`, which is for names that no walk of the read has

## [14.11.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.10.0...v14.11.0) (2027-01-02)

### Documentation

- The README says that the walk file holds nodes too, so it is enough to draw the haplotypes ([9025819](https://github.com/GMOD/gfa-tabix-js/commit/90258191985915d1933ddb86903856fdcc0b2877))
- The README shows how to simplify a graph with graph-fold ([b503c9c](https://github.com/GMOD/gfa-tabix-js/commit/b503c9ca3d4ef959ace6a483e0883e0017895c72))

  - A new section passes the `tables` of `getGraphForRange` to `foldGraph` of
    `@jbrowse/graph-fold`, which merges differences smaller than a threshold into
    the reference and keeps the structural variants
  - The README links to the API reference in place of a list of every docs page.
    The sections on `GfaTabixFile` and `MovedCopiesFile` are in the API reference
- The README covers large regions in brief and has fewer links ([1ec4ff0](https://github.com/GMOD/gfa-tabix-js/commit/1ec4ff0f249a72ef5fccc45b76cbe9e43e018aef))

  - "Large regions" says what `unabridged` and `abridged.walks` are for, and
    leaves the limits and each walk's `status` to `docs/reads.md`
  - The graph-fold example explains `lengthOnly`, and names `getRunsForRange` and
    `foldRuns` for a region of megabases
- The graph-fold example counts each haplotype once ([18d5cc3](https://github.com/GMOD/gfa-tabix-js/commit/18d5cc3525e144c748ad64c26ca69b7a8d866f05))

  - The example gives each walk's `haplotype` to `foldGraph`. Without it, a
    haplotype with several walks in the region was counted once for each
  - The README says that `fold.folded` is false where a graph can't be folded, and
    that `fold.reason` says why
  - The `gfa-to-tabix` command has the `--refs` option that `--walks` needs
  - "Going further" in the API reference lists `MovedCopiesFile` and `pairWalks`
- Fold examples size a deletion across the edge of the region ([eaaa6aa](https://github.com/GMOD/gfa-tabix-js/commit/eaaa6aab783fb10e832586afa190cc210ea65a9b))

  - The README's graph-fold example reads with `contained: true` and passes `ends`
    and `indexOfFirstBase`. Without them, a deletion across the edge of the region
    had 0 bp, reference from outside the region counted as inserted sequence, and
    places did not count from the start of the chromosome
  - The README says which differences a fold does not list, and that a deletion can
    be a moved copy, which is sequence the haplotype has close by
  - "Runs for a fold" has the whole code that turns the result of
    `getRunsForRange` into the input of `foldRuns`

### Features

- FoldGraphInput and foldRunsInput make the input of graph-fold ([889d738](https://github.com/GMOD/gfa-tabix-js/commit/889d738c5707381ac53352014ad54c2d287a17fb))

  - `foldGraphInput` turns a read of `getGraphForRange` into the nodes, tracks and
    options of `foldGraph` from `@jbrowse/graph-fold`, which merges differences
    under a threshold into the reference
  - `foldRunsInput` turns a read of `getRunsForRange` or `getLineRunsForRange` into
    the input of its `foldRuns`, for a range of megabases
  - Both need a read with `contained: true`, and throw where a walk goes on to
    reference outside the range
  - The result of `getGraphForRange` has `holes`, the stretches of the sequence
    that no line of the reference covers. A fold made with these functions does not
    take a hole past the range for a deletion
- A fold is the same whichever walks a read has in full ([c6b8a0f](https://github.com/GMOD/gfa-tabix-js/commit/c6b8a0f3001e8fbde9c7a760fdd5268d9dfa48d4))

  - `foldGraphInput` and `foldRunsInput` fold a stretch that a read has the length
    of alone, and not its nodes, by that length. The haplotypes of one insertion
    are counted together, whether or not the read has each of them in full
  - The README says that `cluster: true` lists the insertions at one place as one

### Tests

- The sweep of fold inputs has 120 s, as other sweeps do ([9d254cb](https://github.com/GMOD/gfa-tabix-js/commit/9d254cb10184e5880b05444d16b9a1495bb2866d))

## [14.10.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.9.0...v14.10.0) (2026-12-31)

### Chores

- Take @gmod/bgzf-filehandle 6.9.0 ([9c3ebb4](https://github.com/GMOD/gfa-tabix-js/commit/9c3ebb4f225ab3361c57b555eb3e3b7a87743ea3))

### Features

- PairWalks finds the stretches two haplotypes share ([19c0ca4](https://github.com/GMOD/gfa-tabix-js/commit/19c0ca4e7cb0cb82184c4b91113bcdf175dfef92))

  - `@gmod/gfa-tabix/pairs` exports `pairWalks`, which pairs the steps of two
    walks that pass the same node, as chains that run the same way along both
  - An inversion or a moved block comes as a chain of its own, and what follows a
    copy-number change is still paired
  - `minSharedBp`, `cut` and `maxChains` say how short a chain may be, whether it
    is cut at wide gaps, and how many to look for

## [14.9.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.8.0...v14.9.0) (2026-12-29)

### Chores

- Take @gmod/bgzf-filehandle 6.8.8 ([a1822c1](https://github.com/GMOD/gfa-tabix-js/commit/a1822c1c8c14ad0fe647a88df3f18dfdbbdd1766))

### Features

- Forms are read from an events file's lines ([3db31c1](https://github.com/GMOD/gfa-tabix-js/commit/3db31c11a1b8d76e97a5543699a3bd95e4aa8cf8))

  - `getFormsForRange` and `getWholeFormsForRange` take `lines: { floorBp }`. The
    departures then come from the lines of the events file, which hold each walk
    without its changes under 1 kb, and not from the walk file. Pass the result to
    `structuralForms` with that `floorBp` or a higher one
  - The marks are the walk file's at that floor. `docs/structural-forms.md` says
    where the two can differ
  - A `floorBp` under the file's `floor` is a `RangeError`. A `WalkFile` with no
    events file, one without lines, and a sequence with a hole in the reference are
    a `NoLinesError`

## [14.8.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.7.0...v14.8.0) (2026-12-28)

### Features

- GetRunsForRange takes the threshold its runs are folded at ([a2c8550](https://github.com/GMOD/gfa-tabix-js/commit/a2c8550df6cb62f2c1a8710f7836a41a2f7e106f))

  - `threshold` is the bp a caller folds the runs at. The read then folds away the
    changes under it as it reads them: a stretch goes on over them, and
    `foldedAway` lists each with its place, the bp it skips and the bp it adds
  - `@jbrowse/graph-fold` 6.3.0's `foldRuns` takes `foldedAway`, and gives the fold
    it gives of the whole runs. An earlier graph-fold ignores it, so leave
    `threshold` out with one
  - Changes less than 50 bp apart that together reach the threshold are kept, as
    are those near a turn, a jump or a walk's end. `docs/runs.md` says what else
    differs in the result
  - 2 Mb of the MHC with 463 haplotypes reads and folds in 6 s where it took 30,
    and 10 Mb in 1.2 GB where it took 5.5
  - Without `threshold` the result is as before
- GetLineRunsForRange reads runs of a whole chromosome ([8522634](https://github.com/GMOD/gfa-tabix-js/commit/8522634923fa55370b2ed10b82bcc6880e650b75))

  - An events file of gfa-to-tabix 6.9.0 or later holds each line of the walk file
    without its small changes. `WalkFile.getLineRunsForRange` returns them as runs,
    for a caller that draws only the changes of `threshold` bp or more. One request
    reads a sequence, and later ranges of it read nothing
  - `threshold` is required, and one under the file's `floor` is a `RangeError`.
    `foldedAway` gives the bp that the changes left out of each stretch add and
    skip, as `foldRuns` takes them. Their places are not in the file
  - `getLinesHeader` gives `floor`, `apart` and `nRuns`, or undefined where there
    are no lines. Compare `apart` with the distance your fold joins changes by
  - A `NoLinesError` says that the `WalkFile` has no events file, or one with no
    lines
  - `docs/lines.md` says how these runs differ from `getRunsForRange`'s, which
    counts can't be had from them, and which lines of a contig can be joined into
    one walk

### Chores

- Take @gmod/tabix 3.13.4 and @gmod/bgzf-filehandle 6.8.7 ([bc978e0](https://github.com/GMOD/gfa-tabix-js/commit/bc978e0cdb781067d39f3f4b26f3c9e9e3dc5ef9))

## [14.7.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.6.0...v14.7.0) (2026-12-27)

### Features

- MovedCopiesFile reads the list of moved copies ([7c685e3](https://github.com/GMOD/gfa-tabix-js/commit/7c685e31e23982c901bcf08a2f8517fac8ec5025))

  - A graph can have a haplotype skip a stretch of the reference that its own
    contig has near by, turned round or a little further on. The list of moved
    copies beside a walk file names these haplotypes
  - `new MovedCopiesFile({ file, walks })` takes a filehandle of
    generic-filehandle2. `getMovedCopies(refName)` gives every listed stretch of a
    sequence. The file is read once
  - A list is refused as a whole where it is for another graph or reference, names
    a sequence or a haplotype that the walk file lacks, is cut short or has a
    broken line
  - `withoutMovedCopies(haplotypes, moved)` leaves a haplotype that the list names
    with no call where its skip lies inside a listed stretch, and where what it
    adds stands inside the place of a copy

## [14.6.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.5.0...v14.6.0) (2026-12-26)

### Features

- A departure over contig the graph left out states no change ([b182c76](https://github.com/GMOD/gfa-tabix-js/commit/b182c76f8a76d3730d7b0c4691b355f78f09743b))

  - `getFormsForRange` and `walkDepartures` give a departure with `missingBp`
    `gap: true` and `loaded: false`, as one across a run of N. The contig its
    graph left out can be the reference's own sequence: HPRC's v2.1 graph lacks
    10,571 bp of HG00128#2 at chr2:88,807,032 that match GRCh38 at all but 5
    bases, and its form read "repl 10.6kb->10.6kb"
  - `referenceGaps`, on `getFormsForRange`, `getWholeFormsForRange` and
    `walkDepartures`, takes the runs of N in the reference sequence. A departure
    that leaves one out reads the same way, since how long the reference is there
    is not known
  - A departure under 50 bp of the reference from where a walk stops at any of
    these reads the same way too, and so does the next one as near to it. The
    graph may hold 1 to 4 bp between contig it left out and a jump, which would
    otherwise read as a deletion of its own
  - `structuralForms` makes no mark of any of them, `getWholeFormsForRange`
    doesn't widen to the far end of the first two, and `calledOver` makes no call
    across one or at a point where it leaves or rejoins the reference
  - A departure with no `missingBp` near it, over no listed run of N, reads as
    before

## [14.5.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.4.2...v14.5.0) (2026-12-25)

### Features

- A departure across a gap in an assembly says so ([9e70216](https://github.com/GMOD/gfa-tabix-js/commit/9e70216fde8ea4b00669d0a9f62c053ac4ba595f))

  - `nBp`, on a departure and in the `departures`, `gaps`, run-end and `ownRuns`
    tables, is how many of its `missingBp` are N in the haplotype's assembly, from
    a walk file's `nBp:i:` tag. The length of a run of N is often a placeholder,
    so don't join the two sides of one
  - `getFormsForRange` and `walkDepartures` give such a departure `gap: true` and
    `loaded: false`, and leave the N out of its `altLength`. `structuralForms`
    makes no mark of it, and `getWholeFormsForRange` doesn't widen to its far end
  - A haplotype's `gaps` lists where its walks stop at one or start again past it.
    `calledOver` makes no call across a gap or at such a point
  - `getHeader()` has `nRuns`, how many runs of N the file's writer read a list
    of. Where it is undefined, a departure with no `nBp` says nothing about N
  - A file with neither tag reads as before

## [14.4.2](https://github.com/GMOD/gfa-tabix-js/compare/v14.4.1...v14.4.2) (2026-12-24)

### Bug Fixes

- Cancelling one graph read no longer fails another ([151cfa4](https://github.com/GMOD/gfa-tabix-js/commit/151cfa43f4d69c84b1f35b08c1ece6a8935db5ed))

  - `GfaTabixFile` reads the header of a one-file graph (`{ graph }`, a
    `.graph.bed.gz`) once for every `getGraphForRange` call on it. A call
    cancelled through its `signal` during that read made the calls waiting beside
    it reject with its `AbortError`. It now rejects alone
  - A `WalkFile` method given a `signal` that has already aborted, such as
    `getUnits` or `getReferenceSequences`, leaves no unhandled rejection where its
    read then fails. Node ends a process on one by default

## [14.4.1](https://github.com/GMOD/gfa-tabix-js/compare/v14.4.0...v14.4.1) (2026-12-22)

### Performance Improvements

- A cut that leaves walks hollow places its steps once ([4d41495](https://github.com/GMOD/gfa-tabix-js/commit/4d41495d9a24fa65b84640cb8087bf0bbca46479))

  - `getGraphForRange` worked out where every kept step lies again for each
    walk it left hollow, to label it. It does so once, so every HPRC haplotype
    over LPA's KIV-2 repeat, chr6:160,614,797-160,680,000, takes 3.5 s where
    it took 11 s
  - The results are the same

## [14.4.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.3.0...v14.4.0) (2026-12-20)

### Bug Fixes

- An anchored cut drops alleles that hang outside the window ([659a574](https://github.com/GMOD/gfa-tabix-js/commit/659a574ab7bb0238b42b98f9334dfa2705fee2bd))

  - gfa-to-tabix files a bubble under the whole span of each reference
    segment it touches, so a long segment through the window brought
    bubbles from its far end, or from the backbone past it, into the cut:
    at chr5:52-56 Mb on the HPRC fold10000 tier a 61,535 bp allele at
    57.75 Mb
  - `anchoredCut` now drops an allele whose every link to the window's
    reference lands outside the window on one side, read from each link's
    strand, and a backbone link between two places outside the window on
    one side. The backbone step onto the flank each side stays, as does a
    link jumping the window, and an allele landing in the window, or on
    both sides of it, stays whole
  - `landsOutside`, `strandedAlleles` and `landing` are exported
- An anchored cut says its bubbles are whole and keeps moved stubs ([7edee1f](https://github.com/GMOD/gfa-tabix-js/commit/7edee1fe32afde5bf390d9dfae5c03b416867780))

  - The anchored layout's text carries `wb:i:1` in its header
    (`WHOLE_BUBBLES_TAG`): every bubble under the range is whole, so an
    allele end with no link is a dead end of the graph and a viewer can fold
    it by its length. The contig layout's text has no such tag, since a cut
    that hops along links can stop partway through an allele
  - A component that gfa-to-tabix's `--max-component` left on its own
    coordinates comes with no links between its segments, so each segment is
    a stub, tagged `mv:i:1`, that the cut cannot judge alone. Such stubs are
    no longer dropped as hanging outside the window, where together they
    could land on both sides of it
  - `formatSubgraph` takes the header's extra tags as a third argument, and
    `strandedAlleles` a test for a moved segment

### Documentation

- A moved stub's bubbles are not whole under `wb:i:1` ([5aa3a6a](https://github.com/GMOD/gfa-tabix-js/commit/5aa3a6adf04faa0bea834615d2b59fc41c8b847e))

  - The anchored cut's `wb:i:1` says an allele end with no link is a dead end
    of the graph, except on a segment tagged `mv:i:1`: the cut holds none of
    the links joining it to the rest of its moved component. On the demo's
    fine tier at chr1:2.7-3.0 Mb, all 242 link-less sides of the cut's moved
    stubs have links in the whole tier
  - `WHOLE_BUBBLES_TAG`'s comment says the same

## [14.3.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.2.2...v14.3.0) (2026-12-18)

### Bug Fixes

- GetEvents holds parsed rows within the cache bounds ([88e17e2](https://github.com/GMOD/gfa-tabix-js/commit/88e17e2cf628c20916eb3eccad07f09cf26d98e0))

  - Each events unit's parsed rows are kept within `maxCacheBytes`,
    `cacheIdleTimeoutMs` and `cacheBudget`, weighed by the memory they hold;
    coarse and fine are held once each, and `all` merges them on return
  - Each call returns its own arrays, and every row is frozen, so a caller
    that changes its result changes no other caller's
  - `getEvents` throws a `TypeError` for a `level` other than `'coarse'` or
    `'all'`
  - A unit whose rows are refused is read again on the next call rather than
    refused from the bytes held

### Features

- GetEvents reads an events file beside the walk file ([1aa2648](https://github.com/GMOD/gfa-tabix-js/commit/1aa2648c3fbcc69ca8f02198fbb7c592286ff72b))

  - `WalkFile` takes `eventsUrl`, `eventsPath` or `eventsFilehandle`, and
    `eventsIdxUrl`, `eventsIdxPath` or `eventsIdxFilehandle` for its
    directory. An events file is what `gfa-to-tabix events` (6.3.0) writes:
    per reference sequence, the runs of tiles each haplotype steps and each
    place a haplotype leaves the sequence and rejoins it by 1,000 bp or more,
    or on the other strand. None is looked for where none is given
  - `getEvents(refName, { level })` gives `{ length, cover, events }`, or
    undefined with no events file. `level: 'coarse'` (the default) reads the
    sequence's coarse unit alone, its cover rows and events of 100 kb or more;
    `'all'` adds the fine unit, merged in row order. A haplotype is its place
    in `getHeader().haplotypes`; `times[k]` is how often `haps[k]` takes the
    event
  - `EventsPairingError` is thrown where the events file's `walks:Z:` is not
    the FNV-1a 64 hash of the walk file's `.idx`
  - `fnv1a64` is exported

## [14.2.2](https://github.com/GMOD/gfa-tabix-js/compare/v14.2.1...v14.2.2) (2026-12-18)

### Bug Fixes

- A visit to a far copy reads the same on a contig stored either way ([9b22ea3](https://github.com/GMOD/gfa-tabix-js/commit/9b22ea30975b00a3c8f1c2e4319820e1a5e0b324))

  - A contig and the same contig stored on the other strand give the same
    departures and `covered` in `walkDepartures`, `getFormsForRange` and
    `getWholeFormsForRange`. Since 14.2.1 some chains of three or more jumps
    read differently one way than the other
  - Copies a walk visits are listed in `covered` in reference order

## [14.2.1](https://github.com/GMOD/gfa-tabix-js/compare/v14.2.0...v14.2.1) (2026-12-17)

### Bug Fixes

- A visit to a far copy reads as an insertion ([96c6fa4](https://github.com/GMOD/gfa-tabix-js/commit/96c6fa4a664a6883be46b935def053e8c4065a59))

  - A walk whose short stretch aligns to a copy elsewhere on the chromosome, and
    which then carries on from where it left, is an insertion there in
    `walkDepartures`, `getFormsForRange` and `getWholeFormsForRange`. It was a
    deletion and a tandem copy of all the reference between
  - `calledOver` gives a call over the reference such a walk jumps across, where
    it gave none. `passedTwice` lists the copy where the walk passes it in its
    place too
  - `covered` lists a copy the walk passes nowhere else as a span of its own

## [14.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.1.2...v14.2.0) (2026-12-14)

### Bug Fixes

- A walk that turns round on R outside a read's drawn stretch is covered and passed twice over the window as a wider read sees it ([9c88beb](https://github.com/GMOD/gfa-tabix-js/commit/9c88beba6d7cade3a113ef3c34e24ffbb9d3b24a))

  walkDepartures took a fragment's place on R from its first and last steps
  and its listed departures only, so where a path turned round beyond the
  drawn stretch, where the cut lists no departure, it closed each pass at the
  last departure as a point and dropped the R walked between it and the turn
  on both passes. It now also reads each turn from the fragment's own steps.
- A haplotype's covered and passedTwice over a window no longer change with how far the read reaches where the read lacks part of its path between two departures, or holds a pass along R and a pass against it that end near each other ([c81f1e9](https://github.com/GMOD/gfa-tabix-js/commit/c81f1e9ba5456edc523548e03cacf16c52f997c3))

  walkDepartures read each run of touching fragments and departures of a path
  as a chain of its own, and dropped from covered the R two chains reached.
  Contig the read does not hold broke the chain: between one departure
  record's rejoin and the next one's leave, or the next piece over the drawn
  stretch, a path's pieces lie in tiles the cut does not read. A wider read
  held them, read one chain and covered the same R. All the cut holds of a
  path is now one chain. A cut holds every piece and lists every departure
  over its drawn stretch, so in such a gap the path is neither on the drawn
  stretch nor jumping over it: it reads as R the path follows where the gap
  is as long on R as on the contig, the same way round, and as bp of the
  path's own otherwise.

  A chain that walks R both ways was read back to front where its last
  stretch with length ended behind where its first began. Those two ends are
  where the read's edge and the path's last small departures fall, so a walk
  that turned round in the read was forward in one read and backwards in
  another. The chain's own first and last places on R decide now, a departure
  record's far end included.

  Consumer-visible, in getFormsForRange and the reads built on it:
  - R a contig visits twice with unread contig between is covered and listed
    in passedTwice, as a read holding both visits gave it, where it was left
    out of covered. calledOver still gives it no call
  - the unread contig between two such visits is a departure: a jump back
    with its copied stretch, or R replaced by the gap's bp
  - a walk that turns round reads forward wherever a departure record places
    it on R before the turn, so the R it skips there is one departure across
    the window rather than R with no call

  On the HPRC v2.1 MC walk file, haplotypes whose covered over the window
  differs from a wider read's: chr16:14,932,805-14,952,805 against
  14,900,000-14,990,000, 1 before and 0 now; chr22:18,682,622-18,782,622
  against 18,500,000-18,950,000, 100 before and 9 now. passedTwice differs
  for none before or now. The 9 hold only steps against R in the narrow read,
  which reads them back to front, and steps along R in the wide one.

  structuralForms.test.ts is formatted as oxfmt gives it.
- A departure over contig the read did not load says so (loaded: false) and states no change: structuralForms and formsCheck read it as unread, so it makes no mark or site, its haplotype has no call at any site it touches, a point included, and an unplaced haplotype with one is in pastEdge ([3cb310f](https://github.com/GMOD/gfa-tabix-js/commit/3cb310fc5907fa5adcb609512098e12ac7b6faa7))

  chainCrossings already knew a crossing ran over unread contig, but readPath
  dropped it, so a consumer could not tell such a departure, whose sides are
  sums over contig the read never held, from a real one. On chr22 HG00126#1
  read "18,783,703-18,863,181: 79,478 bp replaced by 81,072 bp", where the
  steps hold 430 small changes, the largest a 1,446 bp insertion. Departure
  now carries `loaded: false` there; invertedBp, repeatedBp and `copied` count
  only what the read holds.

  Consumer-visible, in getFormsForRange, getWholeFormsForRange and
  structuralForms:
  - such departures carry `loaded: false`
  - a joined piece holding one is unread wherever it lies, as a piece past an
    edge not read whole is: it makes no mark, and the haplotype has no call at
    the sites it touches and on the R under it
  - pastEdge also lists an unplaced haplotype with such a piece in the window
  - formContradictions decides by the same rule, and reports a change or call
    stated over unloaded contig

  walkRuns' fixture sweep compares departures without `loaded`: the runs read
  a placeholder or a departure record's own bp as not loaded, which
  walkDepartures reads whole.

  On the HPRC v2.1 MC walk file, with jb2hubs' page, against 14e5f89: no row
  name or count differs at chr16:14,932,805-14,952,805 or
  chr22:18,682,622-18,782,622; at chr22 NA21309#2 moves to not read whole.
- CalledOver gives no call over a span a departure with loaded: false touches, and getWholeFormsForRange no longer gives up reading whole where such a departure's far end lies past maxBp ([1e9fbef](https://github.com/GMOD/gfa-tabix-js/commit/1e9fbef896c3b7f57487a4b9e9b32ae40c40c742))

  Since 14e5f89 all a cut holds of a path is one chain, and contig the read
  does not hold between two of its pieces is a departure with loaded: false.
  structuralForms and formsCheck read such a departure as no call, but
  calledOver, which takes covered and passedTwice, still answered that the
  haplotype has a call under it. gfa-to-tabix's nightly VCF check decides as
  calledOver does, and read 1,170 calls as contradicting the VCF:

  - chr2:12.50 Mb, HG02074#1 and chr22:20.33 Mb, HG03471#2: the window lies
    inside an inversion of 11.4 Mb and of 970 kb. The read holds the pass
    against R over the window and both breakpoint records, not the contig
    between, so the chain reads one departure from breakpoint to breakpoint,
    not loaded, over R the VCF genotypes from the pass against R
  - chr22:20.33 Mb, HG01175#1: the pass along R leaves at 20,355,358 and
    rejoins at 20,367,762 over 14.5 kb the read does not hold, and the R
    between is walked once, against R, 1.9 Mb earlier on the contig

  Before 14e5f89 each piece was a chain of its own and those calls agreed
  with the VCF. A wider read holding the contig between reads the same
  departures loaded, so the one chain stays; the calls are now no call.

  A departure not loaded also widened a whole read: at chr10:1,541,886 one
  from NA18967#1's contig start at 12,622 to the read's first step, beside a
  1.8 kb deletion crossing the window's start, asked for a 1.5 Mb window, so
  the read was the range alone and no haplotype's deletion was read whole.

### Documentation

- The 14.1.2 changelog says what the cut speedup means for a caller ([3bce929](https://github.com/GMOD/gfa-tabix-js/commit/3bce929e6eebaa05490fc6175304f40d08b44aa7))

## [14.1.2](https://github.com/GMOD/gfa-tabix-js/compare/v14.1.1...v14.1.2) (2026-12-14)

### Performance Improvements

- Cutting a window is about 15% faster again: since 11.0.0 every cut scanned all its steps for walks held as placeholders, even when it kept none. It now skips that scan, which brings cuts on HPRC chr22 windows back to 10.3.0's time ([eb70e67](https://github.com/GMOD/gfa-tabix-js/commit/eb70e67f0cb43582bfef92566cc82f2dc9b7c344))

## [14.1.1](https://github.com/GMOD/gfa-tabix-js/compare/v14.1.0...v14.1.1) (2026-12-14)

### Bug Fixes

- A summed change's bar spans every piece its label counts ([5ce5596](https://github.com/GMOD/gfa-tabix-js/commit/5ce5596789cdc37221d18377ca5670ee47c12cfd))

  - At a site up to 1 kb wide, `structuralForms` sums a haplotype's plain
    pieces (its insertions, deletions, replacements and changes under the
    floor there) into one summed change. That mark's `refStart`–`refEnd` now
    spans every piece it sums, the same pieces its `refLength`, `altLength`
    and `delta` add up
  - It spanned only the pieces reaching the floor alone, while its sides
    counted every piece, so its bar could be narrower than the bp its label
    says it leaves out: at HPRC chr1:108,374,700-108,375,000 "repl 86bp->4bp"
    spanned 52 bp and now spans 116
  - The sides keep counting every piece because the net change they make is
    what the floor applies to and what the state keys on; spanning the larger
    pieces alone would leave a label true of the bar only by dropping the
    small pieces of a repeat's change that the sum exists to add up
  - `refLength` stays the bp of R the pieces leave out, as for any joined
    mark, so a bar can still be wider than that where unchanged R lies
    between pieces ("repl 7bp->63bp" there spans 94 bp)
- A change that only abuts a window's edge neither widens a whole forms read nor counts as touching the window: a stretch touches where it covers some of the window, a point where it lies within its edges ([27c14ac](https://github.com/GMOD/gfa-tabix-js/commit/27c14ac20c4e2dc7ba10d0a3fd2d12e051c3be66))
- Forms and their checker take a piece, a site or a walk as at a window or site only where it covers some of it or is a point within its edges, never where it only abuts it ([609199b](https://github.com/GMOD/gfa-tabix-js/commit/609199bd338d1614e8794757f37b587f3574ea96))

  What consumers now see differ, with the commit before:
  - pastEdge no longer lists an unplaced haplotype whose only crossing change abuts a window edge, so jb2hubs no longer shows it as not read whole
  - a small piece abutting the window or a site no longer adds into a summed site there, so its haplotype keeps the state its own change at the site makes
  - a haplotype whose walks end where the window starts, or start where it ends, is unplaced rather than placed in the reference form, and no longer counts toward the haplotypes in the window
  - formContradictions decides touching by the same rule, so it reports no net contradiction for a piece forms leaves out at an edge

### Chores

- The release gate hands the claims gate jb2hubs' hubtools and lanes sources beside its website's, which the page imports and gate-ada.sh stages from there ([04d2c15](https://github.com/GMOD/gfa-tabix-js/commit/04d2c15079ebfd603259cad3af173f03969372f2))

## [14.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v14.0.0...v14.1.0) (2026-12-11)

### Features

- Forms reads report their phase through `onProgress` ([9981482](https://github.com/GMOD/gfa-tabix-js/commit/9981482b8033674d752f5934127611ddb70b3ba0))

  - `getFormsForRange` and `getWholeFormsForRange` take `onProgress`, called
    with a `FormsProgress` as the read moves to its next phase
  - A phase is `records` (a whole-forms read reading the departure records that
    say how far the changes touching the window run), then for each read of a
    window `fetching` its compressed tiles, `cutting` the walks out of them and
    `departures`, tracing each haplotype against the reference
  - `fetching`, `cutting` and `departures` carry `read`, the window's read
    counted from 1, and every phase carries the `start` and `end` it covers
  - No phase carries a total: a whole-forms read learns whether it needs another
    read only when the one before ends

### Performance Improvements

- A cut names each walk's haplotype once, not once per fragment ([b43a2d5](https://github.com/GMOD/gfa-tabix-js/commit/b43a2d5e24e2741f1137be4242b8bb8bdc0fcf1b))

  - A cut that reads its walks abridged parsed the haplotype from the name of
    every fragment and departure; it now does so once per walk, which took
    0.6 s off a 10 s read of HLA class II

## [14.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v13.4.2...v14.0.0) (2026-12-11)

### Bug Fixes

- FormTag's "+N" counts changes, not each site with no call ([78ac42d](https://github.com/GMOD/gfa-tabix-js/commit/78ac42dd7030d7ceaa246e2cce75518fbc3294fe))

  - `formTag` named "no call" and "rarer" once per site, so a form with no
    call at two sites read `no call +1`, as if it made one more change
  - "+N" now counts changes only. "no call" and "rarer" are named once,
    where they are all a form has or tell it from a form with the same
    changes, as in `del 2kb, no call` beside `del 2kb`

### Documentation

- CalledOver and passedTwice, the no call and edge site rules ([e3a2fb5](https://github.com/GMOD/gfa-tabix-js/commit/e3a2fb5bac0d5d8a84408613b50206b05a9bdd2b))

  - The API reference has a section on `covered`, `passedTwice` and
    `calledOver`
  - Structural forms says a haplotype passing the reference twice has no
    call there unless the site holds the whole stretch, that an edge site is
    keyed as any other and must be drawn, how placement follows, and that
    adjacent copies of single nodes err toward no call
  - Its validation lists the HPRC GRCh38 windows the change was measured at

### Features

- PassedTwice and calledOver tell where a haplotype has a call ([48e79ef](https://github.com/GMOD/gfa-tabix-js/commit/48e79ef7ae044465b03c598a2232a454e2f54ba3))

  - `getFormsForRange` and `walkDepartures` give each haplotype
    `passedTwice`: the stretches of reference it passes two or more times,
    absent where there is none. A pass is a stretch a walk follows on the
    reference, on either strand, or a jump forward over reference on one
    strand. A tandem copy, a stretch walked forward and again inverted, and
    a contig visiting the window twice all pass their reference twice
  - `covered` is unchanged: a stretch passed twice is still in it
  - `calledOver(haplotype, start, end, window?)` says whether a haplotype
    has a call over a span: `covered` holds it, and each stretch of
    `passedTwice` touching it lies wholly inside it, clear of the window's
    edges. A site holding a whole copy is entered and left once, as VCF
    callers call it; a site inside a copy, or straddling its end, is not
  - `structuralForms` and `formContradictions` call a haplotype at a site by
    `calledOver`, so a tandem copy no longer reads as one call holding both
    copies' departures
  - Where `calledOver` takes a haplotype's call at a site, placement can
    change: a haplotype whose tandem copy covers every site that is not
    `edge` is unplaced
  - Adjacent copies of single nodes, such as `+1 +2 +2 +3 +3 +4`, have no
    call over node 2 alone though they enter and leave it once; the rule
    errs toward no call there
- **BREAKING** Forms key every site, so an edge site's no calls never read as ref ([19d38d6](https://github.com/GMOD/gfa-tabix-js/commit/19d38d6ad80ebc651883f2e5d8b13d91e0f27e58))

  - An edge site is one most haplotypes in the window have no call at. It
    was left out of the form key, so its haplotypes read `ref` there
    whatever they carry
  - Every site is now keyed, a haplotype with no call there stating `.`
    (`NO_CALL_STATE`), so such a form reads `no call` in place of `ref`
  - `Site.edge` stays, as a description. `formStateAt` gives a form's state
    at an edge site, where it gave `undefined`, and `formContradictions`
    checks it there
  - Which haplotypes are placed is as before
- A site's states list the haplotypes of the forms in them ([462c0f8](https://github.com/GMOD/gfa-tabix-js/commit/462c0f8f7e977a11836a56597915b336271f22c2))

  - Each state of a site in `structuralForms` has `members`: the haplotypes of
    the forms in that state, rare changes folded into it included
  - `carriers` is unchanged: the haplotypes whose own change gives the state
  - Print `members.length` beside a form's row. `carriers.length` can be much
    smaller than the number of haplotypes the rows in that state hold

### Tests

- Calls checked against the walks themselves ([ee8f0e2](https://github.com/GMOD/gfa-tabix-js/commit/ee8f0e223deeaa1633d7b5066a4ce57d14e0c15c))

  - A test reads every fixture's GFA, counts how often each haplotype's
    consecutive reference steps cross a point, and holds every call
    `calledOver` makes over the spans of a window grid to exactly one
    crossing at each end. Named calls are pinned, so a reader that never
    calls cannot pass
  - `formContradictions` reports `copied`: a call stated at a site that a
    member's tandem copy (its departure's `copied` span) overlaps without
    lying inside it

## [13.4.2](https://github.com/GMOD/gfa-tabix-js/compare/v13.4.1...v13.4.2) (2026-12-11)

### Bug Fixes

- A chain covers the R it walks and the R its forward crossings span ([59c7a95](https://github.com/GMOD/gfa-tabix-js/commit/59c7a95c8c07692326923254790bc005ffbc22a0))

  - A chain's covered R is now its stretches with length along R and the R
    each forward crossing spans, merged, where it was one span from its first
    stretch to the furthest any reached. A point on R and a jump back cover
    nothing of their own
  - A chain beginning at the far end of a departure whose fragment the cut
    lacks, such as a contig's jump back from 1.1 Mb ahead to walk the window a
    second time, covered only that point, so the window read as covered once
    and listed the departures of both visits under one call. Such a second
    visit now meets the documented rule: R that two chains of a haplotype
    reach has no call. At chr14:105.69 Mb on the HPRC GRCh38 walk file, four
    haplotypes whose contigs walk the IGH window twice lose their call there,
    and with it 919 calls the VCF disagreed with
  - A haplotype whose only walk over the window follows such a jump gains the
    call it lacked, as at chr15:20.60 and chr22:18.89 Mb
  - A walk that jumps back no longer covers R it never walks: `+3 +4 +1`
    covers 0-100 and 600-1700, not the 100-600 between
  - A tandem copy inside one chain keeps its call, and the departures
    `getFormsForRange` and `walkDepartures` list are as before

### Chores

- Chore: preversion holds the packed tarball to the nightly VCF check ([00127f4](https://github.com/GMOD/gfa-tabix-js/commit/00127f448ca396df18cbfcf2a2cb3f9036a7a38b))

  - `scripts/vcf-gate.sh [tgz]` runs gfa-to-tabix's
    `docs/walks-container/checks/vcf-nightly/gate-ada.sh` on ada, taken from
    its origin/main, which reads the check's windows through the tarball's
    `getFormsForRange` and holds every haplotype's call to HPRC's raw VCF and
    to `expected.tsv`
  - `scripts/claims-gate.sh` runs it last, on the tarball it packed for the
    claims gate, so a release whose calls differ from the accepted ones stops
    before it is tagged

## [13.4.1](https://github.com/GMOD/gfa-tabix-js/compare/v13.4.0...v13.4.1) (2026-12-10)

### Bug Fixes

- A point on R no longer turns a chain's walked stretches round ([c15f7be](https://github.com/GMOD/gfa-tabix-js/commit/c15f7be9d4a7817e3f36befa0925b112c1c35536))

  - `getFormsForRange` and the forms reads decide a chain's orientation from
    its stretches along the reference path that have length; a zero-length
    point, such as the far end of a departure whose fragment lies outside the
    read, has no say unless the chain has nothing else
  - A walk that runs against the reference and leaves it for a departure
    rejoining far ahead now covers the stretch it walks, where it came back
    with nothing covered
  - Where a contig both jumps over the window and walks it elsewhere, the
    window reads as that contig's second visit and has no call, where it read
    as a deletion of the whole window

## [13.4.0](https://github.com/GMOD/gfa-tabix-js/compare/v13.3.0...v13.4.0) (2026-12-10)

### Bug Fixes

- A change a join apart from a common one at its place is that change ([928a5ed](https://github.com/GMOD/gfa-tabix-js/commit/928a5ed56b0312fb3e877f88ef75f2ce22ad9121))

  - Two marks are at one place where each covers half of the other, or where
    they overlap and their starts and their ends each lie under `joinBp`
    apart. Departures nearer than `joinBp` join into one change, so a change's
    ends are known only to that much
  - So an insertion with a small one a few bases on, joined into one change, is
    the common insertion at that place, and its haplotype is in that state
    rather than `~`
  - Marks are shared, placed, folded and checked by `formContradictions` by
    this one rule
- A small change across a window edge, read whole, keeps the call ([3347874](https://github.com/GMOD/gfa-tabix-js/commit/33478742f4e5ef8e57be9905ea7ef077992ecc5d))

  - A change running past a window's edge made the reference under it no call
    for its haplotype, however small, so a haplotype whose change at a site
    was common could be left out of the forms as not aligned
  - Now only a change with a side at the floor, which what the haplotype does
    past the edge can undo, or one whose walks are read less than `joinBp`
    past its far end, where more may join it, leaves its reference uncalled
  - Any other change past the edge is known whole and counts as any change
    inside the window, so a site that sums its changes sums it too, and the
    forms agree with those of a window that holds it
  - `formContradictions` holds forms to the same rule

### Features

- Rare states that agree closely stand together instead of `~` ([2cbff7b](https://github.com/GMOD/gfa-tabix-js/commit/2cbff7b5740d6e4cb67ac2492223353575749417))

  - A state is a haplotype's change at a site, keyed by its kind and its size
    to two figures. A haplotype is now `~` at a site only where its change
    agrees with no state the site keeps, and fewer than `minCarriers` of the
    haplotypes left `~` there agree closely with any one rarer state that one
    of them carries. Before, the carriers of one change whose sizes rounded to
    two keys, each under `minCarriers`, were all `~`
  - Two changes agree closely where they differ by under a tenth of the larger,
    or under the last figure a state key gives their size: `agrees` without its
    floor term
  - Where several rarer states could stand, the one the most haplotypes agree
    with stands first, then the one with the most of its own carriers among
    them, then the one whose size is nearest the median of theirs
  - A haplotype of a form under `minCarriers` joins a form that states a rarer
    state only where it agrees with that state closely
  - A haplotype whose state stands among the rarer is no longer in
    `rareCarriers`
  - `formContradictions` reports `unstood` where `minCarriers` or more of the
    haplotypes a site states as `~` agree closely with one rarer state, and
    `loose` where a member agrees with a rarer state that stands, but not
    closely

### Other Changes

- TypeScript moves to the 7.1 release candidate, 7.1.1-rc, exempt from the release-age quarantine with its native binaries, whose name pattern cannot pin a version ([1c5e1c5](https://github.com/GMOD/gfa-tabix-js/commit/1c5e1c51c2752805875e1dce8b30d5e0871712ad))
- Before a version bump, scripts/claims-gate.sh packs the package and runs gfa-to-tabix's claims gate on ada with the tarball in place of the published one, on the plugin's and panbandage's routes and on jb2hubs main's page, and a red gate stops the release ([72f6202](https://github.com/GMOD/gfa-tabix-js/commit/72f6202ffbefb2c2d34c2eae78e172070e90b87c))

## [13.3.0](https://github.com/GMOD/gfa-tabix-js/compare/v13.2.4...v13.3.0) (2026-12-07)

### Features

- GetWholeFormsForRange reads each change touching a range whole ([3957e36](https://github.com/GMOD/gfa-tabix-js/commit/3957e36004f28a6b20feefbe2f9833f24c84d842))

  - `getWholeFormsForRange(refName, start, end, opts)` widens the read past an
    edge a haplotype's change crosses, to the change's far end and 1 kb more,
    until no change crosses either edge. It returns the window read as `start`
    and `end`, to pass `structuralForms` as its `window`, with `haplotypes`
  - `maxBp`, 300 kb by default (`WHOLE_FORMS_BP`), caps the window. Past it, or
    past a budget, the read is the range alone and `whole` is false
  - `exclude` names samples whose changes widen nothing, as `structuralForms`
    takes it
  - `crossedSpan(haplotypes, window)` is one widening step on departures already
    read
  - A `structuralForms` result's `pastEdge` lists the unplaced haplotypes with a
    change touching the window that runs past one of its edges

## [13.2.4](https://github.com/GMOD/gfa-tabix-js/compare/v13.2.3...v13.2.4) (2026-12-07)

### Bug Fixes

- A haplotype's hollow total names no stretch it is summed over ([5785170](https://github.com/GMOD/gfa-tabix-js/commit/5785170024be1d2d2cf5a56b1ef5016363715e1f))

  - `hollowTotalText(bp, status, medium)` reads `106 kb not read yet`,
    `106 kb not read, to make room for the others`, `106 kb not read: too
    large to read here`, `106 kb not read: its sequence could not be read`,
    and `106 kb not read` for print. Each said `across the region`, but the bp
    is a haplotype's hollow bp over the whole read, the region with its
    context, so the total could pass what lies in the region. At
    chrY:11,572,837-11,592,837 on the HPRC GRCh38 file it said `1.1 Mb not
    read yet across the region` for HG03225#1, where the region read with no
    context holds 1.0 Mb; at chr15:21,474,653-21,574,653 it said 75 bp for
    HG00099#2 against 69 bp
  - Dropping the phrase makes the sentence true with no new count. Clipping
    the bp to the region would need each stretch's bp split at the region's
    edges
  - No status, option or signature changes
- A read over unabridgedNodeLimit only by its hollow walks' placeholders reads them in full where they fit ([18ab468](https://github.com/GMOD/gfa-tabix-js/commit/18ab468e83581a4def077a5bbdf02c061e41344c))

  - Before a read chooses, it counts what the read with no walk in full keeps,
    and where that count was over `unabridgedNodeLimit` it read none in full
    and called every hollow walk `'tooLarge'`. That count held the
    placeholders of the hollow walks, which reading those walks in full
    replaces, so a read that fit with walks in full could be refused them. At
    MHC class II, chr6:32,510,000-32,600,000 with eight haplotypes on the HPRC
    GRCh38 file, the count was 71,494 against 37,233 for the read in full, and
    under a limit between them every walk was called too large
  - The count now leaves out the placeholders of hollow walks, so it holds only
    what every read keeps whichever walks it reads in full. Only where that is
    over the limit does a read skip its tries and call its hollow walks
    `'tooLarge'`, which is then true of every walk. Elsewhere the read tries
    walks in full as under any other limit, and a walk is `'tooLarge'` only by
    the other rules of 13.2.2
  - A test reads sortsfirst.R over 0-100, which keeps 6 nodes and placeholders
    with no walk in full and 5 with both walks in full, under a limit of 5: both
    walks are read in full. Before the fix both were `'tooLarge'`
  - No status, option or signature changes

## [13.2.3](https://github.com/GMOD/gfa-tabix-js/compare/v13.2.2...v13.2.3) (2026-12-07)

### Bug Fixes

- A departure running past a window edge states no change, and its haplotype has no call under it ([fb40185](https://github.com/GMOD/gfa-tabix-js/commit/fb401859b2e1c0485535a6bc36ff73dc9933aa8d))

  - structuralForms named any piece touching the window by its two sides, so a
    departure that leaves R before the window and rejoins after it with none of
    the haplotype's own bp was a deletion, though what the haplotype runs past
    the edge, unread, can undo it. On the HPRC GRCh38 file the 29 kb AMY1A
    window, chr1:103,645,519-103,674,554, called 195 of 276 haplotypes a
    94.2 kb deletion; the raw vg-deconstruct VCF has 52 of them about 94 kb
    shorter, and 132 at GRCh38's length or longer, their AMY1 copies walked
    again at 103,732,624, past the window's end
  - A joined piece running past either window edge now makes no mark, and the
    R under it is no call for that haplotype: a site there states `.` for it,
    and a haplotype whose walks in the window lie wholly under such a piece is
    unplaced. At AMY1A the 195 are unplaced and the 80 haplotypes placed are
    all GRCh38's structure; the 150 kb window, which holds both ends, still
    calls exactly the VCF's 52 deletions
  - formContradictions states the same rule: such a piece is no change of the
    member's, and the R under it no call

## [13.2.2](https://github.com/GMOD/gfa-tabix-js/compare/v13.2.1...v13.2.2) (2026-12-06)

### Bug Fixes

- A hollow walk is `'tooLarge'` only where the read knows it ([6088499](https://github.com/GMOD/gfa-tabix-js/commit/608849944fde49682b8049465bd5401129b302e7))

  - A hollow walk is one a read returns with its length alone. Its `status`
    was `'tooLarge'` wherever an estimate had it not fit, and under
    `nodeLimit` or `unabridgedNodeLimit` that estimate gives every walk of a
    read the same nodes for each step. A walk whose steps revisit nodes, or
    share them with walks already read, was called `'tooLarge'` with advice to
    zoom in, and naming it read it in full where it was. At KIV-2 on the HPRC
    GRCh38 file with eight haplotypes and `unabridgedNodeLimit: 20000`,
    `"none"` called HG00133#1 and HG00128#1 too large, and a list or `only`
    naming either read it
  - `'tooLarge'` now needs a refusal or a count of the read itself. A try, one
    attempt of a read that reads fewer walks in full after it proves too
    large, took the walk with no other in full and was over a limit; or the
    walk's stated steps or bytes are over what the budgets allow a walk read
    alone; or a try that read it beside the walks the read took counted more
    nodes than the read by enough that the walk alone is over the node limit;
    or a try kept more steps of it than `stepBudget`; or the read with no walk
    in full is already over `unabridgedNodeLimit`; or it was asked for and
    stayed hollow with no other walk in full
  - Every other hollow walk is `'loadable'`, or `'crowded'` where the read
    took another walk in full, and has no `advice`. The estimate only chooses
    between those two. Under `"none"` a read takes no try, so a walk that is
    in fact too large for a node limit is `'loadable'` there, and a load of it
    comes back `'tooLarge'` with its advice. An app can offer the load and say
    why it missed, where a walk wrongly called too large had no load to try
  - Under `"auto"` a walk that a try read alone over the limit is `'tooLarge'`
    as it is where it is named. A walk the tries of the read did not single
    out is `'crowded'` beside the walks read in full, where it was
    `'tooLarge'`
  - A walk that a try read in full and the read then left hollow beside a
    named walk, such as one a load pushed out, is `'crowded'`. It was
    `'loadable'` where the estimate had it fit beside the named walk alone
  - The `advice` of a walk known to be over a node limit counts the nodes the
    walk is known to keep alone, so it never says the region already fits
  - `hollowDetailsBodyText('loadable')` reads `Only the length of this stretch
    has been read so far.` It said `to keep the region quick to open`, which
    is not why a walk is hollow under `"none"` or `only`. The `'crowded'`
    sentence ends `Read alone, this haplotype may fit here.`, where it said
    `would likely fit`
  - No status, option or signature changes

### Tests

- Test_data/build.sh names gfa-to-tabix 5.3.0 for the lengths fixture, the first release to write #length lines; 5.3.0 rebuilds it byte for byte ([bd30384](https://github.com/GMOD/gfa-tabix-js/commit/bd303847f30961869cb5e0bc5674010f24c4ad04))

## [13.2.1](https://github.com/GMOD/gfa-tabix-js/compare/v13.2.0...v13.2.1) (2026-12-06)

### Bug Fixes

- `walksUrl` reads through a plain `RemoteFile` again ([8002140](https://github.com/GMOD/gfa-tabix-js/commit/8002140095c0b588e6170662eb6e50c254ceb261))

  - 13.2.0 opened a `walksUrl` file through `RemoteFileWithRangeCache`. Measured
    in Node and in a browser app, that saved one or two requests on a cold cut
    and no time, and kept a second copy of the bytes fetched, so `walksUrl`
    goes back to generic-filehandle2's `RemoteFile`
  - `@gmod/range-cache-filehandle` is no longer a dependency. A host that wants
    it, as JBrowse does through `openLocation`, passes it as `walksFilehandle`
  - A network failure still reads `Network error fetching <url>` with
    generic-filehandle2 2.7.1 or later

### Documentation

- Name walksUrl and 'loadable' as code in the 13.1.0 and 13.2.0 notes ([9a34f5d](https://github.com/GMOD/gfa-tabix-js/commit/9a34f5dabab12f84997f307aa95154dd6ccf3c35))

## [13.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v13.1.0...v13.2.0) (2026-12-06)

### Features

- `walksUrl` reads through range-cache-filehandle ([8f9f2cb](https://github.com/GMOD/gfa-tabix-js/commit/8f9f2cb1b300f4a5255ead92e76cd6ddaee3ef21))

  - A `WalkFile` opened with `walksUrl` reads its data through
    `RemoteFileWithRangeCache` from `@gmod/range-cache-filehandle`, the
    handle JBrowse uses. It merges reads that lie within 64 KiB of each other
    into one request, across calls too, and says what to check when a request
    gets no response, such as CORS
  - At KIV-2 on the HPRC GRCh38 file, a cut makes 7 requests where it made 9
  - The handle keeps the byte ranges it fetched, up to 256 MiB per worker
    across every such handle, beside the `WalkFile`'s own `maxCacheBytes`. To
    keep one copy, pass a plain `RemoteFile` as `walksFilehandle`
  - `walksPath` and the directory still read through plain handles

## [13.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v13.0.0...v13.1.0) (2026-12-06)

### Bug Fixes

- `'loadable'` keeps to `unabridgedNodeLimit` ([b8cc9c9](https://github.com/GMOD/gfa-tabix-js/commit/b8cc9c9141687a0fd12afa746a7fb2f1dacfb4a4))

  - `'loadable'` estimates whether naming a haplotype in `unabridged` reads it
    in full. It counted `nodeLimit` and `unabridgedNodeLimit` only after a try
    of the read had gone over one, so a read that kept under the limit, or that
    read no walk in full, called walks loadable that naming then refused as
    `'tooLarge'`
  - The estimate now takes the share of the node limit each step used from the
    read itself. At KIV-2 on the HPRC GRCh38 file with
    `unabridgedNodeLimit: 15000`, the three haplotypes `"auto"` called loadable,
    each over the limit when named, are `'tooLarge'`
  - A walk's `advice`, and `'crowded'`, keep to the node limit the same way, so
    under a node limit `advice.fitsBp` can be narrower than before
  - The share is one for every walk of a read. A walk whose steps keep more
    nodes than the read's average can still be called `'loadable'`, and after a
    try with a denser walk, one whose steps keep fewer can be called
    `'tooLarge'`

## [13.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v12.3.0...v13.0.0) (2026-12-06)

### Features

- **BREAKING** A walk crowded out by the others is crowded, not too large ([0aafa86](https://github.com/GMOD/gfa-tabix-js/commit/0aafa861449de44f873ed57e950c8e44f33c631f))

  - A hollow walk is one a read returns with its length alone, its sequence
    not read. A read that proves too large tries again with fewer walks in
    full; each attempt is a try
  - A hollow walk's `status` can be `'crowded'`: the read left it hollow to
    make room for the walks it read in full, and read alone it likely fits the
    region. Under `unabridged: "all"`, or a list that names more than fit, such
    a walk was `'tooLarge'` and was worded as too large to read here.
    `'crowded'` is the same estimate as `'loadable'`, made with no other walk
    in full, so like `'loadable'` it can be wrong
  - A walk stays `'tooLarge'` where a try took it alone and found it too large,
    where the read took no walk in full, or where a try placed it in full and
    the advice from where that try kept its steps does not fit the region
  - A `'crowded'` walk has no `advice`, and `abridged.advice` counts only the
    `'tooLarge'` walks asked for. `hollowByHaplotype` gives a haplotype
    `'crowded'` where one of its walks is and none is `'tooLarge'`
  - Code that handles each `status` needs a case for `'crowded'`. The text
    functions that take a status (`hollowKeyText`, `hollowHoverText`,
    `hollowDetailsTitleText`, `askedForText`) already word it
  - `HOLLOW_DETAILS_BODY_TEXT` is removed. Use `hollowDetailsBodyText(status)`,
    whose `'loadable'` text is the old constant's: that text was true only of a
    walk left hollow to keep the region quick
  - `hollowTotalText(bp, status, medium)` words a haplotype's hollow bp summed
    over its stretches in the region, such as `106 kb not read yet across the
    region`, where a stretch's hover and title give that stretch's bp
  - `crowdedHereText(label)` and `CROWDED_ADVICE_TEXT` are the crowded
    counterparts of `tooLargeHereText` and `tooLargeAdviceText`
  - `missedText` and `missedErrorText` name the walks of a list missed for
    their size and those missed for room in sentences of their own, each with
    its own advice, and `missedAdviceText` adds the advice for the crowded ones
  - `unmatchedText` takes its example names from the first walk by name, so
    every read of a view gives the same example

## [12.3.0](https://github.com/GMOD/gfa-tabix-js/compare/v12.2.0...v12.3.0) (2026-12-06)

### Features

- `getSequenceLengths` lists every length in few requests ([a1b6f8f](https://github.com/GMOD/gfa-tabix-js/commit/a1b6f8fa5965a7cf031d6ae1d3dede9540f7b279))

  - A walk file's directory, the `.idx` beside it, lists where each reference
    sequence's unit table lies: the part of the file that lists that
    sequence's units. A sequence's length is stated at the head of its table
  - `getSequenceLengths()` returns each reference sequence's length, by the
    file's name for it, in the directory's order. It reads the tables
    together, and tables within 64 KiB of each other come in one range
    request of at most 4 MiB: on the HPRC GRCh38 file, 25 requests where
    calling `getSequenceLength` for each sequence made 196
  - gfa-to-tabix now writes a `#length <sequence> <bp>` line in the directory
    for each sequence. Where a file has them, the reader takes lengths from
    there with no table read. Readers before this one skip the line
  - The reader refuses a `#length` line that is not a sequence and a decimal
    length as soon as it reads the directory. Once it reads a table, it
    refuses a file whose `#length` line and table state different lengths
  - `getSequenceLength` gives the length the sequence's table states, where it
    gave the end of the last tile. The two agree on every file gfa-to-tabix
    writes

## [12.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v12.1.0...v12.2.0) (2026-12-06)

### Bug Fixes

- A cut surely over unabridgedNodeLimit reads none in full at once ([3109cb3](https://github.com/GMOD/gfa-tabix-js/commit/3109cb357086917bbd6ba826905fbf6d209b48fc))

  - Before a cut chooses its walks to read in full, it counts the nodes and
    placeholders a cut with no walk in full surely keeps. Where that count is
    over `unabridgedNodeLimit`, it reads none in full on its first try. It
    made up to 12 tries before, each reading fewer walks in full and refused
  - At KIV-2 (chr6:160,614,798-160,647,758, every HPRC haplotype) with
    `unabridgedNodeLimit` 20,000, the cut takes one try and about 1 s, where
    it took 11 tries and about 13 s, and returns the same cut
  - Where the count is under the limit, the cut chooses as before

### Documentation

- Why one fill budget does not suit every region ([6f260c9](https://github.com/GMOD/gfa-tabix-js/commit/6f260c928ab8872d767e669ccb9c174d8cdb3a10))

  - A stated step has no fixed relation to a kept step: on the HPRC GRCh38
    file it became 2.7 to 2.9 kept steps at KIV-2 and about 0.01 at HLA class
    II, so one `unabridgedStepBudget` can leave a region hollow that would read
    whole
  - Under `unabridgedNodeLimit`, reading fewer walks in full can keep more
    nodes and placeholders, where a walk's placeholders outnumber the nodes
    its steps add

### Features

- Each abridged walk says how much of its hollow bp lies on fragments ([30de119](https://github.com/GMOD/gfa-tabix-js/commit/30de11939abb016dba3195ddb3b32563486a1b46))

  - Each entry of `abridged.walks`, and each stretch `abridgedWalks(tables)`
    returns, has `fragmentBp`: the hollow bp that lie on the walk's fragments.
    A walk's fragments are its runs along the reference; the rest of its hollow
    bp lie only on its departures, the stretches where it leaves the reference
    and rejoins it
  - A drawing of the fragments alone, such as a tube map, cannot place a walk
    hollow only on a departure; it counts the walks with `fragmentBp` above 0
  - A runs read has every hollow bp on its runs, so `fragmentBp` is `bp`
  - An `AbridgedWalk` or `HollowStretch` built by hand, as in a test, needs
    `fragmentBp`

## [12.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v12.0.1...v12.1.0) (2026-12-06)

### Features

- A node limit that lowers only the walks read in full ([50cf630](https://github.com/GMOD/gfa-tabix-js/commit/50cf630881b0a0be40f66c8be018ecc09c337a11))

  - `unabridgedNodeLimit` is the most nodes and placeholders a cut that reads
    walks in full may keep. The cut reads fewer walks in full to keep to it,
    down to none
  - A cut that reads no walk in full is never refused for it, so a host that
    draws a cut too large to show in full folded still gets the cut. Pass it in
    place of `tableNodeLimit`, which refuses that cut with a
    `RegionTooLargeError`
- A sentence for the names unabridged matched to no walk ([5126aa2](https://github.com/GMOD/gfa-tabix-js/commit/5126aa2f76fa2c992c910ddc381b2e1bae4d3ff9))

  - `unmatchedText(abridged, medium, region)` in `@gmod/gfa-tabix/text` says
    which names in `abridged.unmatched` match no haplotype of the read, such as
    a misspelt sample, and how to name one by sample, haplotype or sequence.
    `abridged.unmatched` lists the names `unabridged` asked for that match no
    walk of the read
  - The app form reads `No haplotype here matches Nope. Name a sample, such
    as …`, and the print form `No haplotype over c:1-30 matches "Nope" in
    unabridged: name each by …`. Its examples come from a walk of the read
  - It is undefined where every name matched

## [12.0.1](https://github.com/GMOD/gfa-tabix-js/compare/v12.0.0...v12.0.1) (2026-12-06)

### Bug Fixes

- Advice for a walk too large names a window that reads it ([b61495f](https://github.com/GMOD/gfa-tabix-js/commit/b61495f5a948110ca918e1cb19721333aaf2f65a))

  - `advice.fitsBp` is now measured about the middle of the window, as a
    viewer zooms, where it shrank the window from its start
  - Where a try of the read built its cut with the walk in full and was
    refused, the advice counts where on the reference that cut kept its steps.
    On the HPRC KIV-2 window, zooming to the advised width now reads the walk,
    where the advice said 65 kb and the walk was still too large at 58.7 kb
  - `advice.zoomHelps` is no longer false for a window the read just found too
    large, where zooming in reads the walk
  - Under `"all"` a walk that fits the window alone but stays hollow for the
    room the other walks took still has the advice to show fewer haplotypes, so
    a list and `"all"` can now advise differently for the same walk

## [12.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v11.0.0...v12.0.0) (2026-12-06)

### Documentation

- Plainer abridged-walk docs and release notes ([d4c80a3](https://github.com/GMOD/gfa-tabix-js/commit/d4c80a379f00a437c669bacceab2869cc717682c))

  - reads.md defines abridged, hollow, placeholder and missed before it uses
    them, and separates the values of `unabridged` from the rules a cut
    chooses by
  - The README has a Large regions section with an `unabridged` example
  - The 11.0.0 and 10.3.0 sections of CHANGELOG.md are rewritten as short
    bullets under Breaking changes, Added and Changed
  - git-cliff writes a commit's body under its subject, and CLAUDE.md asks
    for a short subject with the details as body bullets
- Link the changelog to docs by URL, for the GitHub release page ([a3b9b1a](https://github.com/GMOD/gfa-tabix-js/commit/a3b9b1a60479d62a7c2da6d85cee767ecee8aecb))
- Changelog entries of 10.2.0 to 6.0.0 as a lead line and sub-bullets ([5808062](https://github.com/GMOD/gfa-tabix-js/commit/58080623623bc6eb1dc5775cf10875dd9e483ace))

  - 56 entries that ran several sentences on one line are now a short lead
    sentence with its facts as sub-bullets
  - The entries that only named a version are removed

### Features

- **BREAKING** Unabridged values, one status per abridged walk, no missed errors ([3b5a0cf](https://github.com/GMOD/gfa-tabix-js/commit/3b5a0cf247495ffe5500ed427739dc069a737228))

  The option `unabridged`:

  - `true` is now `'all'` and `false` is `'none'`. `null` is out of the type;
    leaving the option out and an empty list still mean `'auto'`
  - `{ only: names }` is new: it reads the named walks and no others. A list
    still reads its names first and then as many others as fit
  - Counts and runs take `{ sameAs: cut.abridged }` in place of the `inFull`
    option, to read the walks that cut read. It throws a `TypeError` where the
    sequence, region, `context`, `contained` or `attachBp` is not the cut's
  - `readUnabridged` returns `'all'` for `true` and `'none'` for `false`, and
    accepts `all` and `none`. The option itself reads a boolean or `null` the
    same way at run time, for a value passed from R or JSON, and throws a
    `TypeError` for any other value that is not in its type

  New options:

  - `unabridgedStepBudget` is the most steps the walks read in full may add,
    apart from `stepBudget`, for a host with a limit on what it draws
  - `tableNodeLimit` is the most nodes and placeholders a cut keeps together.
    `nodeLimit` and `placeholderLimit` still count each alone
  - `getCutForRange` takes `haplotypes` as the other reads do. `keep` still
    works, and wins where both are given

  The result `abridged`:

  - `walks` has one entry for each abridged walk, with a `status`: `'full'`,
    `'loadable'`, `'tooLarge'` or `'failed'`. It replaces `loadable` and
    `reason`, and the lists `hollow`, `inFull`, `unread` and `missed.names`
  - `hollowWalks(abridged)` gives the walks left hollow, and
    `missedWalks(abridged)` those of them that `unabridged` asked for. A walk
    asked for has `requestedAs`
  - `missed.fitsBp` and `missed.zoomHelps` are now `advice.fitsBp` and
    `advice.zoomHelps`, set where a walk asked for is too large. Each
    `'tooLarge'` walk also has `advice` of its own, asked for or not, and the
    advice keeps to a node limit that a try of the read was over
  - `requested` is what `unabridged` asked for, `'all'` or the names, in place
    of `missed.all`. `unmatched` lists the names that match no walk of the
    read, such as a misspelt sample
  - The count `hollowHaplotypes` is removed; use
    `hollowByHaplotype(abridged).length`. The function of that name was
    `hollowHaplotypes`, and its rows now have `status` and `walks`
  - `region` has the sequence, range and options of the read, and `replay` the
    walks it read, which `sameAs` takes
  - `abridgedWalks(tables)` returns `HollowStretch[]`; `AbridgedWalk` is now an
    entry of `abridged.walks`

  Errors and text:

  - `onMissed` and `UnabridgedMissedError` are removed. A read returns whether
    or not the walks asked for were read in full; check
    `missedWalks(abridged)`, and `missedErrorText(abridged)` gives the sentence
    the error had. `CUT_PRESETS` no longer set `onMissed`
  - The text functions, `bpReadout` and `WalkApp` move to
    `@gmod/gfa-tabix/text`. `hollowKeyText`, `hollowHoverText` and
    `hollowDetailsTitleText` take a status, and `askedForText` takes
    `'tooLarge'` or `'failed'`
  - New text: `tooLargeAdviceText` for one walk's advice, `regionTooLargeText`
    for a `RegionTooLargeError` worded by app, `ALL_ASKED_TEXT` and
    `REMOVE_ALL_ASKED_TEXT` for the entry of `'all'` in a list of walks asked
    for, and a `'print'` form of `hollowHoverText`

  Speed and docs:

  - A cut that reads walks in full places their nodes about a tenth faster
  - Each page of `docs/` opens with what it covers, defines its terms in a
    table, and has one fact to a bullet

## [11.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v10.3.0...v11.0.0) (2026-12-05)

A walk file stores the longest stretches of some haplotypes apart from the rest,
as abridged walks. This release changes how a read chooses which abridged walks
to read in full. A walk it does not read in full is hollow: the result has its
length and none of its nodes, and a viewer draws it as length only.
[Abridged walks](https://github.com/GMOD/gfa-tabix-js/blob/main/docs/reads.md#abridged-walks) has the details.

### Breaking changes

- `unabridged` defaults to `"auto"`. It was `false`, which reads no abridged
  walk in full
- `"auto"` chooses walk by walk and reads as many as fit the budgets, smallest
  first. In 10.3.0 it read either every abridged walk or none
- A list of names, such as `unabridged: ['HG002']`, reads those walks first and
  then as many others as fit. In 10.3.0 a list read those walks alone
- The `expand` option is removed. Pass the names to `unabridged`
- The result's `unabridged` boolean is removed. `abridged.hollow` lists the
  hollow walks, and is empty where every walk was read in full
- `abridgedText` is removed. `hollowHoverText` and the other functions under
  [Words for hollow walks](https://github.com/GMOD/gfa-tabix-js/blob/main/docs/reads.md#words-for-hollow-walks) replace it

### The values of `unabridged`

| Value                  | Reads in full                                     |
| ---------------------- | ------------------------------------------------- |
| `"auto"` (the default) | As many abridged walks as fit, smallest first     |
| `['HG002', 'HG003#1']` | The named walks first, then as many others as fit |
| `true`                 | Every abridged walk                               |
| `false`                | None                                              |

- `undefined`, `null` and an empty list mean `"auto"`
- `getCountsForRange` and `getRunsForRange` take `unabridged` too

### Added

- **`abridged` in the result.** It lists the hollow walks (`hollow`), the
  walks read in full (`inFull`), the walks whose stored detail
  could not be read (`unread`), and the walks asked for by name or by `true`
  that did not fit (`missed`)
- **`onMissed`.** With `'report'`, the default, a walk that was asked for and
  did not fit stays hollow and is listed in `abridged.missed`. With
  `'throw'`, which `CUT_PRESETS.figure` uses, the read throws an
  `UnabridgedMissedError`
- **A reason on each hollow walk.** `reason` is `'size'` for a walk that did not
  fit and `'unread'` for a walk whose detail could not be read. `loadable` says
  whether asking for the walk by name would read it in full in this region
- **Advice for a missed walk.** `missed.fitsBp` is about how wide a region would
  read the walk in full, and `missed.zoomHelps` is false where that region is narrower
  than `MIN_REGION_BP`, 1 kb. There the advice is to show fewer haplotypes
- **`inFull` for counts and runs.** Passing a cut's `abridged.inFull` to
  `getCountsForRange` or `getRunsForRange` reads in full exactly the walks that cut
  did, so the three results agree. `getRunsForRange` also returns `abridged`
- **`displacedSince(previous, next)`** returns the haplotypes an earlier cut
  read in full that a later cut left hollow
- **`readUnabridged(value)`** turns a command-line flag, URL parameter or config
  value into a value of `unabridged`
- **Text functions.** Every string a viewer shows for a hollow walk comes from
  an exported function, so each app words it the same way

### Changed

- A named walk that does not fit no longer changes which other walks are read in full.
  The walks that were not named are left hollow first, then the named walks after
  the first
- A walk whose detail cannot be read stays hollow. Under `"auto"` this
  never fails the read

Commits: [b11b0aa](https://github.com/GMOD/gfa-tabix-js/commit/b11b0aa01d965843dd447ab29f86e4ef183a1b32),
[8f0f287](https://github.com/GMOD/gfa-tabix-js/commit/8f0f2879750d1a74fee00f9ced196e62969507df)

## [10.3.0](https://github.com/GMOD/gfa-tabix-js/compare/v10.2.0...v10.3.0) (2026-12-05)

### Added

- **A read cache.** A `WalkFile` keeps the compressed bytes of each unit it
  reads, so a second read of a region, or a read of the region beside it,
  fetches the units it lacks.
  ([5d28201](https://github.com/GMOD/gfa-tabix-js/commit/5d28201722ab12f525848c693dd45811455c6183))
  - `maxCacheBytes` (64 MiB), `cacheIdleTimeoutMs` (3 minutes) and
    `cacheBudget` bound the cache, and `clearCache()` empties it
  - Reads running at once share a unit's request, and the request stops once
    every read waiting on it has aborted
  - [docs/caching.md](https://github.com/GMOD/gfa-tabix-js/blob/main/docs/caching.md) has the measurements behind the defaults
- **The `unabridged` option,** which chooses the abridged walks to read in full: `true`, `false`, a list of PanSN prefixes, or `"auto"`.
  ([3ab9f3e](https://github.com/GMOD/gfa-tabix-js/commit/3ab9f3e87269ae7d931d82c09e9e423d74e5f5e2),
  [68b4130](https://github.com/GMOD/gfa-tabix-js/commit/68b4130d7cc9e4caf2cb11039ecec38154c19b23))
  - `"auto"` reads every abridged walk where the read stays within its budgets,
    and none where it does not
  - The result's `unabridged` says whether every abridged walk was read in full
  - The `Unabridged` type is exported
- `abridgedText` and `loadInFullText` word a walk that is not read in full and
  the action that reads it

### Changed

- `"auto"` skips the detail read where the file's stated step counts already
  show the region is over budget.
  ([3626ea5](https://github.com/GMOD/gfa-tabix-js/commit/3626ea5c352dce668bebc8c0159ed8f79ead28f7))
- `"auto"` counts a tile the read draws part of by the share drawn, so it reads in full
  regions it used to leave abridged, such as chr6:32,630,000-32,640,000 of the HPRC
  v2.1 MC graph.
  ([28c5659](https://github.com/GMOD/gfa-tabix-js/commit/28c565930fcb7f30b2cf5232d698dca0a8bbaac5))
- `"auto"` reads at most its byte budget of detail units, and a detail unit
  that cannot be read leaves every walk abridged
- `unabridged` and `expand` take a readonly list

### Chores

- The code is formatted with the oxfmt config the GMOD graph repos share.
  ([ef3900b](https://github.com/GMOD/gfa-tabix-js/commit/ef3900b0277d13fd4c74fc9edd365af10bb76dab))
- git-cliff writes the release notes into CHANGELOG.md during `pnpm version`.
  ([735afd0](https://github.com/GMOD/gfa-tabix-js/commit/735afd00d57a8fac86b55388379076e7d9cd1d19),
  [4edd977](https://github.com/GMOD/gfa-tabix-js/commit/4edd9774de1d2fdc3f63eb2c5345248205e92b80))

## [10.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v10.1.0...v10.2.0) (2026-11-30)

### Documentation

- Drop the migration docs, move the ADRs to agent-docs/adr, and leave both out of the README ([79af62f](https://github.com/GMOD/gfa-tabix-js/commit/79af62fb78cce03f348eb62a8a15d9e15f244eee))
- Cutting.md becomes api.md, a short API reference of methods, options, returned fields and errors, and the README points at one method table ([8f4621a](https://github.com/GMOD/gfa-tabix-js/commit/8f4621a9cb681a90ad633aa68b9550ef5612675d))
- Reads, counts, runs and structural forms are cut to what a caller looks up, and the forms design notes move to agent-docs ([12f8d41](https://github.com/GMOD/gfa-tabix-js/commit/12f8d4147855d43ea0c0b65b788e27ac39ca0899))
- Section headings name their contents, and the walkBlocks 6.2 test log is removed ([e554029](https://github.com/GMOD/gfa-tabix-js/commit/e554029e7ba3e69e205babecacc774ea0b861b86))
- The README lists the docs as links above the license, in place of the method table ([f623905](https://github.com/GMOD/gfa-tabix-js/commit/f623905befc4e611d6f7cab1bc86cd0db5bf245a))
- The README links to the API reference alone ([247ae62](https://github.com/GMOD/gfa-tabix-js/commit/247ae62b3f87a84ce236453327e85eca5ecc24e0))
  - The API reference covers `getGraphForRange` and lists the other methods'
    pages under Going further
  - Fragments, departures and gaps move to `cut.md`
- Api.md follows getGraphForRange from the call to its options and tables, with each table column described and an example that walks the steps ([29b04da](https://github.com/GMOD/gfa-tabix-js/commit/29b04da56bda50d798ec5ab15783cc5c60a621e0))
- The README links to the API reference alone and has a See also link to gfa-to-tabix ([e8ba66d](https://github.com/GMOD/gfa-tabix-js/commit/e8ba66d47bbe4c7bbaf9edace4274ffd2a03e3bf))
- The README's quick start says it reads the walk file ([7a09f2c](https://github.com/GMOD/gfa-tabix-js/commit/7a09f2c647ad03d8ffc5a9f5ef346e6f2aa41230))
  - The GFA tabix file section says what that file holds
  - The GFA tabix file section links to its code sample in place of repeating
    it

### Features

- `departureBases` reads a departure's own bases off a cut's tables ([9b4ce87](https://github.com/GMOD/gfa-tabix-js/commit/9b4ce874bcd1554affa9f9b035ae77ce8ee5d29b))
  - It reads them in walk order, with reversed steps reverse-complemented
  - It returns `undefined` where the cut cannot state them all
  - `sameBases` holds them to a contig's
  - `scripts/departure-bases.ts` runs that rule and its planted shifts over a
    walk file's region
- `ownRuns` states a window's runs as rows of the cut's departure table ([564a4fa](https://github.com/GMOD/gfa-tabix-js/commit/564a4fa958cf28476a1623bf5ed48f531543737b))
  - There is one row per run of own sequence between two stretches of a
    fragment, and one per fragment end that rejoins the reference
  - Each row has where the own sequence starts on the contig
  - Every row over the drawn stretch is a cut row, and every cut row with own
    bp, none missing and both breakpoints inside it is a row
  - This holds over every fixture window and in `scripts/runs-equality.ts`

### Other Changes

- The build moves to TypeScript 7.0.2 ([84b3c8d](https://github.com/GMOD/gfa-tabix-js/commit/84b3c8dd4cd999bc83dd7e8092e9dc7906c02e47))
  - `@gmod/bgzf-filehandle` is at 6.8.5
  - Dev dependencies are at their latest releases past the one-day quarantine
  - These are `oxlint` 1.95.0, `oxfmt` 0.80.0, `tsrs` 7.1.0-beta.tsrs5,
    `vitest` 5.1.2 and `@types/node` 26.6.11

## [10.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v10.0.0...v10.1.0) (2026-11-26)

### Documentation

- Runs.md names getRunsForRange alone, leaving fragmentRuns and runDepartures undocumented until the review of the runs API decides what stays public ([cac2292](https://github.com/GMOD/gfa-tabix-js/commit/cac229273c5a4c6079f0769286916bebc26c64ff))
- `runs.md` says `trimmedBefore` and `trimmedAfter` count the walk row's bp past the fragment ([0ef8d99](https://github.com/GMOD/gfa-tabix-js/commit/0ef8d9928ceb2d4cb4256b0351690d10a6b4d194))
  - The count includes reference steps
  - The count is not the haplotype's own sequence off the reference

### Features

- WalkFile.getRunsForRange, a range's walks as runs of reference stretches and the bp between them ([a20ae74](https://github.com/GMOD/gfa-tabix-js/commit/a20ae7438c5b315451b8632fa822e0db8aac3b47))
- GetRunsForRange takes haplotypes and attachBp, the end kind ends becomes nowhere, and runs.md states the runs contract ([2fbedcb](https://github.com/GMOD/gfa-tabix-js/commit/2fbedcb8ac23ffc865622315d9f7258b54d4bb00))

## [10.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v9.2.0...v10.0.0) (2026-11-26)

### Documentation

- A brief README, with cutting, reads, counts and migration moved into docs/ ([86b6df7](https://github.com/GMOD/gfa-tabix-js/commit/86b6df72d0cb9ac45b48f6ea3477dc35a2867046))
- The README opens with graph-walks as the reader for gfa-to-tabix's files, as @gmod/bam is for BAM ([412c680](https://github.com/GMOD/gfa-tabix-js/commit/412c68010c21ecac45bfd3ef6eac529cd8afb65e))
- One sentence opens the README: graph-walks reads gfa-to-tabix's files as @gmod/bam reads BAM ([1240915](https://github.com/GMOD/gfa-tabix-js/commit/124091551da0a5eb81fc8ea2cf18c6cb18fc54cd))
- A two-panel README hero, drawn by scripts/hero.py: pick a stretch, get each genome's route ([4aa66ca](https://github.com/GMOD/gfa-tabix-js/commit/4aa66ca3c2db560f6ba306987bb8b4d2fff8147b))
- Name the package @jbrowse/graph-walks in the README's opening and its hero ([563609d](https://github.com/GMOD/gfa-tabix-js/commit/563609d4b02cba55521e778ade72052d2ee7d3a3))
- The README hero drops its panel captions ([3ddfc5c](https://github.com/GMOD/gfa-tabix-js/commit/3ddfc5c3ac23e60ef47325e008f69d76a493fa7b))
- The README keeps a short In, Out and Usage; every reader method and cut option moves to docs/cutting.md ([da81504](https://github.com/GMOD/gfa-tabix-js/commit/da815046bcd23db04c642ae5cc54eab91795f9b6))
- A tighter README: shorter intro, no repeated links, plainer usage ([14f4baa](https://github.com/GMOD/gfa-tabix-js/commit/14f4baa2dc4ae4fcd4f0b22dc3e9a672ba3467ad))
- The README hero becomes one panel, chromosome 6 zooming straight into each genome's route ([f156fbe](https://github.com/GMOD/gfa-tabix-js/commit/f156fbea05f005a719d9b80e5d8ffe03966c7564))
- @gmod/gfa-tabix 10's README, a migration table from graph-walks, and 0-based examples ([5d3bcc9](https://github.com/GMOD/gfa-tabix-js/commit/5d3bcc9355fcaad97aa935e4e8de595864295d12))

### Features

- **BREAKING** @gmod/gfa-tabix 10.0.0, a WalkFile and a GfaTabixFile in the style of @gmod/bam ([a16e070](https://github.com/GMOD/gfa-tabix-js/commit/a16e070af9590c2d143827fd45b0b29691e68b15))

## [9.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v9.1.0...v9.2.0) (2026-11-25)

### Other Changes

- A walk is read back to front by where it enters and leaves the reference ([7592122](https://github.com/GMOD/gfa-tabix-js/commit/7592122aaee690abecd450ff18da23c8757ac084))
  - It is not read by how many bp it walks against the reference
  - A haplotype whose window lies mostly inside an inversion keeps its flanks
    forward
  - The haplotype's form reports the inversion
- The abridged-blocks test names the page in gfa-to-tabix that now holds its cases ([84c035c](https://github.com/GMOD/gfa-tabix-js/commit/84c035c8c34e8bdcd1e74e795bb1ba65f0bcc3d3))
- A cut takes a placeholderLimit, the most placeholders it keeps, and refuses a window over it as it builds the piece that takes it over ([17cc915](https://github.com/GMOD/gfa-tabix-js/commit/17cc9155c566cf99f73792a3bee0b64d1b260870))
- The early step refusal counts what a cut builds of its abridged pieces from their blocks rows ([dfa723a](https://github.com/GMOD/gfa-tabix-js/commit/dfa723ad63051e91939c82164977c586edfc70e3))
  - A window they take over the step budget is refused before it is decoded
- An expanding cut reads the detail units that touch in the file by one read, where it made a request for each ([6c6710d](https://github.com/GMOD/gfa-tabix-js/commit/6c6710d188c33a35e2aed61027be2c5ff1a94b6d))
- The placeholder and step budget sweeps cut every reference sequence of each fixture ([97dd589](https://github.com/GMOD/gfa-tabix-js/commit/97dd58918decb25a2312b0c376d26c4c867220aa))
  - They state how many cuts they make and how many hold what they test
  - A fixture they stop cutting fails
- A cut collects the placeholders it surely keeps only where a placeholderLimit is set, so one with no limit spends nothing on them ([f75442d](https://github.com/GMOD/gfa-tabix-js/commit/f75442d1f5c270846b69673d6543f127b9b56eda))

## [9.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v9.0.0...v9.1.0) (2026-11-21)

### Other Changes

- A cut over its step budget is refused right after its tiles are fetched, before any row is decoded ([5ed3315](https://github.com/GMOD/gfa-tabix-js/commit/5ed3315747741ad90d51f2749c82ca0b2e210b5c))
  - This applies when the steps it surely keeps of the tiles strictly inside
    the window and its context already pass the budget
  - It counts each ref and walk row of a kept walk at its `nsteps`, less a walk
    row's steps off the reference at its ends
  - Abridged rows and departures' own steps are not counted
  - `fitsBp` is worked out tile by tile from the window's start
- The README's early refusal paragraph is wrapped as oxfmt wraps it ([00b60d0](https://github.com/GMOD/gfa-tabix-js/commit/00b60d08705bcc512b5d6543e313df8805c304bf))
- A cut refused before decoding throws exactly the error its finished cut would, but for `fitsBp` ([9bba9cf](https://github.com/GMOD/gfa-tabix-js/commit/9bba9cfcf893e7a12023ec32dd74c7407b797b03))
  - The early count fires only where the window's tiles, records and unit table
    show that no earlier refusal can come
  - The earlier refusals are a malformed row its count reads, the node limit
    over the ids the tiles' ref rows and routes name with no detail record or
    attach fetch to bring more, the byte budget over the blocks units read and
    every tile its records could fetch to attach, and the read budget over the
    most its rows and pieces can hold
  - Its `fitsBp`, worked out from the start of the window's context, is
    narrower than the window refused
- `RefPath.reach` finds the occurrence a stretch reaches by binary search on the node's occurrences in R ([f758534](https://github.com/GMOD/gfa-tabix-js/commit/f758534fdd259b93a81b0df374f6e8b65e33b547))
  - The occurrences are in order
  - It scanned all of them for every choice of a walk row before
  - A row through a node R passes thousands of times costs a search, not a scan
  - On pggb chrY's 20,250,624 window, `reach`'s own time went from 1.0 s to
    0.06 s a cut
- An attach fetch finds the tiles a record's own steps lie in from a map of the sequence's tiles by start ([039126b](https://github.com/GMOD/gfa-tabix-js/commit/039126b2d217a7ebfaf92d2052375d353978efc7))
  - The map is made once a cut, where it filtered every unit of the sequence
    for each record
  - The tiles still come in file order
  - On pggb chrY's 20,250,624 window that filter took 0.3 s a cut
- A cut that fetches tiles for records' own steps finds those records with `unattachedRecords`, then cuts once ([8a6251b](https://github.com/GMOD/gfa-tabix-js/commit/8a6251b4ea0bf0fcf56e4712f6cde582346fd966))
  - `unattachedRecords` keys the leave and rejoin pieces of the runs it read
    and nothing more
  - Before, it ran the whole of `walkCut`, fragments, departures, links and
    sort, both before the fetch and after it, joining the read rows into runs
    both times
  - pggb chrY's 20,250,624 window went from 6.2 s to 4.1 s a cut under the
    profiler
- A cut sorts its departures by numbers held beside them ([a2512f3](https://github.com/GMOD/gfa-tabix-js/commit/a2512f31055edfe519d530efbd022f088a32fbb8))
  - The numbers are each name's rank among the names, the contig position and
    the leave position
  - Ties are kept in the order given
  - Its comparator compared the names as strings at every step before
  - On pggb chrY's 20,250,624 window, 524 k departures, the sort went from
    0.3 s to 0.06 s a cut
- A cut holds the links its steps walk in a set of number pairs by open addressing ([28b61f2](https://github.com/GMOD/gfa-tabix-js/commit/28b61f27c887107b191404b51ab5e1aae72b2a83))
  - It held a Set of targets for every source handle before
  - It asks a node's passes and whether it keeps a node through the
    direct-mapped memos its other step loops use
  - On the MHC's 200 kb window at chr6:32.5M, 16.1 M steps and 3.0 M
    departures, the cut went from 17 s to 10.5 s under the profiler
- The tables list each link once by a set of number pairs ([5175b91](https://github.com/GMOD/gfa-tabix-js/commit/5175b91d2b05e2439579c1a86930ef5c92b01fd2))
  - The tables sort the links by numbers that order each node id as its decimal
    string does
  - They built every link's L line as a string, keyed a Map on it and sorted
    the strings before
  - On the MHC's 200 kb window at chr6:32.5M, 4.1 M links among 2.1 M kept
    nodes, the tables went from 15 s to 12.5 s under the profiler
- A cut mints a placeholder's id from maps keyed by the walk's name, the run's start and its end ([84bd551](https://github.com/GMOD/gfa-tabix-js/commit/84bd55160ce78cdfe6970e7e815caa45a51fb307))
  - It built the run's name as a string for every placeholder step and keyed
    one Map on it before
  - On the MHC's 200 kb window at chr6:32.5M, 2.0 M placeholders, minting went
    from 0.8 s to 0.13 s a cut
- The README says a file malformed beyond what the early refusal rules out may be refused as too large ([0d30644](https://github.com/GMOD/gfa-tabix-js/commit/0d3064476ea8d724d27d383039028a35e8aa8062))
  - The refusal may come before its fault is found
  - A window narrow enough to cut then reports the fault
- Tests in the suite pin what the superlinear-cut commits kept the same ([09baeac](https://github.com/GMOD/gfa-tabix-js/commit/09baeac52292664736c84ce4906a55290755b0e7))
  - `RefPath.reach` finds what a scan of every occurrence finds
  - The tables list each link once in the order its L line sorts as a string,
    for ids that sort otherwise as numbers, negatives, 10-digit ids and ids
    just below 1e12, among tens of thousands of links with repeats and
    handles alike in their low 32 bits
  - `walkCut` lists each link once in the order first walked and sorts
    departures by name strings with ties in the order given
  - `unattachedRecords` finds, record for record, what the cut before an attach
    fetch found, over every window of four fixtures with attach fetches

## [9.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v8.0.2...v9.0.0) (2026-11-21)

### Other Changes

- A test has 30 s in place of vitest's default 5 s ([eba8731](https://github.com/GMOD/gfa-tabix-js/commit/eba8731c99c2c078121fc4e645eb6f14e80a5d66))
  - The default 5 s failed three every-window tests of `walkReader` on a slow
    CI runner
  - They took 4 to 4.98 s on the run before, with nothing of theirs changed
- A change is a deletion only where it runs 0 bp of the haplotype's own ([f4ce59b](https://github.com/GMOD/gfa-tabix-js/commit/f4ce59b103415cfc104d21ce74027ff3fb657ac6))
  - A change is an insertion only where it leaves out 0 bp of the reference
  - Anything else is a replacement at any size ratio, with both sizes in its
    tag
  - A mark's two sides sum its departures that change length, so a SNP joined
    to a deletion leaves it a deletion and C4's common change reads
    `del 6.37kb`
  - `lopsided`, `lopsidedKind` and `LOPSIDED_RATIO` are gone, and no 50 bp side
    or 5% ratio names a change
  - `shifts` pair the same losses and gains as before
- The row-label table says what MHC's `repl 86.6kb->1bp` joins ([964d4da](https://github.com/GMOD/gfa-tabix-js/commit/964d4da048ee6bb62184409a05e9327bcf85d17c))
  - It joins an 86,048 bp deletion
  - Its 1 bp of the haplotype's own comes from the small indels the join chains
    to it, 52 to 54 departures in the 26 carriers
  - It is not one 1 bp insertion
- A mark is made only of the departures that change R's length, walk it against it or walk it again ([6abc2a1](https://github.com/GMOD/gfa-tabix-js/commit/6abc2a169694e8584a57fdf624555f0a55b730cf))
  - A mark states its two sides as `refLength` and `altLength`
  - A mark keys its state on its kind as well as its size
  - A SNP beside C4's deletion no longer widens it to 6,461 bp, and the 4
    haplotypes at chr22:37,509,713 that walk 1 bp in place of 120 are no
    longer named `del 119bp` with the 206 that leave out 119
  - A shift reads `shift 32.7kb->32.7kb`, and a shift pairs only a deletion
    with an insertion or duplication
  - `formContradictions` reports a member whose change is named other than its
    state's
- A departure under 50 bp on both sides joins only another such ([98e9f63](https://github.com/GMOD/gfa-tabix-js/commit/98e9f6396474ff0d58f657800b6e2321bc216112))
  - CYP2D6's 13.7 kb gain reads `ins 13.7kb` rather than `repl 1bp->13.7kb`,
    while large departures that overlap still join across a small one, as
    AMY1's `dup 113kb->207kb` does
  - No shift is named any more, a deletion and an insertion elsewhere staying
    two changes, with `shiftedBp`, `pairShifts`, `onlyShifts` and the `s`
    state keys gone
  - A duplication gives both its sides where it leaves R out
  - `formTag` names the changes that tell apart two forms that would read
    alike, so C4's two `del 32.7kb +1` rows read `del 32.7kb`, `del 6.37kb`
    and `del 32.7kb, repl 6.32kb->32.7kb`
  - `formContradictions` joins as `structuralForms` does and takes `changeKind`
    from it
- A row label names every change as large as the form's largest as printed ([5f465fa](https://github.com/GMOD/gfa-tabix-js/commit/5f465fab411bda86d9fb86a16999d0904d91b5c6))
  - It puts one drawn over R before one at a point
  - It sizes a replacement or duplication by its larger side
  - C4's 95 read `del 32.7kb, ins 32.7kb` where the label had named only the
    insertion the row draws as a hairline
  - `describeForm` lists changes in the same order

## [8.0.2](https://github.com/GMOD/gfa-tabix-js/compare/v8.0.1...v8.0.2) (2026-11-21)

### Other Changes

- A cut of every haplotype takes under half the time, with the same tables ([98cb1ff](https://github.com/GMOD/gfa-tabix-js/commit/98cb1ff9de5cd79fab8c3fd80484f8c7c0c199a1))
  - `walkCut`'s loops over a walk's steps are functions of their own, which V8
    keeps compiled where the one long function fell out of compiled code at
    the end of each inner loop
  - Links, kept nodes, node indexes and off-reference placements ask a memo
    before a Map or Set
  - Steps that follow the reference make no object
  - A unit's rows are checked in one pass
  - Runs along the reference decode from typed columns, and a cut's gaps are
    computed when read
- A cut's memos are tested on nodes whose ids share a slot ([3c324d0](https://github.com/GMOD/gfa-tabix-js/commit/3c324d08d619a63ad055296b469d48d2bf3d0f07))
  - Ids 65,536 apart are kept, linked, indexed and placed each as itself
  - The fixtures' small ids never asked this
- `release-check` skips a window no tile of the sequence overlaps and says so ([419896c](https://github.com/GMOD/gfa-tabix-js/commit/419896ca20857d20dcaa4e1877dbdc9511aadacc))
  - Its windows are chr22 coordinates
  - On a shorter contig it threw reading the first of no tiles
- A #reference, #haplotype or #hole line that carries a tag is tested to read as the line without it: no test held a tagged #hole line ([e0572f8](https://github.com/GMOD/gfa-tabix-js/commit/e0572f86bcb0554efbf58d86d65ed12ef6699726))
- A table whose entries leave a gap, overlap or are out of file order is refused ([0c2b7e0](https://github.com/GMOD/gfa-tabix-js/commit/0c2b7e0579663a43ac84304f30a5f688f7dba2ef))
  - The entries cover the bytes from the end of the table before, or of the
    header unit, to the table's own offset
  - A table that left out a unit's entry read as a sequence without that unit
  - A window over it drew nothing and said nothing
- The README says a table whose entries leave bytes out is refused ([ece3cbd](https://github.com/GMOD/gfa-tabix-js/commit/ece3cbdcd0738360ecd414bcf4cfc9f1935a477a))

## [8.0.1](https://github.com/GMOD/gfa-tabix-js/compare/v8.0.0...v8.0.1) (2026-11-20)

### Other Changes

- A window inside a hole in the reference returns the departures a piece makes across it ([7b1c525](https://github.com/GMOD/gfa-tabix-js/commit/7b1c525afab105d1a823d98b540aba857b969b77))
  - The drawn stretch is the window and its context widened to the reference
    nodes on it, as walk format 8's Reading a window says
  - With no node under the window it was empty, and a jump inside one piece
    came back nowhere while the same jump as a record came back
- The drawn stretch holds the window and its context ([d85d1fc](https://github.com/GMOD/gfa-tabix-js/commit/d85d1fc857a6cb8fa2e71d04a40ca69239f2d40b))
- WalkCut's description: the drawn stretch holds the window and its context ([e53cdca](https://github.com/GMOD/gfa-tabix-js/commit/e53cdcae739f8ca56106eb82d04292a647947cde))
- Where a cut places a node the reference passes more than once when several passes or none are over the window ([f897aeb](https://github.com/GMOD/gfa-tabix-js/commit/f897aeb2ad304a04e074b4f5bac5a28d32b12daf))
- Formatting ([aada440](https://github.com/GMOD/gfa-tabix-js/commit/aada44057d43167210c1731a2b212f90c28a1892))
- Links `'between'` lists the reference's link from one tile to the next ([6e5c0d3](https://github.com/GMOD/gfa-tabix-js/commit/6e5c0d3b1c27bbac06c1bd8ad611856a01e7c8a8))
  - This applies when a cut's keep leaves the reference out
  - It also lists an abridged piece's step from one ref row to the next where
    one block runs over both
  - The ref rows' piece ends join like the walk rows'
  - A blocks row links across the rows its blocks cover, as a walk row's
    stretch along R does

## [8.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v7.0.0...v8.0.0) (2026-11-20)

### Other Changes

- A cut with links `'between'` lists the links other walks take between its nodes ([c62de50](https://github.com/GMOD/gfa-tabix-js/commit/c62de50afd6b870a4113fe6eb53ef375a3c0edde))
  - It lists the ref rows', the routes', a walk row's steps along R across two
    ref rows, a blocks row's jumps from block to block, and the joins between
    consecutive pieces of a line, in every tile it reads, where both ends are
    among its nodes
  - graph-walks 7 listed only the kept walks' links, so a cut of a few
    haplotypes drew KIV-2's copies as a straight run
  - On HPRC's KIV-2 window it now lists the 8,938 links `counts` find between
    its nodes, at about 70 ms over a walked cut
  - `links` is `'walked'` (the default, 7's `true`), `'between'` or `'none'`
    (7's `false`)
  - A sweep over every fixture holds each listed link to the GFA, each counted
    one between the cut's nodes to the list, and each walked one to it

## [7.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v6.2.0...v7.0.0) (2026-11-19)

### Other Changes

- Lint with oxlint, format with oxfmt and typecheck with tsrs ([f7a17bf](https://github.com/GMOD/gfa-tabix-js/commit/f7a17bf2a85aad120b4e94ebcfc171ab4828594a))
- Read an unloaded abridged piece from its blocks row as an ordinary fragment ([20e7dae](https://github.com/GMOD/gfa-tabix-js/commit/20e7daef60d8185c7327f36bbf7965308c6fac07))
- Test unloaded pieces against loaded ones, and hold them equal on a walk file ([c0fc91a](https://github.com/GMOD/gfa-tabix-js/commit/c0fc91a7244d3d9b6e1739484bc026dedba50da1))
- Document the blocks reader: placeholders, the changes in 7, forms without expansion ([40cea3e](https://github.com/GMOD/gfa-tabix-js/commit/40cea3eac015c294cd0749ee07fb44e2863f3275))
- Let the equality harness make one of its two comparisons ([6bda984](https://github.com/GMOD/gfa-tabix-js/commit/6bda98479e23f1ce7e78075ddc19a6f167a5cf6a))
- Hold one cut at a time in the equality harness, and let a run start partway ([cb7a320](https://github.com/GMOD/gfa-tabix-js/commit/cb7a320c39ef6b0fbacbfb5974b7a123e9c03da8))
- Cut a batch of haplotypes at a time in the equality harness, to bound its memory ([6d9d053](https://github.com/GMOD/gfa-tabix-js/commit/6d9d053b499a6e7a08576c1e0705b0b2cd465bdc))
- Name the equality harness in package.json and the README ([2460de2](https://github.com/GMOD/gfa-tabix-js/commit/2460de2fb036afccbd08db4b0185d62149d2ac6e))
- Take a piece's own bp before and after its blocks from its row, and build only what a cut draws ([3bc3f4f](https://github.com/GMOD/gfa-tabix-js/commit/3bc3f4f71c552cc105d1877ea3096aa1d092853e))
- State each decoded step's bp on its row, and merge unattached steps in a gap stretch ([e5498b9](https://github.com/GMOD/gfa-tabix-js/commit/e5498b94e58583f4612da4e9d21bfea352670f1c))
- Add links through one helper ([fe159d5](https://github.com/GMOD/gfa-tabix-js/commit/fe159d546505471df0d2e566e8b758f28458247d))
- Read the final blocks row: the piece as blocks and runs off R in path order ([3a966a4](https://github.com/GMOD/gfa-tabix-js/commit/3a966a449471dcf10bef55d0d0737038fb700828))
- Document round two: the final blocks row, placeholders by run, what expand reads ([dc217b4](https://github.com/GMOD/gfa-tabix-js/commit/dc217b408f6303f75acb483afa896d04ecb21f29))
- Read walk format 8: the abridged row without its end steps and bp, and no telling of older files by their units ([123f006](https://github.com/GMOD/gfa-tabix-js/commit/123f0065238eec46700afc1c6bfec15e1e1e9e87))
- Name the loaded check once, and date the 6.2 record ([935cf0f](https://github.com/GMOD/gfa-tabix-js/commit/935cf0fa45c9387b49f145373d1ae100d6adfad3))
- Close the second review: budgets, a guard on what expand attaches, bounded placeholder ids, the harness's link rule ([8a12163](https://github.com/GMOD/gfa-tabix-js/commit/8a12163d5e2e8e4cd7a5b997fc07ec87e5467c52))
- No conditional expects, no shadowed names ([92a66e8](https://github.com/GMOD/gfa-tabix-js/commit/92a66e8b834d317e17f05a1047d558876e4c4dc4))
- Ignore later additions and refuse what is none: tags by position, unknown header and directory lines, unknown unit kinds ([40ec13b](https://github.com/GMOD/gfa-tabix-js/commit/40ec13bb5daf7cc249c2ee1bc1ecd95563625a61))
- Rename a test's variable that shadowed a helper, which lint refuses ([7a97d1a](https://github.com/GMOD/gfa-tabix-js/commit/7a97d1afbbdb1a708a13e4bd6a2b8aef2375dcf7))
- Count an unloaded piece a cut holds only among a departure's steps ([4cc1e8b](https://github.com/GMOD/gfa-tabix-js/commit/4cc1e8bb3ed62132c3ce68f8a827bc0f42e8d3d5))
- Refuse a node id at or past 2^31, or below 0, naming the format's limit ([676a0dd](https://github.com/GMOD/gfa-tabix-js/commit/676a0dd1ae9e6aeff0a5b5c8c2297a7540017c06))
- Export WalkRowError, so a consumer can catch a row the cut refuses by type ([a195dcf](https://github.com/GMOD/gfa-tabix-js/commit/a195dcf46fb0ec753fee71814d82cce04c48b7a4))
- Read the reference's strand at a departure's ends, and set aside nodes only a loaded run holds ([cbca728](https://github.com/GMOD/gfa-tabix-js/commit/cbca728ee3d974bef37a378ecf2513722e008e4d))
- Give placeholders ids per cut, not from a table the reader keeps ([3158930](https://github.com/GMOD/gfa-tabix-js/commit/315893014ad58e1c0d75c857647ea41b9d18e8de))
- Load every piece of an expanded walk between two over the drawn stretch ([4185fd6](https://github.com/GMOD/gfa-tabix-js/commit/4185fd61e3adae5637c2d152741d6c0004f7ce2a))
- Hold each cut's ids one to one, and each cut to a fresh reader's ([df49ce2](https://github.com/GMOD/gfa-tabix-js/commit/df49ce20fd0027474913e959d2823ab95366f6fb))
- Drop what the reader said to a format 6 file ([8ae7b7c](https://github.com/GMOD/gfa-tabix-js/commit/8ae7b7cda7b178bbf25719fdced1f6cd1e69a137))
- Placeholder ids are per cut, and an expanded walk loads between its drawn pieces ([bbc033b](https://github.com/GMOD/gfa-tabix-js/commit/bbc033b1857a29ae13066732cacd532c199c35f8))
- Read hapBp on the abridged row, and rebuild every fixture with the writer that states it ([03ba236](https://github.com/GMOD/gfa-tabix-js/commit/03ba23629688e9b48174b7e922b47feac91f59c2))
- Build a piece from its abridged row where that is enough: attach from the row, and no blocks unit for an expanded walk ([777be77](https://github.com/GMOD/gfa-tabix-js/commit/777be77166cf5cf4226e7e22a0466c72213f2f09))
- BytesFor counts what a cut reads: the tiles fetched to attach too ([800456e](https://github.com/GMOD/gfa-tabix-js/commit/800456e8e70d6e3e78ef723c38e25e348d0ce381))
- A path named with no haplotype field is its sample's ([7ed000b](https://github.com/GMOD/gfa-tabix-js/commit/7ed000b19b4fcc2ad38160d627f27d9d6b40b6f0))
- Hold attach from the row to the blocks rows, expanding cuts to no blocks unit, and the bytes read to bytesFor ([1cea3b1](https://github.com/GMOD/gfa-tabix-js/commit/1cea3b1c2c4bf62001bfbd8866d5f6c57d5c3edc))
- Test that the cut knows no breakpoint beside a piece it read as its bp alone ([ff6ae29](https://github.com/GMOD/gfa-tabix-js/commit/ff6ae294c23e61c8373adabaee70b58c2fc945f3))
- What a cut reads, when a blocks unit is read, attach from the row, and what bytesFor counts ([aea0253](https://github.com/GMOD/gfa-tabix-js/commit/aea0253366b5b65c47884821f384cc46403887d3))
- Attach a departure's own steps only where it leaves or rejoins on the window or its context ([b757c82](https://github.com/GMOD/gfa-tabix-js/commit/b757c82f108ac7bdc987feaa27173ba3509f5349))
- Hold own steps and the tiles fetched to the attach rule ([e2f63e9](https://github.com/GMOD/gfa-tabix-js/commit/e2f63e9c31bade757cc54713a3e7ad14c3931d44))
- A departure gets its own steps where it leaves or rejoins on the window or its context ([ea6b27a](https://github.com/GMOD/gfa-tabix-js/commit/ea6b27a846918b26ab366161674fb2198bd1b1d0))
- Test that a departure inside one piece follows the attach rule, expanded or not ([bc39244](https://github.com/GMOD/gfa-tabix-js/commit/bc392441d019c10cebaf40a24211ba8309670148))
- A link only the loaded cut holds that no step it returns walks is a kind of its own ([865e960](https://github.com/GMOD/gfa-tabix-js/commit/865e9600b39e999c0f4e96ae515267f513f9c8f3))
- AttachBp bounds what one departure brings into a cut ([8e3d397](https://github.com/GMOD/gfa-tabix-js/commit/8e3d397bd4e1c1e88480d953a49dfaedaa6fce2e))
- Link no step of a piece an expanding cut does not build ([0350375](https://github.com/GMOD/gfa-tabix-js/commit/0350375c51cbf6d910a7856a4f174575a0db3cb9))
- A cut lists the links its returned steps walk, and no other ([4d2cd78](https://github.com/GMOD/gfa-tabix-js/commit/4d2cd78766ec426d2fca9581c6e2e71388bda55e))
- The harness finds a departure's end at any pass of the reference, and a detail record's chunk keeps the rows the cut reads ([6886771](https://github.com/GMOD/gfa-tabix-js/commit/6886771c564b40e60802e457d5c5ba5d289a2a90))
- Tests for the links at a departure's ends, a harness that fails on a missing or false one, links: false skips the work, and the rule in the README ([f450546](https://github.com/GMOD/gfa-tabix-js/commit/f45054609e3c5d61b6020d77b5e5dee601aa7498))
- Test that a cut of four haplotypes lists no link between reference nodes that its fragments do not walk ([e7722c5](https://github.com/GMOD/gfa-tabix-js/commit/e7722c54d4b234e594295f851522ca6c4ebc9109))
- A departure's own steps link to its leave or rejoin step only where the walk's fragment holds that step ([fbdfcfe](https://github.com/GMOD/gfa-tabix-js/commit/fbdfcfe76765f2c70ea7d26edb12acaff6dff8a1))
- Test a record's end links on the cut itself, by which piece holds its own steps ([64d04e3](https://github.com/GMOD/gfa-tabix-js/commit/64d04e3c172b893c0079f638a9926f7eb70861ef))
- A departure says where the steps it holds break, and the harness holds each link to it ([7e04c96](https://github.com/GMOD/gfa-tabix-js/commit/7e04c9615fb7b4ca39eddd414eb8d9c7a0772b4d))
- A record's steps are one run where its pieces are consecutive pieces of one W line ([a7525fb](https://github.com/GMOD/gfa-tabix-js/commit/a7525fba8ccfd12542b5793712f5a1ee9b05a457))
- The hosted HPRC walk file is format 7, which graph-walks 6 reads, until it is rebuilt ([cdf2e6e](https://github.com/GMOD/gfa-tabix-js/commit/cdf2e6e68e9c2f5d4f49c493f31065548691a904))
- A cut copies each departure record before giving it steps, and a row short of its fixed columns is a WalkRowError ([16b4f72](https://github.com/GMOD/gfa-tabix-js/commit/16b4f7249f9b3ff83823e8e7b688e2323322dbcc))
- A node off the reference lies at a step the cut returns, so an abridged file cuts as the file built without abridging ([031ab8f](https://github.com/GMOD/gfa-tabix-js/commit/031ab8fc89115f9186fcf3003089a78a8f19c850))
- A departure's break follows from the steps a cut returns, so an abridged file states the break its unabridged twin does ([d20d416](https://github.com/GMOD/gfa-tabix-js/commit/d20d416c47d51780f9bf8c465216dbe3f2ee3eac))
- A cut's tables state where each step lies on the reference, at the pass its row names ([f4ee6e3](https://github.com/GMOD/gfa-tabix-js/commit/f4ee6e3e9351ae95fa569379d2eba9510d2559ec))
- Fixtures as gfa-to-tabix 5.0.0 writes them, with graph:Z: and leftout:i: ([8d71757](https://github.com/GMOD/gfa-tabix-js/commit/8d71757c4ed6520fd59a015697e6c639741e1556))
- Reader.header() returns the graph a walk file names and how many lines it leaves out ([24f095d](https://github.com/GMOD/gfa-tabix-js/commit/24f095d48838e93edba311e3f003c015a5973b23))
- Fixtures gapnan.R and secondline.R, each with its twin built with --abridge-steps 0 --abridge-bytes 0 ([0d38fc8](https://github.com/GMOD/gfa-tabix-js/commit/0d38fc812bf7a6493d8c4999f0a18ac7c313626d))
- The twin test holds gapnan.R to its twin but for a NaN breakpoint beside an unbuilt abridged piece, which a test of its own states ([e713710](https://github.com/GMOD/gfa-tabix-js/commit/e7137107ea844f7f019027f4b9bd1d3ec1ac8c24))
- A test places a departure's steps that lead to its rejoin at the offset its walk has them, past the sequence its record is missing ([5fcdd68](https://github.com/GMOD/gfa-tabix-js/commit/5fcdd68bc8a18a1462bb5343777e512a99b2b64b))
- The README states the twin claim's scope and its two exceptions ([0d85db1](https://github.com/GMOD/gfa-tabix-js/commit/0d85db17e680d5f2ce48cd0e6a18b981a5c27007))
  - The README states that fragments come in no stated order
  - The README states that a node's place moves with the window and the walks
    kept
- The README names the format 8 HPRC release 2.1 walk files jbrowse.org hosts, for GRCh38 and CHM13 ([2e30e0f](https://github.com/GMOD/gfa-tabix-js/commit/2e30e0fd41699e0b24a1cbf367b01c0f226a7b54))
- The twin test lets an abridged cut's unread breakpoint be `NaN` only beside a piece the cut did not build ([af3818f](https://github.com/GMOD/gfa-tabix-js/commit/af3818f572efe58a6c46fc5b908cec4a36789c78))
  - That piece ends where the segment starts or starts where it ends
- A cut's tables carry the walk file's revisited count, so a reader of them knows whether a run off the reference can be a copy of reference sequence ([c6457d3](https://github.com/GMOD/gfa-tabix-js/commit/c6457d3b281233c0dac24226e39f3ad27492b64b))
- `CUT_PRESETS` names the options a browser track and a static figure cut a window with ([aa4c89a](https://github.com/GMOD/gfa-tabix-js/commit/aa4c89ad0cfee22a3f7ff33bee82778d36a79ab9))
  - Both use the same context, containment and attach limit
  - One region draws one graph in every reader
- AbridgedWalks(tables) counts each walk's steps and bp a cut did not load, and abridgedText says them in words ([4b14ee3](https://github.com/GMOD/gfa-tabix-js/commit/4b14ee334e0b4ac9a1d9337a596db41facf2f345))
- `GraphTables.revisited` is listed in Changes in 7 as the one required addition ([f44c213](https://github.com/GMOD/gfa-tabix-js/commit/f44c213b634719100e78a9e2f07e767bef41545a))
  - A host building its own tables passes it
  - It is `NaN` where it states none
  - Its comment reads as the README does
- Graph.tables reads each fragment's refStarts step for step, NaN where a host's fragment states none or fewer than its ids ([bcd4fe4](https://github.com/GMOD/gfa-tabix-js/commit/bcd4fe489a2717c5740b453ef551284d97ff7957))
- `abridgedWalks` lists a walk by the bp of its runs off the reference the cut did not load ([364ccb0](https://github.com/GMOD/gfa-tabix-js/commit/364ccb0262647dec301e16bacc75582990ee89fc))
  - `abridgedText` says only that
  - A walk the cut draws exactly is not listed
- Reader.header() has a graph and a leftout key only where the walk file states them, as the README says ([8fd27e8](https://github.com/GMOD/gfa-tabix-js/commit/8fd27e84c6a3cc7f6e8ae173268fb023cd8ecd9b))
- Tests hold a step's pass off the window, a placeholder step off the reference, and graph as the tag of that name alone ([8df8f81](https://github.com/GMOD/gfa-tabix-js/commit/8df8f819678e902386dfc64763fe7264e02c38c7))
- CUT_PRESETS, each preset and WALK_BUDGETS are frozen, and the preset test that the table pinned is gone ([778d260](https://github.com/GMOD/gfa-tabix-js/commit/778d26034461df1043b8d8a8b38cbca4e32f5ca5))
- The README lists every host in one place and names `WalkGraph`'s `revisited` argument ([96982e7](https://github.com/GMOD/gfa-tabix-js/commit/96982e72fbe06a8259dd45b2596f96813d8c8f69))
  - `build.sh` says the older twins keep the default abridge budgets
  - Those budgets abridge none of their tiles
- The WALK_BUDGETS test spells the budgets out rather than changing them, now that they are frozen, and the new code is formatted and lint clean ([b7b9349](https://github.com/GMOD/gfa-tabix-js/commit/b7b9349bcbf6f1db8cd0f9635ebbd25db0508500))
- `WalkChunk` exports the steps of decoding a tile and finds a blocks row's positions in one place ([378b884](https://github.com/GMOD/gfa-tabix-js/commit/378b884a397275e754d5941bf8d22e067e5c4eb6))
  - `stepBudgetError` and `readSteps` take any row with its steps
  - A second reader of the rows shares them
- `Reader.counts` counts how many of the file's haplotypes step each node and link over a window ([638de51](https://github.com/GMOD/gfa-tabix-js/commit/638de5148892c41ef5c4ac3aa1813db5f55c51e6))
  - It counts how often they step as well
  - It decodes the rows a cut of every walk reads
  - It states of each count that it is exact or why it may fall short
- `counts.R` and its abridged twin, and tests of the counts ([5c50b90](https://github.com/GMOD/gfa-tabix-js/commit/5c50b90649109d3f661964a2b44f06386126e257))
  - The tests cover distinct haplotypes against passes and steps against the
    reference
  - The tests cover links either way round and the window's haplotypes
  - The tests cover unattached and unloaded runs and the budgets
- The README documents counts: what they count, what exact and each lower bound mean, and what they cost ([d76aac2](https://github.com/GMOD/gfa-tabix-js/commit/d76aac22d9ff1a0f27695596fcc6bdb080a0ba5c))
- Counts take a piece for a record's own steps only where it holds some, as a cut does ([a927163](https://github.com/GMOD/gfa-tabix-js/commit/a927163dfa539b87f58512576fbe3440d6339532))
  - With `expand` they read the bytes an expanded cut of every walk reads
  - They read no piece that only touches a record
- Counts refused by the step budget say so in their own words ([13b4f1e](https://github.com/GMOD/gfa-tabix-js/commit/13b4f1eb14d6823ac511ddae7872296a8647e522))
  - The message says what the window's rows hold and what to count instead
  - It offers no choice of haplotypes and no graph
- `twocontigs.R` and `contained.R`, with tests for each ([1bcf4d9](https://github.com/GMOD/gfa-tabix-js/commit/1bcf4d980b57632c3f3f7b574076d8f9b3f4309d))
  - `twocontigs.R` is a haplotype whose two contigs step one node
  - `contained.R` is the review's random graph 11
  - A test checks that the node counts the haplotype once and both steps
  - A test checks that a contained count with context has the link its cut
    keeps before the drawn stretch
- A truth sweep counts each node's and link's haplotypes and passes from every R fixture's GFA ([f4703b5](https://github.com/GMOD/gfa-tabix-js/commit/f4703b568e123b9a62cecc0bf4b38353c3e821ea))
  - It holds `reader.counts` to them over a grid of windows, both contexts,
    contained both ways and three expansions
  - The checks are none above, exact only where equal, the reasons where they
    belong, every once-passed node on the drawn stretch and link between two
    exact, every node and link of the cut counted, and expanded reads equal
    to an expanded cut's
- The README's counts call no count a frequency ([8f6d491](https://github.com/GMOD/gfa-tabix-js/commit/8f6d4917054c8e6f5a37c37a4149b9298963b436))
  - Mask 0 is how many of the graph's haplotypes step it, and at least that
    many otherwise
  - Exactness rests on gfa-to-tabix's claim C27 and check N2
  - A shown haplotype can be counted where its fragment does not step
  - Reads with `expand` match a cut's
  - A new section says what a consumer may and may not do with the numbers
- Counts mark a node or link exact by its passes only in a file whose header states `revisited:i:0` ([2d43528](https://github.com/GMOD/gfa-tabix-js/commit/2d435287c02892cbfc5923d5e59c830648eec4ca))
  - Walk format 8 now promises of such a file that a step on a reference node
    is filed at its pass
  - A file with revisited nodes, or one that states no revisited, is promised
    nothing of the kind, so its counts are lower bounds with elsewhere, bar a
    haplotype count of every haplotype the file holds
  - The truth sweep holds each of the 57 fixtures to its own header and to the
    GFA's count of haplotypes
  - Three files gfa-to-tabix breaks by hand show what a count there reports
- Counts refused by the byte budget say so in their own words ([6ce85e0](https://github.com/GMOD/gfa-tabix-js/commit/6ce85e0c4e06259de43e19ce68c155ab05e5ffc8))
  - The message says what the read would fetch
  - It names a narrower window to count where one fits, and a smaller
    `attachBp` where the tiles fetched to attach are what is over
  - It offers no graph to see or haplotypes to choose
  - The error's fields stay a cut's
- The README's counts say what walk format 8 promises and for which files ([a4b0834](https://github.com/GMOD/gfa-tabix-js/commit/a4b0834988cd82c599a7a389f08857e729ef2d07))
  - Exact counts rest on the format in a file that states `revisited:i:0` and
    are lower bounds in any other
  - An exact count reads N of the M haplotypes the file holds with
    `M haplotypes.file`
  - A file that states 0 and breaks the rule is for gfa-to-tabix's checkers to
    refuse
  - The sentence that called the rule a guarantee of gfa-to-tabix alone is gone
- A node on the reference states the strand the reference steps it on ([581302a](https://github.com/GMOD/gfa-tabix-js/commit/581302a899eca1f84110f9cb9f5d66021bf65ec3))
  - The ref row that places a node gives its handle, which the cut dropped
  - A node a haplotype's walk brings in from outside the stretch the cut's
    reference walk steps had a reference position and no strand, and a host
    read it as forward
  - `PlacedNode`, `WalkNode` and `referenceNodes` gain `reversed`, and the
    tables `nodes.reversed`, at no read more
  - `strand.R` has a reference that walks two nodes reversed, which a
    haplotype walks back into a cut of the first
- A byte refusal never advises the window it refuses or a wider one ([730e752](https://github.com/GMOD/gfa-tabix-js/commit/730e752bc0c6ea27e0067d7819ed0b6867c585ec))
  - Where every tile of a window fits the budget and the tiles fetched to
    attach take its read over, the span that fits was counted a tile at a
    time and came out as the tile, 20 bp for a refused 10 bp window
  - It is now the widest narrower span whose read fits, found by halving
  - There is no zoom where a window of the first base is over
  - A cut says `Zoom in to about 9bp` there and counts say `Count a window of
    about 9bp or less`
- A contig on two haplotypes of the reference sample throws instead of resolving to the last ([b0d8378](https://github.com/GMOD/gfa-tabix-js/commit/b0d83788a2990ba72393affcd1741aeb05a64dcc))

## [6.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v6.1.0...v6.2.0) (2026-11-08)

### Other Changes

- Attach every record's own steps within attachBp, by gfa-to-tabix ADR 0009 ([20ec625](https://github.com/GMOD/gfa-tabix-js/commit/20ec62500fde578e7aa23cc8471ef7bff6038597))
- Keep attachFetches as a deprecated no-op and make the attach budget exact ([1df3d30](https://github.com/GMOD/gfa-tabix-js/commit/1df3d30c33318a527ede35a7e7949cbe5e7adc7d))

## [6.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v6.0.1...v6.1.0) (2026-11-08)

### Other Changes

- State what lies between a walk's fragments as segments, by ADR 0001 ([7547597](https://github.com/GMOD/gfa-tabix-js/commit/754759752b64fb7848d6d524b69b37f6b0ddd92e))

## [6.0.1](https://github.com/GMOD/gfa-tabix-js/compare/v6.0.0...v6.0.1) (2026-11-08)

### Other Changes

- Name the HPRC walk file jbrowse.org hosts, now format 7 ([e44fa39](https://github.com/GMOD/gfa-tabix-js/commit/e44fa39cc9da4fc4efc258293b7985c13d2b54ab))

## [6.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v5.0.2...v6.0.0) (2026-11-08)

### Other Changes

- The real-data invariants as a script, run before a release ([df676a1](https://github.com/GMOD/gfa-tabix-js/commit/df676a19676833739bd6446b4119019da0b2e42b))
- Attach fetches keep each record's own steps when leave chunks are adjacent ([6d61f75](https://github.com/GMOD/gfa-tabix-js/commit/6d61f7532edd458b51a6a9e7aff0685a93e2b0dd))
- Read walk format 7: units by extent from a per-sequence table, no chunk-before rule ([a6269e4](https://github.com/GMOD/gfa-tabix-js/commit/a6269e451cddc3d45effbd73ad02210c36330a80))
- Fixtures from gfa-to-tabix 4.0's format 7 writer ([6a31a46](https://github.com/GMOD/gfa-tabix-js/commit/6a31a467a82539c47b73e62a26ec645769c61959))
- Attach fetches choose their tiles in one function; a jump back whose own steps lead the rejoin piece; a file past 4 GiB ([223b5e9](https://github.com/GMOD/gfa-tabix-js/commit/223b5e9fa4c5427327ed0c28888fb9d071fefa74))
- Import order in testing.ts, no default on a required position ([bb859cc](https://github.com/GMOD/gfa-tabix-js/commit/bb859ccf4d45c28e69fc2e1ffed4acc2ca1ae9dd))
- Attach fetches read the tiles a record's ownTiles names ([6a0a78a](https://github.com/GMOD/gfa-tabix-js/commit/6a0a78aaffdfd01a7055795e8dce7c31a95b2f5f))
- Attach fetches leave abridged pieces to expand ([17ed0a6](https://github.com/GMOD/gfa-tabix-js/commit/17ed0a6b107a972117413e4b2de8ad18e1986c01))
- A cut's drawn stretch takes every pass of its steps over the window ([7f9fcc6](https://github.com/GMOD/gfa-tabix-js/commit/7f9fcc6b8fe3c7a7d83769ac5fcd2aa71a372b59))
- Departure blocks are named '.', as gfa-to-tabix 4.0 writes them: the fixtures rebuilt, the test writer and the unit doc follow ([97f857b](https://github.com/GMOD/gfa-tabix-js/commit/97f857b6dbcd138eb49c57911f08a6c609a6a27f))
- An attach fetch gives records their own steps and nothing else ([a1dc38a](https://github.com/GMOD/gfa-tabix-js/commit/a1dc38a5bb5490978e6c60c7d998d557db078e64))
- A record's 0 bp own steps are attached ([7afced7](https://github.com/GMOD/gfa-tabix-js/commit/7afced7208805462af9fab5b5435cef23df38ede))
- A cut returns every record over its window, and computes departures over its drawn stretch only ([5b9cba6](https://github.com/GMOD/gfa-tabix-js/commit/5b9cba6102b7f42318bc43bf4d20cf63ab94c070))
- ReferenceNodes gives every pass of the reference over the region ([6236988](https://github.com/GMOD/gfa-tabix-js/commit/623698860de9940dbad32a70fa7b3b46f39d607d))
- Links are written the way round with more + ends ([5e7db36](https://github.com/GMOD/gfa-tabix-js/commit/5e7db361ba72e53ca431c2ac4b2ced64b155fef5))
- Tests that fail on each of the format 7 reader audit's 37 code breaks ([55dfdc8](https://github.com/GMOD/gfa-tabix-js/commit/55dfdc84b9b688c5ebef07630341a181d3af8d48))
- README and doc comments say what a cut reads and returns after the reader fixes ([c5d72d5](https://github.com/GMOD/gfa-tabix-js/commit/c5d72d5856f69396f8746e290360aff97b9c2022))
- Tests for the reader rules of walk format 7's spec ([ab8ecd0](https://github.com/GMOD/gfa-tabix-js/commit/ab8ecd0bba8ffaf20d7a480b7ce2f035b242af47))
  - The header read touches no tile
  - A `[0, 0)` unit is read by no window
  - A reader that cannot learn the data's length skips the bytes check
  - An unknown unit kind is skipped
  - Unknown tags are ignored on any row and header line
- Every entry point refuses a directory that does not match its data ([569c2c8](https://github.com/GMOD/gfa-tabix-js/commit/569c2c80266ebea023564d31b8e9b15ce79c1d5b))
  - `units`, `referenceSequences`, `sequenceFor`, `sequenceLength`, `bytesFor`
    and `referenceNodes` wait on the header check, as `header` and `cut` did
- A unit or table that does not hold what its table or directory says is refused ([05b7ddd](https://github.com/GMOD/gfa-tabix-js/commit/05b7ddde8905428d064ece15be7ae4c66ce79485))
  - Its `#unit` line must state its `#entry`'s `seq`, `start`, `end`, `kind`
    and `name`
  - Its text must end in a newline
  - Each row must be its sequence's and of a kind its unit kind holds
- A unit cut partway through a gzip member is refused with a WalkFormatError naming the unit, not Gunzip's bare TypeError ([852948c](https://github.com/GMOD/gfa-tabix-js/commit/852948c41e80236ee1f14de1d6723a94456481eb))
- Tests that fail on the seven reader mutants the 2026-11-06 mutation run left alive, beside the tests for each mutated file ([585a838](https://github.com/GMOD/gfa-tabix-js/commit/585a8384ce10aac2fac4fefee7d04969108e673e))
- The table head check is one comparison ([08d7fa1](https://github.com/GMOD/gfa-tabix-js/commit/08d7fa152abc2cda42c842a440cae2c89524edf5))
  - `read` and the newline check drop guards no caller reaches
  - Every unit comes from `units`, which waits on the header check, and no unit
    is empty
- OneUnit takes BGZF blocks over an ArrayBuffer, as a Blob part must be, so the corrupt-unit tests typecheck ([467d06a](https://github.com/GMOD/gfa-tabix-js/commit/467d06a161d1bef04e629a6b4e9bd79dff671188))
- README says every call waits on the directory check, and which corrupt units and tables a reader refuses ([c0d8a23](https://github.com/GMOD/gfa-tabix-js/commit/c0d8a2335950132b89d71f2b3f960ea97ad21b96))
- BytesFor refuses a range that is not finite, as cut and referenceNodes do ([e7259ee](https://github.com/GMOD/gfa-tabix-js/commit/e7259ee909050b505899b17e670ac37b63ecaafd))
- Chain a departure record's rejoin to a piece whose first steps the cut trimmed ([f469fc7](https://github.com/GMOD/gfa-tabix-js/commit/f469fc7c0af92f4c9afe99313dc8607b0762cead))
- Release check: compare the unexpanded and expanded reads on tile extents ([e6e5a74](https://github.com/GMOD/gfa-tabix-js/commit/e6e5a74850139d4a3d4815e8b10ede3b6e262465))

## [5.0.2](https://github.com/GMOD/gfa-tabix-js/compare/v5.0.1...v5.0.2) (2026-11-05)

### Other Changes

- WalkGraph.tables requires the departures, so graph-walks 4's call fails to compile ([1b70c5d](https://github.com/GMOD/gfa-tabix-js/commit/1b70c5db28c04f5cb8dd32e49f6c48ae3c6833d6))

## [5.0.1](https://github.com/GMOD/gfa-tabix-js/compare/v5.0.0...v5.0.1) (2026-11-05)

### Other Changes

- Contained cuts and how a cut works describe graph-walks 5, not format 5's follow rounds ([42f548d](https://github.com/GMOD/gfa-tabix-js/commit/42f548d8ba94ece992bcf0f5148d62211c884770))
- A cut reads the chunks under its window's context, not only under the window ([3d9889a](https://github.com/GMOD/gfa-tabix-js/commit/3d9889a5dbfd1c468055f7fa009841e5842008a4))

## [5.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v4.6.0...v5.0.0) (2026-11-05)

### Other Changes

- Refuse a newer walk format by asking for a newer reader, not a rebuild ([a51b7bf](https://github.com/GMOD/gfa-tabix-js/commit/a51b7bf5e840206366909ce406d636635660746f))
- Wrap the README's format line as prettier does ([3c4611e](https://github.com/GMOD/gfa-tabix-js/commit/3c4611e63f9900381245ad2af92d85a9fed880c7))
- Read walk format 6: departures from two reads, copies from the rows, no follow rounds ([43910ec](https://github.com/GMOD/gfa-tabix-js/commit/43910ec42de531ff43cdaabf944ca2520977b24d))
- Each haplotype's departures from the cut's departures and its fragments' ends ([1132859](https://github.com/GMOD/gfa-tabix-js/commit/1132859e188c929ff161befe67c93e0debd5638f))
- A fragment's ends take their pass's position and strand; abridged nets grow by what they take in ([73f2e6b](https://github.com/GMOD/gfa-tabix-js/commit/73f2e6b40682232dc19bd929d1afb33b8e47fa26))
- Chains in one pass over the contig, the dropped tests back, the forms doc on the chain model ([3574904](https://github.com/GMOD/gfa-tabix-js/commit/35749042b18e58319ea75635fc82b49e61586fc2))
- Sites from the marks minCarriers haplotypes share ([be081a5](https://github.com/GMOD/gfa-tabix-js/commit/be081a5e7b5b04eb40fb9c7fe4c6c35b94c792ba))
- Rare summed changes widen no site, a multi-site mark named once, formsCut takes departureByteBudget ([edf4acd](https://github.com/GMOD/gfa-tabix-js/commit/edf4acd9195385598c207278a455ec2802c73984))
- Forms state nothing a member's walks contradict ([7601e9e](https://github.com/GMOD/gfa-tabix-js/commit/7601e9eb3348537890681b5076b2e265f5737eb3))
- Read pass counts and one abridged row per piece; budgets default to WALK_BUDGETS ([ec8ecd9](https://github.com/GMOD/gfa-tabix-js/commit/ec8ecd9fdad1f660c179dccd7036e959573fc07c))
- Abridged pieces net without the own bp of departures ending inside them ([277fa44](https://github.com/GMOD/gfa-tabix-js/commit/277fa44836c2038d4d8487ceec2e75dd9bbdeba3))
- A place comes from the span most carry, and no mark chains two ([ec8cad4](https://github.com/GMOD/gfa-tabix-js/commit/ec8cad44702e32e59981d9aa452f49ccfce5d566))
- Forms check pairs each member's changes with the form's under half-cover ([ea95ac0](https://github.com/GMOD/gfa-tabix-js/commit/ea95ac049c57b273c4a42eaaeb9b261eefaecfa2))
- Refuse zero passes and earlier format 6 rows; say what budgets bound ([dd6986c](https://github.com/GMOD/gfa-tabix-js/commit/dd6986c946c4ca75671ce5a1366d2cae744d2776))
- Abridged pieces net over the stretch their rows state, no trimming ([d2058b5](https://github.com/GMOD/gfa-tabix-js/commit/d2058b519e34d527317024d8bacf63b127445359))
- Forms do not depend on the order of the haplotypes ([52557ed](https://github.com/GMOD/gfa-tabix-js/commit/52557edf8bbf6d95d25772d74df6b73f4661c2cb))
- The usage example reads a local format 6 file; what changes in 5 ([dd779cc](https://github.com/GMOD/gfa-tabix-js/commit/dd779cc96b3d28b169ce0c6c8b1684103ceb134d))

## [4.6.0](https://github.com/GMOD/gfa-tabix-js/compare/v4.5.0...v4.6.0) (2026-10-31)

### Other Changes

- Say which stretch of the reference a crossing fragment replaces ([69a73ee](https://github.com/GMOD/gfa-tabix-js/commit/69a73eee440ee68ecfefacda1c35549484010ecd))

## [4.5.0](https://github.com/GMOD/gfa-tabix-js/compare/v4.4.0...v4.5.0) (2026-10-31)

### Other Changes

- README example reads the -f5s walk file, which has skip rows ([20e2e56](https://github.com/GMOD/gfa-tabix-js/commit/20e2e56c4f8f4392d66da86700fe27dfac972379))
- Bump @gmod/tabix to 3.13.1 ([3be10c8](https://github.com/GMOD/gfa-tabix-js/commit/3be10c80fc269a289d21bb54741468eb842d54f6))
- Place a node at the reference's pass over the window ([9e89077](https://github.com/GMOD/gfa-tabix-js/commit/9e89077851e3228a816aa162695844af8d97bfd5))
- Say where a node the reference passes twice is placed ([ff635d3](https://github.com/GMOD/gfa-tabix-js/commit/ff635d317d42f7706c3b7ef9c7a5a641be749f3b))
- Count a walk step on the window only at a pass over it ([4b064ec](https://github.com/GMOD/gfa-tabix-js/commit/4b064ec998483c11010f1dd2e59d295b734501c8))
- Keep a walk that crosses the window without stepping on it ([ebd1197](https://github.com/GMOD/gfa-tabix-js/commit/ebd1197c1290159023fafe63bd08a487c66dc206))
- Keep a crossing's steps off the reference only once both its sides are read ([5074926](https://github.com/GMOD/gfa-tabix-js/commit/507492643b7e99c3639481b11e07706afe99489a))
- Cap a crossing kept in full at crossingBp off the reference ([031e9a3](https://github.com/GMOD/gfa-tabix-js/commit/031e9a3bce1346f0f150d1df8b9f7741b023ee25))

## [4.4.0](https://github.com/GMOD/gfa-tabix-js/compare/v4.3.0...v4.4.0) (2026-10-29)

### Other Changes

- Read gfa-to-tabix's format 2: one file, carriers as bits ([108826d](https://github.com/GMOD/gfa-tabix-js/commit/108826dbaf36b607190b41a3c3e266a047a2061b))

## [4.3.0](https://github.com/GMOD/gfa-tabix-js/compare/v4.2.0...v4.3.0) (2026-10-28)

### Other Changes

- Mark the segments of a component gfa-to-tabix moved, so a viewer can draw them as stubs ([fc13aed](https://github.com/GMOD/gfa-tabix-js/commit/fc13aed6c6d70e77048bd170b5e4dd5fad9bdb9f))
- Read skip rows: name the haplotypes that jump over a window ([c47e334](https://github.com/GMOD/gfa-tabix-js/commit/c47e334d94e3c7f68fa4833cc20c38b70dc74550))

## [4.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v4.1.0...v4.2.0) (2026-10-21)

### Other Changes

- Label marks as short tokens, call lopsided replacements a loss or gain, flag shift-only forms ([c764241](https://github.com/GMOD/gfa-tabix-js/commit/c764241b5e42828033fdde12059bf9dfbb418cd1))
- Add formsCut partial: false, which reads every abridged walk or throws ([62ccc00](https://github.com/GMOD/gfa-tabix-js/commit/62ccc00b1f5b2742f55a1a6c4a9ee72550d94440))
- Document the label tokens, lopsided, onlyShifts, partial: false and what a dp tag must list ([d06a3ce](https://github.com/GMOD/gfa-tabix-js/commit/d06a3cef2fc305a76286f5c0d7db80a1c890c89d))

## [4.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v4.0.0...v4.1.0) (2026-10-21)

### Other Changes

- Point the example at the format 5 HPRC walk file ([9a6f1bd](https://github.com/GMOD/gfa-tabix-js/commit/9a6f1bda4159903aabc025625b77c85f53d2f4eb))
- Correct the lookback, add budgetNames, give bullets subjects ([56a298e](https://github.com/GMOD/gfa-tabix-js/commit/56a298eeb5cd1af814f415241e347bc4ba0c5c54))
- Say walkChunk.ts reads walk format 5 ([8f881a7](https://github.com/GMOD/gfa-tabix-js/commit/8f881a72e4a9705e9662c2ec41f439515639ebd0))
- Read detail records 16 at once and decode each chunk's R once ([f014c80](https://github.com/GMOD/gfa-tabix-js/commit/f014c80a8f04e28efabc46409cec8370649f263d))
- Add walkDepartures and formsCut: each haplotype's departures from R ([62549a7](https://github.com/GMOD/gfa-tabix-js/commit/62549a7f999561a5dd164913d1152be5df1f0b1f))
- Add structuralForms and describeForm: group haplotypes by their changes ([8b433d3](https://github.com/GMOD/gfa-tabix-js/commit/8b433d3512c44f2686f2acd52cd1181d7328f4e5))
- Document structural forms: rules, kinds, floor and measurements ([6125849](https://github.com/GMOD/gfa-tabix-js/commit/61258499537c2227da8d09a142799db63656d8eb))
- Exclude no sample by default, and make folding rare forms optional ([7b40bce](https://github.com/GMOD/gfa-tabix-js/commit/7b40bcef1ce6cf92b18244127d36ef16c73c26ed))
- Expose form state keys, site roles, placed count, tags and a byte budget ([afdad1f](https://github.com/GMOD/gfa-tabix-js/commit/afdad1fae9158a52e8d6915ba21ba1d3e139b701))
- Count the pieces between an abridged row's own toward its net ([da0b574](https://github.com/GMOD/gfa-tabix-js/commit/da0b5746c412cae8e9f27e9c8563263cafb61dd3))
- Make a marked site no call where the walks leave a gap in it ([0c4db5b](https://github.com/GMOD/gfa-tabix-js/commit/0c4db5b2e13982ce1310d46a3c7cc91476481185))
- Set RegionTooLargeError.bytes on every byte budget error ([04acd44](https://github.com/GMOD/gfa-tabix-js/commit/04acd44ab6cb4f0561d0affcadee0eef91eba02b))
- Leave the changes every form shares out of +N ([e5e89b6](https://github.com/GMOD/gfa-tabix-js/commit/e5e89b63cda1aaf5fb8b81547250bb8f910ba131))
- Key a shift on its net change where it outgrows the shift's rounding ([08ef9c9](https://github.com/GMOD/gfa-tabix-js/commit/08ef9c98f62648fa11faac116332970cce9d405e))
- Apply the floor to a haplotype's net change across a site ([cbf1b38](https://github.com/GMOD/gfa-tabix-js/commit/cbf1b38d573599dd0d90b9fff71029abe23bc265))
- Say that byteBudget leaves expansion's detail records to the step budget ([791bb18](https://github.com/GMOD/gfa-tabix-js/commit/791bb188c0ba8260847972324fc57c7782a1a586))
- Give a haplotype no call where two of its walks overlap or abut on R ([53b20f7](https://github.com/GMOD/gfa-tabix-js/commit/53b20f79e5f28132b996528d13012afab6124eac))
- Sum plain changes only at sites up to 1 kb wide ([a247c1b](https://github.com/GMOD/gfa-tabix-js/commit/a247c1bc172284b40a46cb33b0ed0ae1eb22b157))
- False keeps rare states apart too ([2ac4559](https://github.com/GMOD/gfa-tabix-js/commit/2ac45594442eb3ffb9f4bd2c5dbaa52c8e6df014))
- Document the no-call rules and the gate's numbers ([36af4a4](https://github.com/GMOD/gfa-tabix-js/commit/36af4a410577030d2c3be7ba19ad4fcaf8ac85f1))

## [4.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v3.1.0...v4.0.0) (2026-10-20)

### Other Changes

- Say where no zoom fits the byte budget, and what the window would fetch ([265a49d](https://github.com/GMOD/gfa-tabix-js/commit/265a49d9598b4aefd5da6eda480a966ea3baefaf))
- Push a chunk's rows one by one, not as spread arguments ([fb9f03d](https://github.com/GMOD/gfa-tabix-js/commit/fb9f03de4da12680afff8027d251c871ae7827be))
- Forbid spread arguments ([63d2a92](https://github.com/GMOD/gfa-tabix-js/commit/63d2a92bd2f641ec6d00da5b8a3a99586bc19619))
- Read walk format 5: abridged walks, and expand to read them in full ([d617d5a](https://github.com/GMOD/gfa-tabix-js/commit/d617d5af7d0813b5f0ba3a1b8a2280e13d781322))
- Count a step along R as a quarter in the read budget; search occurrences ([8c3277b](https://github.com/GMOD/gfa-tabix-js/commit/8c3277b8be6b5e0ca742d6e28dde0ba52503a86e))

## [3.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v3.0.0...v3.1.0) (2026-10-20)

### Other Changes

- The usage example reads the hosted format 4 set ([2be26a2](https://github.com/GMOD/gfa-tabix-js/commit/2be26a2cadbf0a4558c099f89d3109a157ed00cc))
- Read the window's links beside its segments, not after ([f34459b](https://github.com/GMOD/gfa-tabix-js/commit/f34459b84486b8465cb1ff63a2deb75c05e539e6))
- Name the node-only reader exactly: LinearBasicDisplay, not the linear track ([e34e941](https://github.com/GMOD/gfa-tabix-js/commit/e34e9410df23393847201f2624213a6640a2eba4))
- Drop the comment that blamed LinearBasicDisplay for the two index files ([9548056](https://github.com/GMOD/gfa-tabix-js/commit/9548056a6952d246596c611479a5626b8cfdd4de))
- Read back to a long node only where the window overlaps it ([a4cb3d1](https://github.com/GMOD/gfa-tabix-js/commit/a4cb3d1dccb05d31e519e59e11afb763f926a86e))
- Wrap the example URL for prettier ([9cd430f](https://github.com/GMOD/gfa-tabix-js/commit/9cd430f5ed6d64c8905fe6edbd47158a07e53c18))

## [3.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v2.2.0...v3.0.0) (2026-10-20)

### Other Changes

- Keep a node's reference position over a route's ([e37cd4e](https://github.com/GMOD/gfa-tabix-js/commit/e37cd4e63daa31e2f2a929176f6bdc55d72be28a))
- Read walk format 4 only ([be97c56](https://github.com/GMOD/gfa-tabix-js/commit/be97c56e39720bda8647694084119b4957baf4ba))

## [2.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v2.1.0...v2.2.0) (2026-10-20)

### Other Changes

- Add a contained cut, which keeps each walk within the window ([2a9b1ee](https://github.com/GMOD/gfa-tabix-js/commit/2a9b1ee9fba31fd863e646297eb37afc7efe0ea0))
- Check the node limit as each chunk decodes, and stop reading there ([7fb05f1](https://github.com/GMOD/gfa-tabix-js/commit/7fb05f1471a8c51f67c50d2348a34b312d17a31b))
- Recount the nodes a cut surely keeps before it throws over the limit ([3829c1f](https://github.com/GMOD/gfa-tabix-js/commit/3829c1f212b7f0364a1b74a42615f0ada853acbd))

## [2.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v2.0.0...v2.1.0) (2026-10-17)

### Other Changes

- WalkHeader's doc names the format 3 header line ([36ba278](https://github.com/GMOD/gfa-tabix-js/commit/36ba2781f389db96fb6a0bbf8fdca01c7d0ec6fb))
- Cut the graph under a region with WalkReader.cutRegion, for every host ([a418720](https://github.com/GMOD/gfa-tabix-js/commit/a418720337108683021091b330ded108f51814b6))
- Move the segment-index cut, rgfaCut, here from the JBrowse graph plugin ([3c77eb3](https://github.com/GMOD/gfa-tabix-js/commit/3c77eb3ae166df332e69663fc231b017617f545f))

## [2.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v1.1.0...v2.0.0) (2026-10-16)

### Other Changes

- Read walk format 3 and say why each fragment stops ([f8991cf](https://github.com/GMOD/gfa-tabix-js/commit/f8991cfc705fd88c1f7b4a6d55c0d70cec504e0a))
- Test format 3 record breaks and excursion joins; document fragment stops ([2db5c6a](https://github.com/GMOD/gfa-tabix-js/commit/2db5c6a10c311d7feae9563a21a606735d426dfe))
- Keep each fragment's record start and stops in the cut's tables ([b9d6962](https://github.com/GMOD/gfa-tabix-js/commit/b9d69620300e4cec1b13a28a63ff5922c8b4a052))
- Read format 3 only; a stop says what lies past the fragment's trim ([05e38af](https://github.com/GMOD/gfa-tabix-js/commit/05e38af6a282a677feb1b5077291248c49ddee40))

## [1.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v1.0.0...v1.1.0) (2026-10-14)

### Other Changes

- Export the naming and budgets a browser's walk-file cut needs ([472374e](https://github.com/GMOD/gfa-tabix-js/commit/472374e3ab830c003b424dd7e65afc21731059ad))

## [1.0.0](https://github.com/GMOD/gfa-tabix-js/compare/...v1.0.0) (2026-10-12)

### Other Changes

- Read gfa-to-tabix walk files and cut a window of the graph ([c4ff08d](https://github.com/GMOD/gfa-tabix-js/commit/c4ff08ddeba938fd3f96ee3188d9deff9b57f11c))
- Use erasable syntax only, so Node can strip a linked checkout's types ([4b890a5](https://github.com/GMOD/gfa-tabix-js/commit/4b890a5b40d5d82df8a96aab75bcd4420a560e64))
- Let a caller name the budgets in a zoom-in notice ([7f9b356](https://github.com/GMOD/gfa-tabix-js/commit/7f9b356d9d111d52bc7e869ebd7e7df9a1396e5e))
- Export the budget notices and format 2's reference nodes ([e472f26](https://github.com/GMOD/gfa-tabix-js/commit/e472f26765c4ba1e5ac406a4dba6d1ad0dccba5d))
- Read walk format 2 only ([7108d72](https://github.com/GMOD/gfa-tabix-js/commit/7108d7242d30ad45df34d6e67a15215846081976))

