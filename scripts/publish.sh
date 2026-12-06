#!/usr/bin/env bash
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
# Upload dist/release (made by scripts/mirror.py) as a GitHub release, then check every asset
# by downloading it back and comparing with SHA256SUMS. Usage: scripts/publish.sh OWNER/NAME TAG
set -euo pipefail
sums() { if command -v sha256sum >/dev/null; then sha256sum -c --quiet SHA256SUMS; else shasum -a 256 -c --quiet SHA256SUMS; fi; }
repo=$1 tag=$2 dir=${3:-$(dirname "$0")/../dist/release}
cd "$dir" && sums
id=$(gh api "repos/$repo/releases/tags/$tag" --jq .id 2>/dev/null) || id=""
if [ -z "$id" ]; then
  id=$(gh api "repos/$repo/releases" -f tag_name="$tag" -f name="$tag" -F prerelease=false \
       -f body="${BODY:-Engine and Mozilla model mirror. See SOURCES.txt, NOTICE, manifest.json.}" --jq .id)
fi
have=$(gh api "repos/$repo/releases/$id/assets?per_page=100" --jq '.[].name')
for f in *; do
  grep -qxF "$f" <<<"$have" && { echo "skip $f"; continue; }
  gh api -X POST "https://uploads.github.com/repos/$repo/releases/$id/assets?name=$f" \
     -H "Content-Type: application/octet-stream" --input "$f" --jq '.name + " " + (.size|tostring)'
done
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
gh api "repos/$repo/releases/$id/assets?per_page=100" --jq '.[] | "\(.id) \(.name)"' | while read -r aid name; do
  gh api "repos/$repo/releases/assets/$aid" -H "Accept: application/octet-stream" > "$tmp/$name"
done
(cd "$tmp" && sums) && echo "release $tag: all assets verified"
