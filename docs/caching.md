# Caching

A `WalkFile` keeps the compressed bytes of each part of the file it reads, so a
second cut of the same or an overlapping window fetches less. This page covers
the three cache options, what the cache saves, and how to size it.

| Term            | Meaning                                                                             |
| --------------- | ----------------------------------------------------------------------------------- |
| Unit            | One gzip-compressed part of the walk file, which the reader fetches whole           |
| Tile            | The unit that holds the reference and the walks over one span of the reference      |
| Departure block | The unit that holds departure records                                               |
| Detail unit     | The unit that holds the detail records of [abridged walks](reads.md#abridged-walks) |
| `blocks` unit   | The unit a cut reads for a tile's abridged walks that it does not read in full      |
| Cut             | One read of a window, by `getGraphForRange` or `getCutForRange`                     |

## Options

The cache is a
[`@gmod/shared-read-cache`](https://github.com/GMOD/shared-read-cache) held by
the file. A cut gunzips a unit from the cached bytes each time it reads the
unit.

| Option               | Default | Bounds                                             |
| -------------------- | ------- | -------------------------------------------------- |
| `maxCacheBytes`      | 64 MiB  | The compressed bytes this file keeps               |
| `cacheIdleTimeoutMs` | 3 min   | How long a unit no cut reads is kept; `0` disables |
| `cacheBudget`        | none    | The bytes every file on one `SharedBudget` keeps   |

`clearCache()` drops every unit the file holds.

## Reads a cut shares

- **A window cut before.** A cut of a window the file has cut before makes no
  request
- **An overlapping window.** The cut fetches the units it lacks. Lacking units
  whose bytes touch in the file still come in one range request
- **A cut that tries again.** A cut that reads fewer walks in full, once its
  reads prove too large, reads its tiles and departure blocks once
- **Two cuts at once.** Two cuts running at once fetch a unit once
  - A cut that aborts rejects with its own signal's reason, and the request
    continues for the other cut
  - The request is aborted once every cut waiting on any unit of it has aborted
- **A failed read.** The cache does not keep a read that fails, or a unit whose
  bytes fail the reader's checks, so the next cut reads the unit again

## Measurements

We measured cuts with default options in Node 24 on a local disk, on two files
gfa-to-tabix 5.0 wrote from HPRC graphs:

- The release 2.1 minigraph-cactus (MC) graph on GRCh38, 1.58 GB
- A pggb graph of chrY, 194 MB

Each row is one cut with an empty cache.

| Cut                                                  | Units | Requests | Compressed | Inflated | Gunzip and split | Whole cut |
| ---------------------------------------------------- | ----- | -------- | ---------- | -------- | ---------------- | --------- |
| MC chr6:43,770,000-43,810,000, a gene region         | 4     | 1        | 0.05 MB    | 0.44 MB  | 3 ms             | 0.27 s    |
| MC chr6:32,580,000-32,620,000, HLA class II          | 3     | 2        | 0.52 MB    | 5.6 MB   | 10 ms            | 2.5 s     |
| MC chr6:32,600,000-32,640,000                        | 6     | 3        | 0.89 MB    | 10.0 MB  | 21 ms            | 2.8 s     |
| MC chr6:32,600,000-32,640,000, `unabridged: 'all'`   | 466   | 4        | 3.6 MB     | 66 MB    | 430 ms           | 4.5 s     |
| pggb chrY:26,630,000-26,640,000, a satellite         | 3     | 2        | 2.8 MB     | 22 MB    | 44 ms            | 1.8 s     |
| pggb chrY:26,635,000-26,645,000, `unabridged: 'all'` | 178   | 79       | 123 MB     | 1,158 MB | 2.5 s            | 52 s      |

### Windows that overlap

- The second HLA window is the first moved 20 kb. It shares 3 of its 6 units
  with the first, which is 0.52 of its 0.89 MB
- The gene window moved 20 kb read no unit that the window before it had not
  read
- The satellite window moved 5 kb read no unit that the window before it had not
  read

### A second cut with the cache

- A second cut of each of these windows made no request:
  - The gene window
  - The second HLA window, with and without `unabridged`
  - The satellite window
- The fourth row fetched its 3.4 MB of detail units alone after the third had
  run
- On a local disk the second cut took about as long as the first: 0.26 s after
  0.34 s, and 3.5 s after 3.8 s
- The cache therefore saves requests, and the rest of a cut's work takes as long
  as before

### Cuts over a limit

- The last row and the first HLA row threw a `RegionTooLargeError` after their
  reads
- On the satellite window of the fifth row, `unabridged: 'auto'` reads at most
  the byte budget, 8 MB, of the 123 MB of detail units. It reads the walks with
  the fewest stated steps first
- On MC chr6:32,630,000-32,640,000, where every walk fits, `unabridged: 'auto'`
  reads all 462 detail units, 3.4 MB, and keeps 1.37 M steps

### The largest units

- The 178 units of the last row are every detail unit of the costliest tile of
  the chrY file
- The largest is 3.2 MB compressed and 28 MB inflated
- The writer bounds a detail unit at 3 MB of compressed rows, which is
  `abridgebytes` in the header

## Why compressed bytes, per unit

### Inflated lines would save little time and hold many more bytes

- We timed gunzipping a cut's units and splitting them into rows in a separate
  pass over the units each cut read
- Gunzipping and splitting is 0.4% to 2.4% of a default cut above, and 9.5% of
  the HLA cut with `unabridged: 'all'`
- The units of those cuts inflate 8 to 18 times
- For the HLA cut with `unabridged: 'all'`, a cache of decoded lines would hold
  66 MB, and the cache of compressed bytes holds 3.6 MB
- For the satellite tile, a cache of decoded lines would hold 1.2 GB

### A cut asks for whole units

- A unit's offset and length come from the file's unit table, so the cache key
  is exact
- A cut fetches the bytes that `getBytesForRange` and `byteBudget` count
- [`@gmod/range-cache-filehandle`](https://github.com/GMOD/range-cache-filehandle)
  under the data handle would also keep compressed bytes. We did not use it for
  three reasons:
  - Its cache is one per module with one limit for every file, so a file could
    not join a host's `SharedBudget`
  - It grows a request under 64 KiB to 64 KiB
  - Its `stat()` throws where a server hides `Content-Range`, a case the reader
    accepts

### Detail units are cached with the tiles and departure blocks

- A detail unit is at most about 3 MB compressed, so no single entry is a large
  share of the budget

## Sizing

- **The default.** `maxCacheBytes` is 64 MiB by default. A cut with the default
  budgets fetches at most:
  - 8 MB of tiles and `blocks` units
  - 2 MB of departure blocks
  - 8 MB of detail units beside them, under `unabridged: 'auto'`
- 64 MiB therefore holds at least 3 cuts at every limit, and 18 of the largest
  cut measured above (3.6 MB)
- **`unabridged: 'all'`.** A cut can read more than the default budgets allow:
  the satellite tile above is 123 MB
  - A budget below one cut's units keeps the last units of the cut and evicts
    the rest, so the next cut reads them again
  - A host that reads such tiles in full passes a larger `maxCacheBytes`
- **Several files.** A host that opens several walk files passes each the same
  `cacheBudget` ([below](#sharing-a-budget-across-files)). `maxCacheBytes`
  bounds one file, so ten open files on the default can keep 640 MiB between
  them
- **The idle timeout.** With the 3 minute idle timeout, 64 MiB is a peak reached
  while cutting, and the file returns the memory once no cut reads it
  - A runtime with no `setInterval`, such as R's V8, runs no idle timeout
  - There a unit is kept until `maxCacheBytes` or `cacheBudget` evicts it
- **Memory outside the cache.** The cache bounds the compressed bytes it keeps.
  A cut in progress also holds the inflated rows of its units and the graph it
  builds, which no option here bounds

## Sharing a budget across files

```ts
import { SharedBudget } from '@gmod/shared-read-cache'

const cacheBudget = new SharedBudget(1 << 30)
const walks = new WalkFile({ walksUrl, cacheBudget })
```

- The budget evicts the least recently used entry across every member, so the
  file being cut keeps its units while files nobody reads give theirs up
- A member's weight is the bytes it keeps:
  - `@gmod/bam`, `@gmod/cram` and `@gmod/tabix` weigh the decompressed bytes
    they keep
  - A `WalkFile` weighs the compressed bytes it keeps
- One budget of bytes can therefore hold all four
- `maxCacheBytes` still applies to each file on a shared budget

## A filehandle that caches ranges

A `WalkFile` opened with `walksUrl` reads its data through
`RemoteFileWithRangeCache` from
[`@gmod/range-cache-filehandle`](https://github.com/GMOD/range-cache-filehandle),
as JBrowse's `openLocation` does.

- The handle merges the reads one call makes that lie within 64 KiB of each
  other into one request, and reads from other calls too
- It says what to check when a request gets no response, such as CORS
- It keeps the byte ranges it fetched, shared by every such handle in the worker
  and bounded by its own limit, 256 MiB, which `setCacheLimit` changes
- So the handle and the `WalkFile` each keep a unit's compressed bytes. The
  `WalkFile` keeps up to `maxCacheBytes`
- To keep one copy, pass a plain generic-filehandle2 `RemoteFile` as
  `walksFilehandle`, with `idxFilehandle`
- A `WalkFile` opened with `walksPath` reads through a plain `LocalFile` and
  keeps the one copy
- The directory, read once in full, is read through a plain `RemoteFile`
