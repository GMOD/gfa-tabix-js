#!/usr/bin/env bash
# Rebuilds the walk-file fixtures from their GFAs with gfa-to-tabix 5.0, in
# walk format 8, and the fixtures of extension/ with that repo's corrupt.py.
# lengths, turn, turnrecord, unread and unreadlong are built with gfa-to-tabix 5.3.0, the
# first to write #length lines.
# Usage: test_data/build.sh <gfa-to-tabix binary> <gfa-to-tabix checkout>
set -euo pipefail
cd "$(dirname "$0")"
B=${1:?the gfa-to-tabix binary}
CHECKOUT=${2:?the gfa-to-tabix checkout}
BROKEN=$CHECKOUT/docs/departures/scripts/broken
CORRUPT=$BROKEN/corrupt.py
build() {
  local name=$1 gfa=$2; shift 2
  "$B" "$gfa" --walks -o "$name.tmp" "$@" > /dev/null 2>&1
  local out
  for out in "$name".tmp.*.walks.gz; do
    local sample=${out#"$name".tmp.}; sample=${sample%.walks.gz}
    mv "$out" "$name.$sample.walks.gz"
    mv "$out.idx" "$name.$sample.walks.gz.idx"
  done
}
build header header.GRCh38.gfa --refs GRCh38 --tile 1000
build maxnode maxnode.GRCh38.gfa --refs GRCh38 --tile 1000
build revisit revisit.GRCh38.gfa --refs GRCh38 --tile 1000
build farpass farpass.GRCh38.gfa --refs GRCh38 --tile 1000
build follow follow.GRCh38.gfa --refs GRCh38 --tile 1000
build rejoin follow.GRCh38.gfa --refs GRCh38 --tile 10000
build records records.GRCh38.gfa --refs GRCh38 --tile 1000
build skip skip.GRCh38.gfa --refs GRCh38 --tile 10
build span span.gfa --refs GRCh38 --tile 20
build attach attach.GRCh38.gfa --refs GRCh38 --tile 20
build unabridged unabridged.R.gfa --refs R --tile 10
build abridged unabridged.R.gfa --refs R --tile 10 --abridge-bytes 1
build interleaved interleaved.R.gfa --refs R --tile 10 --stay 0 --abridge-steps 3
build ownends ownends.R.gfa --refs R --tile 10 --abridge-bytes 1
build dense dense.R.gfa --refs R --tile 10 --abridge-bytes 1
build contigends contigends.R.gfa --refs R --tile 10 --abridge-bytes 1
build hprc-chrM hprc-chrM.GRCh38.gfa --refs GRCh38 --sequences
build ownbases ownbases.R.gfa --refs R --tile 16 --sequences
build ownbasesabridged ownbases.R.gfa --refs R --tile 16 --sequences --abridge-bytes 1
build jumpback jumpback.GRCh38.gfa --refs GRCh38 --tile 20
build loop loop.R.gfa --refs R --tile 10
build ownzero ownzero.R.gfa --refs R --tile 10
build excursion excursion.R.gfa --refs R --tile 64
build hole hole.R.gfa --refs R --tile 16
build holetile hole.R.gfa --refs R --tile 64
build refhole refhole.R.gfa --refs R --tile 64
build abut abut.R.gfa --refs R --tile 20
build copies copies.R.gfa --refs R --tile 1000
build copyends copyends.R.gfa --refs R --tile 1000 --abridge-bytes 1
build zerostep zerostep.R.gfa --refs R --tile 8
build early early.R.gfa --refs R --tile 1000
build twolines twolines.R.gfa --refs R --tile 20
build abredge abredge.R.gfa --refs R --tile 20 --abridge-bytes 1
build drawnedge drawnedge.R.gfa --refs R --tile 10000 --abridge-steps 3
build attachmany attachmany.R.gfa --refs R --tile 10
build blocks blocks.R.gfa --refs R --tile 60 --abridge-bytes 1
build between between.R.gfa --refs R --tile 60 --abridge-bytes 1
build unbuilt unbuilt.R.gfa --refs R --tile 60 --abridge-bytes 1
build hairpin hairpin.R.gfa --refs R --tile 36 --abridge-bytes 1
build revref revref.gfa --refs GRCh38 --abridge-bytes 1
build cover cover.R.gfa --refs R --abridge-bytes 1
build repeat repeat.R.gfa --refs R --tile 65536 --abridge-steps 10
build counts counts.R.gfa --refs R --tile 20
build countsabridged counts.R.gfa --refs R --tile 20 --abridge-steps 4
build twocontigs twocontigs.R.gfa --refs R --tile 20
build contained contained.R.gfa --refs R --tile 40 --abridge-bytes 1
build dip dip.HG002.gfa --refs HG002 --tile 20
build lengths lengths.GRCh38.gfa --refs GRCh38 --tile 10
build turn turn.R.gfa --refs R --tile 65536
build turnrecord turnrecord.R.gfa --refs R --tile 1000
build unread unread.R.gfa --refs R --tile 1000
build unreadlong unreadlong.R.gfa --refs R --tile 1000
for twin in twinmidlineA twinmidlineB twinotherseqA twinotherseqB twinown690 twinown700 pickwrong twopieces twopiecesonetile; do
  build "$twin" "$twin.R.gfa" --refs R --tile 12 --stay 0 --abridge-bytes 1
done
build adv adv.R.gfa --refs R --tile 60 --abridge-bytes 1
build edge edge.R.gfa --refs R --tile 60 --abridge-bytes 1
build farrejoin farrejoin.R.gfa --refs R --tile 10
build strand strand.R.gfa --refs R --tile 1000
build reach reach.R.gfa --refs R --tile 1000
build detailtwice detailtwice.R.gfa --refs R --tile 40 --abridge-bytes 1
build moved moved.R.gfa --refs R --tile 1000
# the list of moved copies beside it (gfa-to-tabix's docs/moved-copies.md), which
# needs bgzip: FAR has 2000-5000 at 10000, and TURN has it in its own place, turned
# round
{
  echo "# graph:Z:$(grep -o 'graph:Z:[0-9a-f]*' moved.R.walks.gz.idx | cut -d: -f3) reference:Z:R"
  printf '#chrom\tstart\tend\tstretch\tcopies\thaplotypes\n'
  printf 'c\t2000\t10000\t2000-5000\t10000-10000 2000-5000\tFAR#1 TURN#1\n'
} | bgzip > moved.R.moved-copies.v1.bed.gz
# The older twins, unabridged and the *whole files without --abridge-steps 0
# --abridge-bytes 0, keep the default abridge budgets, which abridge no tile of
# a graph this small, so each holds every walk as one built with both 0 does
build detailtwicewhole detailtwice.R.gfa --refs R --tile 40
build sortsfirst sortsfirst.R.gfa --refs R --tile 40 --abridge-bytes 1
build sortsfirstwhole sortsfirst.R.gfa --refs R --tile 40
build ownendswhole ownends.R.gfa --refs R --tile 10
build unbuiltwhole unbuilt.R.gfa --refs R --tile 60
build edgewhole edge.R.gfa --refs R --tile 60
build advwhole adv.R.gfa --refs R --tile 60
build gapnan gapnan.R.gfa --refs R --tile 20 --abridge-bytes 1
build gapnanwhole gapnan.R.gfa --refs R --tile 20 --abridge-steps 0 --abridge-bytes 0
build secondline secondline.R.gfa --refs R --tile 20 --abridge-bytes 1
build secondlinewhole secondline.R.gfa --refs R --tile 20 --abridge-steps 0 --abridge-bytes 0
build extension/plain extension/follow.R.gfa --refs R --tile 100 --sequences --abridge-bytes 1
addition() {
  local name=$1; shift
  python3 -I "$CORRUPT" extension/plain.R.walks.gz "extension/$name.R.walks.gz" "$@" > /dev/null
}
addition tags --tag zz:i:1
addition unit-kind $'#unit\tR#0#c\t0\t36\ttable\t.\n' $'#unit\tR#0#c\t0\t36\tfuture\tx\nR#0#c\t0\t36\tfuture\tanything\n#unit\tR#0#c\t0\t36\ttable\t.\n'
addition header-line $'#reference\tR\n' $'#reference\tR\n#future\tx\n'
# events/: walk files of gfa-to-tabix's tests/data/events*.gfa, built with
# gfa-to-tabix 6.3.0, each with the events file `gfa-to-tabix events` writes
# beside it and the rows the checkout's scripts/check-events.py computes
# from the walk file alone, as JSON, which check-events.py also checks the
# events file against
events() {
  local name=$1 gfa=$2; shift 2
  build "events/$name" "events/$gfa" "$@"
  local walks
  for walks in events/"$name".*.walks.gz; do
    "$B" events "$walks" > /dev/null
    python3 -I "$CHECKOUT/scripts/check-events.py" "$walks" "$walks.events.gz" --procs 1 > /dev/null
    python3 -I events/expected.py "$CHECKOUT/scripts/check-events.py" "$walks" > "$walks.events.json"
  done
}
events events events.gfa --refs GRCh38 --tile 10000
events detail events.gfa --refs GRCh38 --tile 10000 --abridge-bytes 1
events size events-size.gfa --refs REF --tile 10000
events sizewhole events-size.gfa --refs REF --tile 1000000
events tworef events-tworef.gfa --refs REF --tile 10000
events misc events-misc.gfa --refs REF --tile 10000
events cover events-cover.gfa --refs REF --tile 10000
events back events-back.gfa --refs REF --tile 10000
events paira events-pair-a.gfa --refs REF --tile 1000000
events pairb events-pair-b.gfa --refs REF --tile 1000000
# planted/: files that checkout's broken.sh breaks by hand, as they are: three
# with a step on a node the reference passes once filed away from its pass,
# entry-dropped, whose table leaves out a unit's entry, and length-disagrees,
# whose directory states a length its table does not
for planted in other-sequence-as-interior other-tile-as-interior other-sequence-as-interior-revisited entry-dropped length-disagrees; do
  cp "$BROKEN/$planted.walks.gz" "$BROKEN/$planted.walks.gz.idx" planted/
done
cp "$BROKEN/far.gfa" "$BROKEN/shared.gfa" planted/
# coarse/: walk files, each with the coarse walk file `gfa-to-tabix coarse`
# writes beside it, all built with gfa-to-tabix 6.8.3. That version leaves
# nRuns:i: out of a coarse file's first line, which its format requires and
# this reader refuses it without, so state-nruns.py adds nRuns:i:0. Rebuild
# these with the first gfa-to-tabix release that states nRuns:i: itself, and
# drop state-nruns.py. steps.R.gfa is make-gfa.py's output
coarse() {
  local name=$1 gfa=$2; shift 2
  build "coarse/$name" "$gfa" --refs R "$@"
  "$B" coarse "coarse/$name.R.walks.gz" > /dev/null 2>&1
  python3 -I coarse/state-nruns.py "coarse/$name.R.walks.gz.coarse.gz" 0
}
python3 -I coarse/make-gfa.py > coarse/steps.R.gfa
coarse steps coarse/steps.R.gfa
coarse moved moved.R.gfa
coarse reach reach.R.gfa
