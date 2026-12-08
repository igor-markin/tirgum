#!/usr/bin/env bash
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
#
# Downloads the model files listed in models/manifest.json into DIR (default .models) for the
# end-to-end tests, and checks each by SHA-256. Files already there and correct are kept.
set -euo pipefail
dir="${1:-.models}"
mkdir -p "$dir"
# shasum works the same on Linux and macOS (macOS sha256sum has no --status)
hash() { shasum -a 256 "$1" | cut -d' ' -f1; }
node -e '
  const m = require("./models/manifest.json");
  // the big Hebrew model (239 MB) is left out: the tests use a stand-in, BIG_DIR serves the real one
  for (const p of m.pairs) if (p.ship && !p.variant) for (const f of p.files) console.log(f.sha256, f.asset, f.url);
' | while read -r sha asset url; do
  if [ -f "$dir/$asset" ] && [ "$(hash "$dir/$asset")" = "$sha" ]; then continue; fi
  curl -sSfL --retry 4 -o "$dir/$asset.part" "$url"
  [ "$(hash "$dir/$asset.part")" = "$sha" ] || { echo "checksum mismatch: $asset" >&2; exit 1; }
  mv "$dir/$asset.part" "$dir/$asset"
done
echo "models in $dir: ok"
