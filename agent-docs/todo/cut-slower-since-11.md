---
name: cut-slower-since-11
description: Opening a WalkFile and cutting a 64 kb window takes 13 to 15% longer from 11.0.0 on than in 10.3.0, with unabridged false, on gfa-to-tabix's MC chr22 bench windows
---

# Cuts are 13 to 15% slower since 11.0.0

Measured on 2026-12-13 on lambda (i9-9820X, a steady load near 3 from
other users), 10 of the 40 MC chr22 windows of gfa-to-tabix's comparison
(`docs/comparison/scripts/window-time.mjs`, walk file by gfa-to-tabix 5.3.0),
three runs each, medians in ms, `unabridged: false`, context 0, no budgets:

| tag | from a new reader | reader already open | tables |
| --- | --- | --- | --- |
| v10.3.0 | 266 | 205 | 122 |
| v11.0.0 | 302 | 237 | 121 |
| v14.1.0 | 308 | 236 | 115 |

gfaidx, timed in the same runs, held at 160 to 174 ms throughout. v9.1.0,
v9.2.0, v10.0.0 and v10.2.0 match v10.3.0. The step is in 11.0.0's two
commits, b11b0aa (unabridged chooses per walk) and 8f0f287 (named walks
that do not fit); the chr22 windows read no abridged walk, so the cost is
in choosing, not in reading.

The tables column rose from 54 ms in 9.x to about 120 ms in 10.0.0, but
that is the bench: before 10.0.0 it destructured the cut's lazy `gaps`
getter outside the timer, so walkGaps went untimed.

To reproduce: `lambda:~/work/gfaidx-compare/ab` holds a checkout per tag
(`gw-<tag>`), the 10 windows (`mc22.windows.tsv`), the bench with
`unabridged: false` (`window-time-false.mjs`) and each run's tsv.
