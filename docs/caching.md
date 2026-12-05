# Caching

A `WalkFile` keeps the compressed bytes of each unit it reads (a tile, a
`blocks` unit, a departure block or a detail unit) in a
[`@gmod/shared-read-cache`](https://github.com/GMOD/shared-read-cache) held by
the file. A cut gunzips a unit from those bytes each time it reads it.

| Option               | Default | Bounds                                             |
| -------------------- | ------- | -------------------------------------------------- |
| `maxCacheBytes`      | 64 MiB  | The compressed bytes this file keeps               |
| `cacheIdleTimeoutMs` | 3 min   | How long a unit no cut reads is kept; `0` disables |
| `cacheBudget`        | none    | The bytes every file on one `SharedBudget` keeps   |

`clearCache()` drops every unit the file holds.

## Reads a cut shares

- A cut of a window the file has cut before makes no request. A cut of an
  overlapping window fetches the units it lacks, and lacking units whose bytes
  touch in the file still come in one range request
- A cut that tries again, reading fewer walks in full once its reads prove too
  large, reads its tiles and departure blocks once
- Two cuts running at once fetch a unit once. A cut that aborts rejects with its
  own signal's reason, and the request continues for the other cut. The request
  is aborted once every cut waiting on any unit of it has aborted
- A read that fails is not kept, nor a unit whose bytes fail the reader's
  checks, so the next cut reads the unit again

## Measurements

We measured cuts with default options in Node 24 on a local disk, on two files
gfa-to-tabix 5.0 wrote from HPRC graphs: the release 2.1 minigraph-cactus graph
on GRCh38 (1.58 GB) and a pggb graph of chrY (194 MB). Each row is one cut with
an empty cache.

| Cut                                                 | Units | Requests | Compressed | Inflated | Gunzip and split | Whole cut |
| --------------------------------------------------- | ----- | -------- | ---------- | -------- | ---------------- | --------- |
| MC chr6:43,770,000-43,810,000, a gene region        | 4     | 1        | 0.05 MB    | 0.44 MB  | 3 ms             | 0.27 s    |
| MC chr6:32,580,000-32,620,000, HLA class II         | 3     | 2        | 0.52 MB    | 5.6 MB   | 10 ms            | 2.5 s     |
| MC chr6:32,600,000-32,640,000                       | 6     | 3        | 0.89 MB    | 10.0 MB  | 21 ms            | 2.8 s     |
| MC chr6:32,600,000-32,640,000, `unabridged: true`   | 466   | 4        | 3.6 MB     | 66 MB    | 430 ms           | 4.5 s     |
| pggb chrY:26,630,000-26,640,000, a satellite        | 3     | 2        | 2.8 MB     | 22 MB    | 44 ms            | 1.8 s     |
| pggb chrY:26,635,000-26,645,000, `unabridged: true` | 178   | 79       | 123 MB     | 1,158 MB | 2.5 s            | 52 s      |

- The second HLA window is the first moved 20 kb. It shares 3 of its 6 units
  with the first, 0.52 of its 0.89 MB. The gene window moved 20 kb and the
  satellite window moved 5 kb read no unit the window before them had not
- With the cache, a second cut of the gene window, of the second HLA window with
  and without `unabridged`, and of the satellite window made no request, and the
  fourth row fetched its 3.4 MB of detail units alone after the third had run.
  On a local disk the second cut took about as long as the first (0.26 s after
  0.34 s, 3.5 s after 3.8 s), so the cache saves requests and leaves a cut's own
  work as it was
- The last row and the first HLA row threw a `RegionTooLargeError` after their
  reads. `unabridged: 'auto'` reads at most the byte budget, 8 MB, of the 123 MB
  of detail units on the satellite window of the fifth row, the walks with the
  fewest stated steps first. On MC chr6:32,630,000-32,640,000, where every walk
  fits, it reads all 462 detail units, 3.4 MB, and keeps 1.37 M steps
- The 178 units of the last row are every detail unit of the costliest tile of
  the chrY file. The largest is 3.2 MB compressed and 28 MB inflated; the writer
  bounds a detail unit at 3 MB of compressed rows (`abridgebytes` in the header)

## Why compressed bytes, per unit

- **Inflated lines would save little and hold much.** Gunzipping a cut's units
  and splitting them into rows, timed in a separate pass over the units each cut
  read, is 0.4% to 2.4% of a default cut above and 9.5% of the expanded HLA cut.
  The same units inflate 8 to 18 times, so a cache of decoded lines would hold
  66 MB for the expanded HLA cut where the cache of compressed bytes holds 3.6
  MB, and 1.2 GB for the satellite tile
- **A cut asks for whole units.** A unit's offset and length come from the
  file's unit table, so the cache key is exact and a cut fetches the bytes
  `getBytesForRange` and `byteBudget` count.
  [`@gmod/range-cache-filehandle`](https://github.com/GMOD/range-cache-filehandle)
  under the data handle would also keep compressed bytes, but its cache is one
  per module with one limit for every file, so a file could not join a host's
  `SharedBudget`. It also grows a request under 64 KiB to 64 KiB, and its
  `stat()` throws where a server hides `Content-Range`, a case the reader
  accepts
- **Detail units are cached with the tiles and departure blocks.** One is at
  most about 3 MB compressed, so no single entry is a large share of the budget

## Sizing

- The default `maxCacheBytes` is 64 MiB. A cut with the default budgets fetches
  at most 8 MB of tiles and `blocks` units and 2 MB of departure blocks, and
  `unabridged: 'auto'` at most 8 MB of detail units beside them, so 64 MiB holds
  at least 3 cuts at every limit and 18 of the largest measured above (3.6 MB)
- `unabridged: true` can read more than that: the satellite tile above is 123
  MB. A budget below one cut's units keeps the last units of the cut and evicts
  the rest, so the next cut reads them again. A host that reads such tiles in
  full passes a larger `maxCacheBytes`
- A host that opens several walk files passes each the same `cacheBudget`
  ([below](#sharing-a-budget-across-files)). `maxCacheBytes` bounds one file, so
  ten open files on the default can keep 640 MiB between them
- With the 3 minute idle timeout, 64 MiB is a peak reached while cutting and the
  file returns the memory once no cut reads it. A runtime with no `setInterval`,
  as R's V8 has none, runs no idle timeout, and a unit is kept until
  `maxCacheBytes` or `cacheBudget` evicts it
- The cache bounds the compressed bytes it keeps. A cut in progress also holds
  the inflated rows of its units and the graph it builds, which no option here
  bounds

## Sharing a budget across files

```ts
import { SharedBudget } from '@gmod/shared-read-cache'

const cacheBudget = new SharedBudget(1 << 30)
const walks = new WalkFile({ walksUrl, cacheBudget })
```

- The budget evicts the least recently used entry across every member, so the
  file being cut keeps its units while files nobody reads give theirs up
- A member's weight is the bytes it keeps. `@gmod/bam`, `@gmod/cram` and
  `@gmod/tabix` weigh the decompressed bytes they keep and a `WalkFile` the
  compressed bytes it keeps, so one budget of bytes can hold all four
- `maxCacheBytes` still applies to each file on a shared budget

## A filehandle that caches ranges

JBrowse's `openLocation` returns a handle that already caches byte ranges, as
`RemoteFileWithRangeCache` does. Passed as `walksFilehandle`, that handle and
the `WalkFile` each keep a unit's compressed bytes, the `WalkFile` up to
`maxCacheBytes`. A `WalkFile` opened with `walksUrl` or `walksPath` reads
through a plain handle and keeps the one copy.
