#!/bin/bash
# Prepend the new version's CHANGELOG.md section during `pnpm version`, so the
# tagged commit carries the notes publish.yml turns into the GitHub release.
set -euo pipefail
version=$(node -p "require('./package.json').version")
git-cliff --tag "v$version" --unreleased --prepend CHANGELOG.md
git add CHANGELOG.md
