# @gmod/gfa-tabix

@gmod/gfa-tabix reads a region of a pangenome graph from the files
[gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix) writes, as
[@gmod/bam](https://github.com/GMOD/bam-js) reads a region of a BAM file. You
give it a range on a reference, such as `chr6:160,614,798-160,647,758`. It
returns the nodes and links of the graph over that range, and each haplotype's
walk through them.

The package reads two kinds of file, in node and the browser:

- **The walk file** holds nodes and each haplotype's path through them, called a
  walk. It is enough to draw the haplotypes. `WalkFile` reads it
- **The GFA tabix file** holds nodes and links, with no haplotype paths.
  `GfaTabixFile` reads it

![A stretch of chromosome 6 zooms out into each genome's route through it, as colored lines through shared pieces of DNA, one detouring through extra DNA and one skipping a part](docs/hero.svg)

## Install

```bash
npm install @gmod/gfa-tabix
```

## Quick start

Open a walk file by URL and read a range:

```ts
import { WalkFile } from '@gmod/gfa-tabix'

const walks = new WalkFile({
  walksUrl:
    'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38.walks.gz',
})
const { tables } = await walks.getGraphForRange(
  'chr6',
  160_614_797,
  160_647_758,
  { haplotypes: ['HG00097', 'HG00133'] },
)
```

- `tables` holds the reference over the range, each haplotype's walk through it,
  and the nodes and links they visit, as typed arrays
- A URL is read by range requests in node and the browser
- `walksPath` reads a local file
- The reader also needs the walk file's directory, which is the walk file's name
  plus `.idx`
- Coordinates are 0-based half-open, as in BED, so the samtools-style region
  `chr6:160,614,798-160,647,758` is `160_614_797, 160_647_758`
- `gfa-to-tabix --walks` writes the walk file, `<prefix>.<sample>.walks.gz`, and
  its directory

## Simplify the graph

A read returns every difference between the haplotypes, down to single letters,
so a small region can have thousands of nodes.
[@jbrowse/graph-fold](https://github.com/GMOD/graph-fold) merges each difference
smaller than a threshold into the reference and keeps the large ones, the
structural variants. With a threshold of 1 kb, it reduces the region above from
about 15,000 nodes to 13.

![Before: three people's DNA drawn along a reference genome, covered in tiny bumps wherever they differ. After: straight lines with only a deletion, an insertion and an inversion left](https://raw.githubusercontent.com/GMOD/graph-fold/main/docs/hero.svg)

```bash
npm install @jbrowse/graph-fold
```

Pass it the `tables` of a read:

```ts
import { foldGraph } from '@jbrowse/graph-fold'

const { nodes, walks: paths, revisited } = tables
const fold = foldGraph(
  nodes.names.map((name, i) => ({
    name,
    sequenceLength: nodes.lengths[i],
    lengthOnly: nodes.placeholders?.[i] === 1,
  })),
  paths.names.map((name, w) => ({
    name,
    sequence: Array.from(
      paths.steps.subarray(paths.offsets[w], paths.offsets[w + 1]),
      (node, k) =>
        `${paths.reversed[paths.offsets[w] + k] ? '-' : ''}${nodes.names[node]}`,
    ),
  })),
  { threshold: 1000, referenceRevisits: revisited },
)
```

- `fold.nodes` and `fold.tracks` are the simplified graph and each distinct walk
  through it
- `fold.branches` lists the differences kept, each with its size and the number
  of haplotypes that have it
- Over megabases, [read runs for a fold](docs/runs.md#runs-for-a-fold) instead,
  which takes less time and memory

## Large regions

A read throws a `RegionTooLargeError` where the range is over its budgets. The
error's `fitsBp` is about how wide a range would fit.

Some haplotypes have long extra sequence, such as the KIV-2 repeat array in the
range above. The file stores those stretches apart from the rest, and their
walks are called abridged walks.

- By default a read returns as many of those haplotypes in full as fit its
  budgets
- A read returns the other haplotypes with the length of each stretch and
  without its nodes

```ts
const { tables, abridged } = await walks.getGraphForRange('chr6', start, end, {
  unabridged: ['HG00097'],
})
```

- `unabridged` lists the haplotypes to read in full first
- `abridged.walks` in the result lists each abridged walk with a `status`
- The status is `'full'` for a walk read in full. For a walk returned with
  lengths alone it is `'loadable'`, `'crowded'`, `'tooLarge'` or `'failed'`
- [Large genomic regions and abridged walks](docs/reads.md) has the limits and
  the other values of `unabridged`

## Docs

The [API reference](docs/api.md) has every option and the columns of `tables`.
It also covers `GfaTabixFile`, and its
[Going further](docs/api.md#going-further) table lists the other calls, such as
counts of haplotypes per node.

## License

MIT
