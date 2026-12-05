## [11.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v10.3.0...v11.0.0) (2026-12-05)

### Features

- **BREAKING** Unabridged chooses per walk which abridged walks a cut reads in full, where auto read every one or none: "auto", the default now and for null, reads as many as fit, fewest stated steps first and ties in file order; a list reads the walks it names first, in its order, then fills as auto does; true reads every walk; false none. The cut chooses from each piece's stated steps and detail unit before it reads one, again for tiles fetched to attach, and cuts again reading fewer where its reads prove too large, leaving hollow a named walk too large on its own and trying the next. A walk whose detail unit cannot be read, read alone after its run fails, stays hollow, which never fails an auto cut. The result's abridged states each hollow walk with its bp, haplotype and whether naming it would read it, the counts of hollow haplotypes and of haplotypes, the walks a list displaced from what auto alone reads, the unread walks with their errors, and missed, the named walks or those under true that stayed hollow, with fitsBp and zoomHelps; missed: 'throw', the figure preset's, throws an UnabridgedMissedError in its place. Counts and runs take unabridged the same way, and runs read walks in full from their detail units and return abridged. The expand option is removed, and abridgedText with it; every string a viewer shows for a hollow walk is an exported function, and readUnabridged reads a flag or URL value. The 10.3.0 changelog gives the cache default as 64 MiB, as the code has it ([b11b0aa](https://github.com/GMOD/gfa-tabix-js/commit/b11b0aa01d965843dd447ab29f86e4ef183a1b32))
- **BREAKING** A named walk that does not fit leaves every other walk as it would be without it, where its retry cut the fill for every walk: a cut too large once it has read its walks lets the fill give way first, then the named walks after the first, and marks the first too large only once it was read with no other, after which the fill comes back; a lone walk of the fill beside named walks that fit is set aside with the fill's cap kept, so the next of its size takes its place, and after 12 tries the cut cuts once more reading no walk in full. The room a retry leaves is the lesser of what the steps of the walks read in full measure and the old scaled estimate, so a named load of the KIV-2 window costs what auto does, two tries and about 3.5-5 s where it was 6.5-14 s. Named walks, and every walk under true, win over the fill at the tiles fetched to attach as at the window: where the later stage would leave one hollow for room the fill took earlier, the cut tries again with the fill lowered by the shortfall. The second auto cut behind displaced is gone, and with it the doubled cut of an empty list, which is now auto everywhere, readUnabridged included; displacedSince(previous, next) gives the haplotypes an earlier cut read in full that a later one leaves hollow, from the result's new inFull, the walks the cut read in full, which counts and runs take as inFull to read exactly those walks. Each hollow walk and each missed name carries a reason, size or unread, and each missed name the hollow haplotypes it covers; loadable is false for every walk missed or dropped after a read and tests a walk with the walks already named, each likely step counted as many times over as a try too large kept. Advice comes from the missed walks alone, so a name and true advise alike, and says to show fewer haplotypes, never to use a smaller region, where the region that would fit is under MIN_REGION_BP, 1 kb. The option missed is now onMissed; hollowKeyText, hollowHoverText and hollowDetailsTitleText take loadable and the reason; askedForText takes the reason; a walk whose detail could not be read has its own sentence everywhere a too-large one appears, from sequenceUnreadText and unreadErrorText, and the figure preset's UnabridgedMissedError says so, with that error as its cause and the advice's zoomHelps ([8f0f287](https://github.com/GMOD/gfa-tabix-js/commit/8f0f2879750d1a74fee00f9ced196e62969507df))

## [10.3.0](https://github.com/GMOD/gfa-tabix-js/compare/v10.2.0...v10.3.0) (2026-12-05)

### Other Changes

- Format with the oxfmt config the GMOD graph repos share: oxfmt 0.81.0, prose wrapped at 80, imports sorted with scripts left as written ([ef3900b](https://github.com/GMOD/gfa-tabix-js/commit/ef3900b0277d13fd4c74fc9edd365af10bb76dab))
- Release notes from git-cliff, as bandage-core writes them: pnpm version prepends the version's CHANGELOG.md section, which the GitHub release carries in place of GitHub's generated notes. CHANGELOG.md is filled in for every earlier tag, and commits that touch only agent-docs are left out ([735afd0](https://github.com/GMOD/gfa-tabix-js/commit/735afd00d57a8fac86b55388379076e7d9cd1d19))
- Drop the Unreleased section from CHANGELOG.md, which pnpm version would leave under each new release's section ([4edd977](https://github.com/GMOD/gfa-tabix-js/commit/4edd9774de1d2fdc3f63eb2c5345248205e92b80))
- A cut takes unabridged, the abridged walks to read in full as a spec states them: true, false, a list of PanSN prefixes, or "auto", which reads every one where the cut keeps to its budgets and cuts again with none where it does not, so no reader tries twice on its own. abridgedText says a walk's bp are not read yet, and loadInFullText words the action that reads one ([3ab9f3e](https://github.com/GMOD/gfa-tabix-js/commit/3ab9f3e87269ae7d931d82c09e9e423d74e5f5e2))
- Export the Unabridged type ([68b4130](https://github.com/GMOD/gfa-tabix-js/commit/68b4130d7cc9e4caf2cb11039ecec38154c19b23))
- Unabridged auto reads no detail record where the steps its abridged rows state, with those the cut surely keeps, pass the step budget, in the window's tiles or a tile fetched to attach, and a cut too large before it reads one throws without cutting again unless its own budgets are larger than the browser's. A cut's result says whether unabridged had it read every abridged walk in full, which counts mirror by expand, and unabridged and expand take a readonly list ([3626ea5](https://github.com/GMOD/gfa-tabix-js/commit/3626ea5c352dce668bebc8c0159ed8f79ead28f7))
- A walk file keeps the compressed bytes of each unit it reads, in a @gmod/shared-read-cache on its WalkContainer, so a second cut of a window, a cut of one beside it and the second cut of unabridged auto fetch the units they lack alone, those that touch still by one range request. Cuts running at once share a unit's read, a cut that aborts rejects alone, and the request stops once every cut waiting on it has aborted. maxCacheBytes (64 MiB), cacheIdleTimeoutMs (3 minutes) and cacheBudget, a SharedBudget, bound what is kept, as @gmod/bam names them, and clearCache drops it. docs/caching.md has the measurements on HPRC files behind the defaults and why the cache holds compressed bytes and not decoded lines or byte ranges. The tests and harness scripts that count a reused reader's reads clear its cache first ([5d28201](https://github.com/GMOD/gfa-tabix-js/commit/5d28201722ab12f525848c693dd45811455c6183))
- Unabridged auto reads in full the windows its stated steps overstated, and no more than its byte budget of detail units before it gives up. Its first try counts a tile the cut draws part of by the share drawn, the tile's own rows with its abridged rows' stated steps, where it counted every abridged row whole: on the HPRC v2.1 MC graph chr6:32,630,000-32,640,000 stated 5.59 M steps against a budget of 4 M and keeps 1.37 M in full, which auto now reads. It reads no detail unit where those it would read are over the byte budget or hold over 8 times the step budget, so a 5 kb window on a pggb chrY satellite, which is likely to keep 2.8 M steps and needs 14.6 MB of detail units, stays abridged. A detail unit that cannot be read or fails its checks has auto cut with none in full, and the caller's abort still rejects ([28c5659](https://github.com/GMOD/gfa-tabix-js/commit/28c565930fcb7f30b2cf5232d698dca0a8bbaac5))

## [10.2.0](https://github.com/GMOD/gfa-tabix-js/compare/v10.1.0...v10.2.0) (2026-11-30)

### Documentation

- Drop the migration docs, move the ADRs to agent-docs/adr, and leave both out of the README ([79af62f](https://github.com/GMOD/gfa-tabix-js/commit/79af62fb78cce03f348eb62a8a15d9e15f244eee))
- Cutting.md becomes api.md, a short API reference of methods, options, returned fields and errors, and the README points at one method table ([8f4621a](https://github.com/GMOD/gfa-tabix-js/commit/8f4621a9cb681a90ad633aa68b9550ef5612675d))
- Reads, counts, runs and structural forms are cut to what a caller looks up, and the forms design notes move to agent-docs ([12f8d41](https://github.com/GMOD/gfa-tabix-js/commit/12f8d4147855d43ea0c0b65b788e27ac39ca0899))
- Section headings name their contents, and the walkBlocks 6.2 test log is removed ([e554029](https://github.com/GMOD/gfa-tabix-js/commit/e554029e7ba3e69e205babecacc774ea0b861b86))
- The README lists the docs as links above the license, in place of the method table ([f623905](https://github.com/GMOD/gfa-tabix-js/commit/f623905befc4e611d6f7cab1bc86cd0db5bf245a))
- The README links to the API reference alone, which covers getGraphForRange and lists the other methods' pages under Going further; fragments, departures and gaps move to cut.md ([247ae62](https://github.com/GMOD/gfa-tabix-js/commit/247ae62b3f87a84ce236453327e85eca5ecc24e0))
- Api.md follows getGraphForRange from the call to its options and tables, with each table column described and an example that walks the steps ([29b04da](https://github.com/GMOD/gfa-tabix-js/commit/29b04da56bda50d798ec5ab15783cc5c60a621e0))
- The README links to the API reference alone and has a See also link to gfa-to-tabix ([e8ba66d](https://github.com/GMOD/gfa-tabix-js/commit/e8ba66d47bbe4c7bbaf9edace4274ffd2a03e3bf))
- The README's quick start says it reads the walk file, and the GFA tabix file section says what that file holds and links to its code sample in place of repeating it ([7a09f2c](https://github.com/GMOD/gfa-tabix-js/commit/7a09f2c647ad03d8ffc5a9f5ef346e6f2aa41230))

### Features

- DepartureBases reads a departure's own bases off a cut's tables, in walk order with reversed steps reverse-complemented, or undefined where the cut cannot state them all, and sameBases holds them to a contig's; scripts/departure-bases.ts runs that rule and its planted shifts over a walk file's region ([9b4ce87](https://github.com/GMOD/gfa-tabix-js/commit/9b4ce874bcd1554affa9f9b035ae77ce8ee5d29b))
- OwnRuns states a window's runs as rows of the cut's departure table, one per run of own sequence between two stretches of a fragment and one per fragment end that rejoins the reference, with where the own sequence starts on the contig; every row over the drawn stretch is a cut row and every cut row with own bp, none missing and both breakpoints inside it is a row, over every fixture window and in scripts/runs-equality.ts ([564a4fa](https://github.com/GMOD/gfa-tabix-js/commit/564a4fa958cf28476a1623bf5ed48f531543737b))

### Other Changes

- The build moves to TypeScript 7.0.2, @gmod/bgzf-filehandle is at 6.8.5, and dev dependencies are at their latest releases past the one-day quarantine: oxlint 1.95.0, oxfmt 0.80.0, tsrs 7.1.0-beta.tsrs5, vitest 5.1.2 and @types/node 26.6.11 ([84b3c8d](https://github.com/GMOD/gfa-tabix-js/commit/84b3c8dd4cd999bc83dd7e8092e9dc7906c02e47))
- 10.2.0 ([c731cce](https://github.com/GMOD/gfa-tabix-js/commit/c731cce557f537bd55005e15e46e6fbbf0431cdd))

## [10.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v10.0.0...v10.1.0) (2026-11-26)

### Documentation

- Runs.md names getRunsForRange alone, leaving fragmentRuns and runDepartures undocumented until the review of the runs API decides what stays public ([cac2292](https://github.com/GMOD/gfa-tabix-js/commit/cac229273c5a4c6079f0769286916bebc26c64ff))
- Runs.md says trimmedBefore and trimmedAfter count the walk row's bp past the fragment, reference steps included, not the haplotype's own sequence off the reference ([0ef8d99](https://github.com/GMOD/gfa-tabix-js/commit/0ef8d9928ceb2d4cb4256b0351690d10a6b4d194))

### Features

- WalkFile.getRunsForRange, a range's walks as runs of reference stretches and the bp between them ([a20ae74](https://github.com/GMOD/gfa-tabix-js/commit/a20ae7438c5b315451b8632fa822e0db8aac3b47))
- GetRunsForRange takes haplotypes and attachBp, the end kind ends becomes nowhere, and runs.md states the runs contract ([2fbedcb](https://github.com/GMOD/gfa-tabix-js/commit/2fbedcb8ac23ffc865622315d9f7258b54d4bb00))

### Other Changes

- 10.1.0 ([74e1312](https://github.com/GMOD/gfa-tabix-js/commit/74e13126d912713ccc69ff37a5839f908973a760))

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

- A walk is read back to front by where it enters and leaves the reference, not by how many bp it walks against it, so a haplotype whose window lies mostly inside an inversion keeps its flanks forward and its form reports the inversion ([7592122](https://github.com/GMOD/gfa-tabix-js/commit/7592122aaee690abecd450ff18da23c8757ac084))
- The abridged-blocks test names the page in gfa-to-tabix that now holds its cases ([84c035c](https://github.com/GMOD/gfa-tabix-js/commit/84c035c8c34e8bdcd1e74e795bb1ba65f0bcc3d3))
- A cut takes a placeholderLimit, the most placeholders it keeps, and refuses a window over it as it builds the piece that takes it over ([17cc915](https://github.com/GMOD/gfa-tabix-js/commit/17cc9155c566cf99f73792a3bee0b64d1b260870))
- The early step refusal counts what a cut builds of its abridged pieces from their blocks rows, so a window they take over the step budget is refused before it is decoded ([dfa723a](https://github.com/GMOD/gfa-tabix-js/commit/dfa723ad63051e91939c82164977c586edfc70e3))
- An expanding cut reads the detail units that touch in the file by one read, where it made a request for each ([6c6710d](https://github.com/GMOD/gfa-tabix-js/commit/6c6710d188c33a35e2aed61027be2c5ff1a94b6d))
- The placeholder and step budget sweeps cut every reference sequence of each fixture and state how many cuts they make and how many hold what they test, so a fixture they stop cutting fails ([97dd589](https://github.com/GMOD/gfa-tabix-js/commit/97dd58918decb25a2312b0c376d26c4c867220aa))
- A cut collects the placeholders it surely keeps only where a placeholderLimit is set, so one with no limit spends nothing on them ([f75442d](https://github.com/GMOD/gfa-tabix-js/commit/f75442d1f5c270846b69673d6543f127b9b56eda))
- 9.2.0 ([e1dd21b](https://github.com/GMOD/gfa-tabix-js/commit/e1dd21b9648ed5995b2382e685291f0e5d758478))

## [9.1.0](https://github.com/GMOD/gfa-tabix-js/compare/v9.0.0...v9.1.0) (2026-11-21)

### Other Changes

- A cut over its step budget is refused right after its tiles are fetched, before any row is decoded, when the steps it surely keeps of the tiles strictly inside the window and its context already pass the budget: each ref and walk row of a kept walk at its nsteps less a walk row's steps off the reference at its ends, abridged rows and departures' own steps not counted, with fitsBp worked out tile by tile from the window's start ([5ed3315](https://github.com/GMOD/gfa-tabix-js/commit/5ed3315747741ad90d51f2749c82ca0b2e210b5c))
- The README's early refusal paragraph is wrapped as oxfmt wraps it ([00b60d0](https://github.com/GMOD/gfa-tabix-js/commit/00b60d08705bcc512b5d6543e313df8805c304bf))
- A cut refused before decoding throws exactly the error its finished cut would but for fitsBp: the early count fires only where the window's tiles, records and unit table show that no earlier refusal can come (a malformed row its count reads, the node limit over the ids the tiles' ref rows and routes name with no detail record or attach fetch to bring more, the byte budget over the blocks units read and every tile its records could fetch to attach, the read budget over the most its rows and pieces can hold), and its fitsBp, worked out from the start of the window's context, is narrower than the window refused ([9bba9cf](https://github.com/GMOD/gfa-tabix-js/commit/9bba9cfcf893e7a12023ec32dd74c7407b797b03))
- RefPath.reach finds the occurrence a stretch reaches by binary search on the node's occurrences in R, which are in order, where it scanned all of them for every choice of a walk row, so a row through a node R passes thousands of times costs a search, not a scan: on pggb chrY's 20,250,624 window reach's own time went from 1.0 s to 0.06 s a cut ([f758534](https://github.com/GMOD/gfa-tabix-js/commit/f758534fdd259b93a81b0df374f6e8b65e33b547))
- An attach fetch finds the tiles a record's own steps lie in from a map of the sequence's tiles by start, made once a cut, where it filtered every unit of the sequence for each record; the tiles still come in file order: on pggb chrY's 20,250,624 window that filter took 0.3 s a cut ([039126b](https://github.com/GMOD/gfa-tabix-js/commit/039126b2d217a7ebfaf92d2052375d353978efc7))
- A cut that fetches tiles for records' own steps finds those records with unattachedRecords, which keys the leave and rejoin pieces of the runs it read and nothing more, and then cuts once, where it ran the whole of walkCut, fragments, departures, links and sort, both before the fetch and after it, joining the read rows into runs both times: pggb chrY's 20,250,624 window went from 6.2 s to 4.1 s a cut under the profiler ([8a6251b](https://github.com/GMOD/gfa-tabix-js/commit/8a6251b4ea0bf0fcf56e4712f6cde582346fd966))
- A cut sorts its departures by each name's rank among the names, the contig position and the leave position, as numbers held beside them, with ties kept in the order given, where its comparator compared the names as strings at every step: on pggb chrY's 20,250,624 window, 524 k departures, the sort went from 0.3 s to 0.06 s a cut ([a2512f3](https://github.com/GMOD/gfa-tabix-js/commit/a2512f31055edfe519d530efbd022f088a32fbb8))
- A cut holds the links its steps walk in a set of number pairs by open addressing, where it held a Set of targets for every source handle, and asks a node's passes and whether it keeps a node through the direct-mapped memos its other step loops use: on the MHC's 200 kb window at chr6:32.5M, 16.1 M steps and 3.0 M departures, the cut went from 17 s to 10.5 s under the profiler ([28b61f2](https://github.com/GMOD/gfa-tabix-js/commit/28b61f27c887107b191404b51ab5e1aae72b2a83))
- The tables list each link once by a set of number pairs and sort the links by numbers that order each node id as its decimal string does, where they built every link's L line as a string, keyed a Map on it and sorted the strings: on the MHC's 200 kb window at chr6:32.5M, 4.1 M links among 2.1 M kept nodes, the tables went from 15 s to 12.5 s under the profiler ([5175b91](https://github.com/GMOD/gfa-tabix-js/commit/5175b91d2b05e2439579c1a86930ef5c92b01fd2))
- A cut mints a placeholder's id from maps keyed by the walk's name, the run's start and its end, where it built the run's name as a string for every placeholder step and keyed one Map on it: on the MHC's 200 kb window at chr6:32.5M, 2.0 M placeholders, minting went from 0.8 s to 0.13 s a cut ([84bd551](https://github.com/GMOD/gfa-tabix-js/commit/84bd55160ce78cdfe6970e7e815caa45a51fb307))
- The README says a file malformed beyond what the early refusal rules out may be refused as too large before its fault is found, which a window narrow enough to cut then reports ([0d30644](https://github.com/GMOD/gfa-tabix-js/commit/0d3064476ea8d724d27d383039028a35e8aa8062))
- Tests in the suite pin what the superlinear-cut commits kept the same: RefPath.reach finds what a scan of every occurrence finds; the tables list each link once in the order its L line sorts as a string, for ids that sort otherwise as numbers, negatives, 10-digit ids and ids just below 1e12, among tens of thousands of links with repeats and handles alike in their low 32 bits; walkCut lists each link once in the order first walked and sorts departures by name strings with ties in the order given; and unattachedRecords finds, record for record, what the cut before an attach fetch found, over every window of four fixtures with attach fetches ([09baeac](https://github.com/GMOD/gfa-tabix-js/commit/09baeac52292664736c84ce4906a55290755b0e7))
- 9.1.0 ([9983c3f](https://github.com/GMOD/gfa-tabix-js/commit/9983c3f7e79d5d0ac21e4e8ebe52921da42d703e))

## [9.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v8.0.2...v9.0.0) (2026-11-21)

### Other Changes

- A test has 30 s, where vitest's default 5 s failed three every-window tests of walkReader on a slow CI runner: they took 4 to 4.98 s on the run before, with nothing of theirs changed ([eba8731](https://github.com/GMOD/gfa-tabix-js/commit/eba8731c99c2c078121fc4e645eb6f14e80a5d66))
- A change is a deletion only where it runs 0 bp of the haplotype's own and an insertion only where it leaves out 0 bp of the reference, and anything else is a replacement at any size ratio with both sizes in its tag: a mark's two sides sum its departures that change length, so a SNP joined to a deletion leaves it a deletion and C4's common change reads del 6.37kb; no 50 bp side or 5% ratio names a change, lopsided, lopsidedKind and LOPSIDED_RATIO are gone, and shifts pair the same losses and gains as before ([f4ce59b](https://github.com/GMOD/gfa-tabix-js/commit/f4ce59b103415cfc104d21ce74027ff3fb657ac6))
- The row-label table says what MHC's repl 86.6kb->1bp joins: an 86,048 bp deletion whose 1 bp of the haplotype's own comes from the small indels the join chains to it, 52 to 54 departures in the 26 carriers, not one 1 bp insertion ([964d4da](https://github.com/GMOD/gfa-tabix-js/commit/964d4da048ee6bb62184409a05e9327bcf85d17c))
- A mark is made only of the departures that change R's length, walk it against it or walk it again, states its two sides as refLength and altLength, and keys its state on its kind as well as its size, so a SNP beside C4's deletion no longer widens it to 6,461 bp, the 4 haplotypes at chr22:37,509,713 that walk 1 bp in place of 120 are no longer named del 119bp with the 206 that leave out 119, a shift reads shift 32.7kb->32.7kb, a shift pairs only a deletion with an insertion or duplication, and formContradictions reports a member whose change is named other than its state's ([6abc2a1](https://github.com/GMOD/gfa-tabix-js/commit/6abc2a169694e8584a57fdf624555f0a55b730cf))
- A departure under 50 bp on both sides joins only another such, so CYP2D6's 13.7 kb gain reads ins 13.7kb rather than repl 1bp->13.7kb while large departures that overlap still join across a small one, as AMY1's dup 113kb->207kb does; no shift is named any more, a deletion and an insertion elsewhere staying two changes, with shiftedBp, pairShifts, onlyShifts and the s state keys gone; a duplication gives both its sides where it leaves R out; formTag names the changes that tell apart two forms that would read alike, so C4's two del 32.7kb +1 rows read del 32.7kb, del 6.37kb and del 32.7kb, repl 6.32kb->32.7kb; and formContradictions joins as structuralForms does and takes changeKind from it ([98e9f63](https://github.com/GMOD/gfa-tabix-js/commit/98e9f6396474ff0d58f657800b6e2321bc216112))
- A row label names every change as large as the form's largest as printed, one drawn over R before one at a point, sizing a replacement or duplication by its larger side, so C4's 95 read del 32.7kb, ins 32.7kb where the label had named only the insertion the row draws as a hairline, and describeForm lists changes in the same order ([5f465fa](https://github.com/GMOD/gfa-tabix-js/commit/5f465fab411bda86d9fb86a16999d0904d91b5c6))

## [8.0.2](https://github.com/GMOD/gfa-tabix-js/compare/v8.0.1...v8.0.2) (2026-11-21)

### Other Changes

- A cut of every haplotype takes under half the time, with the same tables: walkCut's loops over a walk's steps are functions of their own, which V8 keeps compiled where the one long function fell out of compiled code at the end of each inner loop; links, kept nodes, node indexes and off-reference placements ask a memo before a Map or Set; steps that follow the reference make no object; a unit's rows are checked in one pass; runs along the reference decode from typed columns; and a cut's gaps are computed when read ([98cb1ff](https://github.com/GMOD/gfa-tabix-js/commit/98cb1ff9de5cd79fab8c3fd80484f8c7c0c199a1))
- A cut's memos are tested on nodes whose ids share a slot: ids 65,536 apart are kept, linked, indexed and placed each as itself, which the fixtures' small ids never asked ([3c324d0](https://github.com/GMOD/gfa-tabix-js/commit/3c324d08d619a63ad055296b469d48d2bf3d0f07))
- Release-check skips a window no tile of the sequence overlaps and says so: its windows are chr22 coordinates, and on a shorter contig it threw reading the first of no tiles ([419896c](https://github.com/GMOD/gfa-tabix-js/commit/419896ca20857d20dcaa4e1877dbdc9511aadacc))
- A #reference, #haplotype or #hole line that carries a tag is tested to read as the line without it: no test held a tagged #hole line ([e0572f8](https://github.com/GMOD/gfa-tabix-js/commit/e0572f86bcb0554efbf58d86d65ed12ef6699726))
- A table whose entries leave a gap, overlap or are out of file order is refused: the entries cover the bytes from the end of the table before, or of the header unit, to the table's own offset, and a table that left out a unit's entry read as a sequence without that unit, so a window over it drew nothing and said nothing ([0c2b7e0](https://github.com/GMOD/gfa-tabix-js/commit/0c2b7e0579663a43ac84304f30a5f688f7dba2ef))
- The README says a table whose entries leave bytes out is refused ([ece3cbd](https://github.com/GMOD/gfa-tabix-js/commit/ece3cbdcd0738360ecd414bcf4cfc9f1935a477a))

## [8.0.1](https://github.com/GMOD/gfa-tabix-js/compare/v8.0.0...v8.0.1) (2026-11-20)

### Other Changes

- A window inside a hole in the reference returns the departures a piece makes across it: the drawn stretch is the window and its context widened to the reference nodes on it, as walk format 8's Reading a window says, so with no node under the window it was empty and a jump inside one piece came back nowhere while the same jump as a record came back ([7b1c525](https://github.com/GMOD/gfa-tabix-js/commit/7b1c525afab105d1a823d98b540aba857b969b77))
- The drawn stretch holds the window and its context ([d85d1fc](https://github.com/GMOD/gfa-tabix-js/commit/d85d1fc857a6cb8fa2e71d04a40ca69239f2d40b))
- WalkCut's description: the drawn stretch holds the window and its context ([e53cdca](https://github.com/GMOD/gfa-tabix-js/commit/e53cdcae739f8ca56106eb82d04292a647947cde))
- Where a cut places a node the reference passes more than once when several passes or none are over the window ([f897aeb](https://github.com/GMOD/gfa-tabix-js/commit/f897aeb2ad304a04e074b4f5bac5a28d32b12daf))
- Formatting ([aada440](https://github.com/GMOD/gfa-tabix-js/commit/aada44057d43167210c1731a2b212f90c28a1892))
- Links 'between' lists the reference's link from one tile to the next when a cut's keep leaves the reference out, and an abridged piece's step from one ref row to the next where one block runs over both: the ref rows' piece ends join like the walk rows', and a blocks row links across the rows its blocks cover, as a walk row's stretch along R does ([6e5c0d3](https://github.com/GMOD/gfa-tabix-js/commit/6e5c0d3b1c27bbac06c1bd8ad611856a01e7c8a8))

## [8.0.0](https://github.com/GMOD/gfa-tabix-js/compare/v7.0.0...v8.0.0) (2026-11-20)

### Other Changes

- A cut with links 'between' lists the links other walks take between its nodes: the ref rows', the routes', a walk row's steps along R across two ref rows, a blocks row's jumps from block to block, and the joins between consecutive pieces of a line, in every tile it reads, where both ends are among its nodes. graph-walks 7 listed only the kept walks' links, so a cut of a few haplotypes drew KIV-2's copies as a straight run; on HPRC's KIV-2 window it now lists the 8,938 links counts find between its nodes, at about 70 ms over a walked cut. links is 'walked' (the default, 7's true), 'between' or 'none' (7's false), and a sweep over every fixture holds each listed link to the GFA, each counted one between the cut's nodes to the list, and each walked one to it ([c62de50](https://github.com/GMOD/gfa-tabix-js/commit/c62de50afd6b870a4113fe6eb53ef375a3c0edde))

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
- 7.0.0 ([402ce92](https://github.com/GMOD/gfa-tabix-js/commit/402ce92e2acedd364e30ffb53533089c9dd00901))
- A cut copies each departure record before giving it steps, and a row short of its fixed columns is a WalkRowError ([16b4f72](https://github.com/GMOD/gfa-tabix-js/commit/16b4f7249f9b3ff83823e8e7b688e2323322dbcc))
- A node off the reference lies at a step the cut returns, so an abridged file cuts as the file built without abridging ([031ab8f](https://github.com/GMOD/gfa-tabix-js/commit/031ab8fc89115f9186fcf3003089a78a8f19c850))
- A departure's break follows from the steps a cut returns, so an abridged file states the break its unabridged twin does ([d20d416](https://github.com/GMOD/gfa-tabix-js/commit/d20d416c47d51780f9bf8c465216dbe3f2ee3eac))
- A cut's tables state where each step lies on the reference, at the pass its row names ([f4ee6e3](https://github.com/GMOD/gfa-tabix-js/commit/f4ee6e3e9351ae95fa569379d2eba9510d2559ec))
- Fixtures as gfa-to-tabix 5.0.0 writes them, with graph:Z: and leftout:i: ([8d71757](https://github.com/GMOD/gfa-tabix-js/commit/8d71757c4ed6520fd59a015697e6c639741e1556))
- Reader.header() returns the graph a walk file names and how many lines it leaves out ([24f095d](https://github.com/GMOD/gfa-tabix-js/commit/24f095d48838e93edba311e3f003c015a5973b23))
- Fixtures gapnan.R and secondline.R, each with its twin built with --abridge-steps 0 --abridge-bytes 0 ([0d38fc8](https://github.com/GMOD/gfa-tabix-js/commit/0d38fc812bf7a6493d8c4999f0a18ac7c313626d))
- The twin test holds gapnan.R to its twin but for a NaN breakpoint beside an unbuilt abridged piece, which a test of its own states ([e713710](https://github.com/GMOD/gfa-tabix-js/commit/e7137107ea844f7f019027f4b9bd1d3ec1ac8c24))
- A test places a departure's steps that lead to its rejoin at the offset its walk has them, past the sequence its record is missing ([5fcdd68](https://github.com/GMOD/gfa-tabix-js/commit/5fcdd68bc8a18a1462bb5343777e512a99b2b64b))
- The README states the twin claim's scope and its two exceptions, that fragments come in no stated order, and that a node's place moves with the window and the walks kept ([0d85db1](https://github.com/GMOD/gfa-tabix-js/commit/0d85db17e680d5f2ce48cd0e6a18b981a5c27007))
- The README names the format 8 HPRC release 2.1 walk files jbrowse.org hosts, for GRCh38 and CHM13 ([2e30e0f](https://github.com/GMOD/gfa-tabix-js/commit/2e30e0fd41699e0b24a1cbf367b01c0f226a7b54))
- The twin test lets an abridged cut's unread breakpoint be NaN only beside a piece the cut did not build, one ending where the segment starts or starting where it ends ([af3818f](https://github.com/GMOD/gfa-tabix-js/commit/af3818f572efe58a6c46fc5b908cec4a36789c78))
- A cut's tables carry the walk file's revisited count, so a reader of them knows whether a run off the reference can be a copy of reference sequence ([c6457d3](https://github.com/GMOD/gfa-tabix-js/commit/c6457d3b281233c0dac24226e39f3ad27492b64b))
- CUT_PRESETS names the options a browser track and a static figure cut a window with, the same context, containment and attach limit in both, so one region draws one graph in every reader ([aa4c89a](https://github.com/GMOD/gfa-tabix-js/commit/aa4c89ad0cfee22a3f7ff33bee82778d36a79ab9))
- AbridgedWalks(tables) counts each walk's steps and bp a cut did not load, and abridgedText says them in words ([4b14ee3](https://github.com/GMOD/gfa-tabix-js/commit/4b14ee334e0b4ac9a1d9337a596db41facf2f345))
- GraphTables.revisited is listed in Changes in 7 as the one required addition a host building its own tables passes, NaN where it states none, and its comment reads as the README does ([f44c213](https://github.com/GMOD/gfa-tabix-js/commit/f44c213b634719100e78a9e2f07e767bef41545a))
- Graph.tables reads each fragment's refStarts step for step, NaN where a host's fragment states none or fewer than its ids ([bcd4fe4](https://github.com/GMOD/gfa-tabix-js/commit/bcd4fe489a2717c5740b453ef551284d97ff7957))
- AbridgedWalks lists a walk by the bp of its runs off the reference the cut did not load, and abridgedText says only that, so a walk the cut draws exactly is not listed ([364ccb0](https://github.com/GMOD/gfa-tabix-js/commit/364ccb0262647dec301e16bacc75582990ee89fc))
- Reader.header() has a graph and a leftout key only where the walk file states them, as the README says ([8fd27e8](https://github.com/GMOD/gfa-tabix-js/commit/8fd27e84c6a3cc7f6e8ae173268fb023cd8ecd9b))
- Tests hold a step's pass off the window, a placeholder step off the reference, and graph as the tag of that name alone ([8df8f81](https://github.com/GMOD/gfa-tabix-js/commit/8df8f819678e902386dfc64763fe7264e02c38c7))
- CUT_PRESETS, each preset and WALK_BUDGETS are frozen, and the preset test that the table pinned is gone ([778d260](https://github.com/GMOD/gfa-tabix-js/commit/778d26034461df1043b8d8a8b38cbca4e32f5ca5))
- The README lists every host in one place, names WalkGraph's revisited argument, and build.sh says the older twins keep the default abridge budgets, which abridge none of their tiles ([96982e7](https://github.com/GMOD/gfa-tabix-js/commit/96982e72fbe06a8259dd45b2596f96813d8c8f69))
- The WALK_BUDGETS test spells the budgets out rather than changing them, now that they are frozen, and the new code is formatted and lint clean ([b7b9349](https://github.com/GMOD/gfa-tabix-js/commit/b7b9349bcbf6f1db8cd0f9635ebbd25db0508500))
- WalkChunk exports the steps of decoding a tile and finds a blocks row's positions in one place, and stepBudgetError and readSteps take any row with its steps, so a second reader of the rows shares them ([378b884](https://github.com/GMOD/gfa-tabix-js/commit/378b884a397275e754d5941bf8d22e067e5c4eb6))
- Reader.counts counts, over a window, how many of the file's haplotypes step each node and link and how often, as it decodes the rows a cut of every walk reads, and states of each count that it is exact or why it may fall short ([638de51](https://github.com/GMOD/gfa-tabix-js/commit/638de5148892c41ef5c4ac3aa1813db5f55c51e6))
- Counts.R and its abridged twin, and tests of distinct haplotypes against passes, steps against the reference, links either way round, the window's haplotypes, unattached and unloaded runs, and the budgets ([5c50b90](https://github.com/GMOD/gfa-tabix-js/commit/5c50b90649109d3f661964a2b44f06386126e257))
- The README documents counts: what they count, what exact and each lower bound mean, and what they cost ([d76aac2](https://github.com/GMOD/gfa-tabix-js/commit/d76aac22d9ff1a0f27695596fcc6bdb080a0ba5c))
- Counts take a piece for a record's own steps only where it holds some, as a cut does, so with expand they read the bytes an expanded cut of every walk reads and no piece that only touches a record ([a927163](https://github.com/GMOD/gfa-tabix-js/commit/a927163dfa539b87f58512576fbe3440d6339532))
- Counts refused by the step budget say so in their own words, what the window's rows hold and what to count instead, and offer no choice of haplotypes and no graph ([13b4f1e](https://github.com/GMOD/gfa-tabix-js/commit/13b4f1eb14d6823ac511ddae7872296a8647e522))
- Twocontigs.R, a haplotype whose two contigs step one node, and contained.R, the review's random graph 11, with tests that the node counts the haplotype once and both steps, and that a contained count with context has the link its cut keeps before the drawn stretch ([1bcf4d9](https://github.com/GMOD/gfa-tabix-js/commit/1bcf4d980b57632c3f3f7b574076d8f9b3f4309d))
- A truth sweep counts each node's and link's haplotypes and passes from every R fixture's GFA and holds reader.counts to them over a grid of windows, both contexts, contained both ways and three expansions: none above, exact only where equal, the reasons where they belong, every once-passed node on the drawn stretch and link between two exact, every node and link of the cut counted, and expanded reads equal to an expanded cut's ([f4703b5](https://github.com/GMOD/gfa-tabix-js/commit/f4703b568e123b9a62cecc0bf4b38353c3e821ea))
- The README's counts call no count a frequency: mask 0 is how many of the graph's haplotypes step it and at least that many otherwise, exactness rests on gfa-to-tabix's claim C27 and check N2, a shown haplotype can be counted where its fragment does not step, reads with expand match a cut's, and a new section says what a consumer may and may not do with the numbers ([8f6d491](https://github.com/GMOD/gfa-tabix-js/commit/8f6d4917054c8e6f5a37c37a4149b9298963b436))
- Counts mark a node or link exact by its passes only in a file whose header states revisited:i:0, of which walk format 8 now promises that a step on a reference node is filed at its pass; a file with revisited nodes, or one that states no revisited, is promised nothing of the kind, so its counts are lower bounds with elsewhere, bar a haplotype count of every haplotype the file holds; the truth sweep holds each of the 57 fixtures to its own header and to the GFA's count of haplotypes, and three files gfa-to-tabix breaks by hand show what a count there reports ([2d43528](https://github.com/GMOD/gfa-tabix-js/commit/2d435287c02892cbfc5923d5e59c830648eec4ca))
- Counts refused by the byte budget say so in their own words: what the read would fetch, a narrower window to count where one fits, a smaller attachBp where the tiles fetched to attach are what is over, and no graph to see or haplotypes to choose; the error's fields stay a cut's ([6ce85e0](https://github.com/GMOD/gfa-tabix-js/commit/6ce85e0c4e06259de43e19ce68c155ab05e5ffc8))
- The README's counts say what walk format 8 promises and for which files: exact counts rest on the format in a file that states revisited:i:0 and are lower bounds in any other, an exact count reads N of the M haplotypes the file holds with M haplotypes.file, a file that states 0 and breaks the rule is for gfa-to-tabix's checkers to refuse, and the sentence that called the rule a guarantee of gfa-to-tabix alone is gone ([a4b0834](https://github.com/GMOD/gfa-tabix-js/commit/a4b0834988cd82c599a7a389f08857e729ef2d07))
- A node on the reference states the strand the reference steps it on: the ref row that places a node gives its handle, which the cut dropped, so a node a haplotype's walk brings in from outside the stretch the cut's reference walk steps had a reference position and no strand, and a host read it as forward; PlacedNode, WalkNode and referenceNodes gain reversed and the tables nodes.reversed, at no read more, with strand.R, whose reference walks two nodes reversed that a haplotype walks back into a cut of the first ([581302a](https://github.com/GMOD/gfa-tabix-js/commit/581302a899eca1f84110f9cb9f5d66021bf65ec3))
- A byte refusal never advises the window it refuses or a wider one: where every tile of a window fits the budget and the tiles fetched to attach take its read over, the span that fits was counted a tile at a time and came out as the tile, 20 bp for a refused 10 bp window; it is now the widest narrower span whose read fits, found by halving, and no zoom where a window of the first base is over; a cut says Zoom in to about 9bp there and counts say Count a window of about 9bp or less ([730e752](https://github.com/GMOD/gfa-tabix-js/commit/730e752bc0c6ea27e0067d7819ed0b6867c585ec))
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
- Tests for the reader rules of walk format 7's spec: the header read touches no tile, a [0, 0) unit is read by no window, a reader that cannot learn the data's length skips the bytes check, an unknown unit kind is skipped, and unknown tags are ignored on any row and header line ([ab8ecd0](https://github.com/GMOD/gfa-tabix-js/commit/ab8ecd0bba8ffaf20d7a480b7ce2f035b242af47))
- Every entry point refuses a directory that does not match its data: units, referenceSequences, sequenceFor, sequenceLength, bytesFor and referenceNodes wait on the header check, as header and cut did ([569c2c8](https://github.com/GMOD/gfa-tabix-js/commit/569c2c80266ebea023564d31b8e9b15ce79c1d5b))
- A unit or table that does not hold what its table or directory says is refused: its #unit line must state its #entry's seq, start, end, kind and name, its text must end in a newline, and each row must be its sequence's and of a kind its unit kind holds ([05b7ddd](https://github.com/GMOD/gfa-tabix-js/commit/05b7ddde8905428d064ece15be7ae4c66ce79485))
- A unit cut partway through a gzip member is refused with a WalkFormatError naming the unit, not Gunzip's bare TypeError ([852948c](https://github.com/GMOD/gfa-tabix-js/commit/852948c41e80236ee1f14de1d6723a94456481eb))
- Tests that fail on the seven reader mutants the 2026-11-06 mutation run left alive, beside the tests for each mutated file ([585a838](https://github.com/GMOD/gfa-tabix-js/commit/585a8384ce10aac2fac4fefee7d04969108e673e))
- The table head check is one comparison, and read and the newline check drop guards no caller reaches: every unit comes from units, which waits on the header check, and no unit is empty ([08d7fa1](https://github.com/GMOD/gfa-tabix-js/commit/08d7fa152abc2cda42c842a440cae2c89524edf5))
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

