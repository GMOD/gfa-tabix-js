#!/bin/bash
# vcf-gate.sh [tgz]: before a release, gfa-to-tabix's nightly VCF check on this package packed (or on <tgz>): every
# haplotype's call that getFormsForRange gives over the check's windows of the hosted GRCh38 walk file, held to HPRC's
# raw vg-deconstruct VCF and to the check's expected.tsv. It runs on ada, where the walk file and the VCF are, by
# gfa-to-tabix's docs/walks-container/checks/vcf-nightly/gate-ada.sh, taken from origin/main (GFA_TO_TABIX_REF
# overrides) of GFA_TO_TABIX or ~/src/gfa-to-tabix, cloned to a temporary directory where neither is.
# Red on calls a release changes on purpose: read the run's out/rows.tsv.gz on ada, and where every change is meant,
# copy its out/calls.tsv over vcf-nightly/expected.tsv in gfa-to-tabix, push that to main and run this again.
set -euo pipefail
work=$(mktemp -d "${TMPDIR:-/tmp}/vcf-gate.XXXXXX")
trap 'rm -rf "$work"' EXIT
check=docs/walks-container/checks/vcf-nightly
repo=${GFA_TO_TABIX:-$HOME/src/gfa-to-tabix}
if git -C "$repo" rev-parse --git-dir > /dev/null 2>&1; then
  git -C "$repo" fetch -q origin
else
  repo=$work/gfa-to-tabix
  git clone -q https://github.com/GMOD/gfa-to-tabix "$repo"
fi
git -C "$repo" archive "${GFA_TO_TABIX_REF:-origin/main}" "$check" | tar -x -C "$work"
tgz=${1:-}
if [[ -z $tgz ]]; then
  pnpm pack --pack-destination "$work" > /dev/null
  tgz=$(ls "$work"/*.tgz)
fi
bash "$work/$check/gate-ada.sh" --reader "$tgz"
