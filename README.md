# @gmod/gfa-tabix

@gmod/gfa-tabix reads a region of a pangenome graph from the files
[gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix) writes, as @gmod/bam reads
a region of a BAM file. You give it a range on a reference, such as
`chr6:160,614,798-160,647,758`. It returns the nodes and links of the graph over
that range, and each haplotype's walk through them.

The package reads two kinds of file, in node and the browser:

- **The walk file** has the nodes and each haplotype's path through them, called
  a walk. `WalkFile` reads it, and it is the one to use for drawing haplotypes
- **The GFA tabix file** has the nodes and links, with no haplotype paths.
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
const { tables, refName } = await walks.getGraphForRange(
  'chr6',
  160_614_797,
  160_647_758,
  { haplotypes: ['HG00097', 'HG00133'], contained: true },
)
```

- `tables` has the nodes and links of the region and the walks through them, the
  reference's first, as typed arrays. A haplotype has a walk for each contig, or
  piece of a contig, in the region
- `contained: true` splits a walk where it goes on to reference outside the
  region, which [simplifying the graph](#simplify-the-graph) needs
- Coordinates are 0-based half-open, as in BED
- `walksPath` opens a local file in place of a URL
- To make a walk file from your own graph, run
  `gfa-to-tabix graph.gfa --walks --refs GRCh38`, with the name of your
  reference sample. It also writes an `.idx` file, which `WalkFile` looks for
  beside the walk file

## Simplify the graph

A read returns every difference between the haplotypes, down to single letters,
so a small region can have thousands of nodes.
[@jbrowse/graph-fold](https://github.com/GMOD/graph-fold) merges the differences
smaller than a threshold into the reference and keeps the large ones, the
structural variants. With a threshold of 1 kb, it reduces the read above from
about 15,000 nodes to 13.

![Before: three people's DNA drawn along a reference genome, covered in tiny bumps wherever they differ. After: straight lines with only a deletion, an insertion and an inversion left](https://raw.githubusercontent.com/GMOD/graph-fold/main/docs/hero.svg)

```bash
npm install @jbrowse/graph-fold
```

Pass it the `tables` of a read:

```ts
import { fragmentRuns, panSNHaplotypeOrSample } from '@gmod/gfa-tabix'
import { foldGraph } from '@jbrowse/graph-fold'

const { nodes, walks: paths, revisited } = tables
// where each walk goes past its two ends, so that a deletion across the edge of
// the region has its size
const { before, after } = fragmentRuns(tables, refName, []).walks
const fold = foldGraph(
  nodes.names.map((name, i) => ({
    name,
    sequenceLength: nodes.lengths[i],
    // a stretch read as a length, without its nodes: see Large regions
    lengthOnly: nodes.placeholders?.[i] === 1,
  })),
  paths.names.map((name, w) => ({
    name,
    // counts the walks of one haplotype once
    haplotype: panSNHaplotypeOrSample(name),
    indexOfFirstBase: paths.starts[w],
    sequence: Array.from(
      paths.steps.subarray(paths.offsets[w], paths.offsets[w + 1]),
      (node, k) =>
        `${paths.reversed[paths.offsets[w] + k] ? '-' : ''}${nodes.names[node]}`,
    ),
  })),
  { threshold: 1000, referenceRevisits: revisited, ends: { before, after } },
)
```

- `fold.nodes` and `fold.tracks` are the simplified graph and the distinct walks
  through it
- `fold.branches` lists the differences kept, each with its size, its place on
  the reference and the number of haplotypes that have it
- Read a region wider than the variants you look for. An inversion that turns
  outside the region, or a deletion of all of it, is not listed
- A deletion in `fold.branches` can be sequence that the haplotype has close by.
  Check it against the [list of moved copies](docs/api.md#moved-copies)
- `fold.folded` is false where the graph can't be folded, such as one whose
  reference passes a node twice. `fold.reason` then says why, and `branches` is
  empty

## Large regions

A read of too wide a range, or of too many haplotypes, throws a
`RegionTooLargeError`. Its `fitsBp` is about how wide a range would fit.

Some haplotypes have long extra sequence, such as the KIV-2 repeat array in the
region above. A read returns as many of those haplotypes in full as fit its
limits, and returns the others with the length of each extra stretch in place of
its nodes. To choose which are read in full first, name them in `unabridged`:

```ts
const { tables, abridged } = await walks.getGraphForRange('chr6', start, end, {
  unabridged: ['HG00097'],
})
```

The walks with such stretches are called abridged. `abridged.walks` lists them
and whether each was read in full. [Large genomic regions](docs/reads.md) has
the limits and how to change them.

To fold a region of megabases, read it with `getRunsForRange`, which returns
stretches of the reference in place of nodes, and pass them to graph-fold's
`foldRuns`. [Runs for a fold](docs/runs.md#runs-for-a-fold) has the code.

## Docs

The [API reference](docs/api.md) has every option and the columns of `tables`.
It also covers `GfaTabixFile`, and its
[Going further](docs/api.md#going-further) table lists the other calls, such as
counts of haplotypes per node.

## License

MIT
