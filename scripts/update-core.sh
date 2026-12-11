#!/usr/bin/env bash
# Copies the shared term dictionary and its TypeScript reader from a checkout of igor-markin/tirgum-core
# and writes src/lib/core/core.lock (commit and SHA-256 of each file).
# Usage: scripts/update-core.sh /path/to/tirgum-core
set -euo pipefail
src="${1:?path to a tirgum-core checkout}"
here="$(cd "$(dirname "$0")/.." && pwd)"
dir="$here/src/lib/core"
mkdir -p "$dir"
cp "$src/ts/tirgum-core.ts" "$dir/tirgum-core.ts"
cp "$src/dict/terms.tsv" "$dir/terms.tsv"
{
  echo "# Copied by scripts/update-core.sh from igor-markin/tirgum-core. Do not edit the two files by hand."
  echo "commit $(git -C "$src" rev-parse HEAD)"
  echo "$(sha256sum "$dir/tirgum-core.ts" | cut -d' ' -f1)  src/lib/core/tirgum-core.ts"
  echo "$(sha256sum "$dir/terms.tsv" | cut -d' ' -f1)  src/lib/core/terms.tsv"
} > "$dir/core.lock"
echo "updated from $(git -C "$src" rev-parse --short HEAD)"
