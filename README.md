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

## The GFA tabix file

`GfaTabixFile` reads the GFA tabix file as GFA text, for a viewer that draws the
graph itself. It needs `@gmod/tabix`. The
[API reference](docs/api.md#the-gfa-tabix-file) shows how to use it.

## Moved copies

A graph can have a haplotype skip a stretch of the reference that its own contig
has near by, turned round or a little further on. That is no deletion. The
[list of moved copies](https://github.com/GMOD/gfa-to-tabix/blob/main/docs/moved-copies.md)
beside a walk file names these haplotypes, and `MovedCopiesFile` reads it:

```ts
const list = new MovedCopiesFile({ file: new RemoteFile(url), walks })
const moved = await list.getMovedCopies('chr11')
```

`withoutMovedCopies(haplotypes, moved)` then leaves those haplotypes with no
call there ([Moved copies](docs/api.md#moved-copies)).

## Docs

- [API reference](docs/api.md)
- [Large genomic regions and abridged walks](docs/reads.md)
- [Cut objects](docs/cut.md)
- [Runs](docs/runs.md)
- [Runs over a whole chromosome](docs/lines.md)
- [Counts](docs/counts.md)
- [Structural forms](docs/structural-forms.md)
- [Caching](docs/caching.md)

## See also

- [gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix), which writes the files
  this package reads

## License

MIT
