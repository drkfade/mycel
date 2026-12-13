#!/bin/sh
# Regenerates node-path.js from Node's lib/path.js (pinned v24.13.0): header + licence, then our prologue
# (prologue.js: primordials/constants/validators/isWindows replacements), then the unchanged body from line 64.
set -e
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
curl -sSL -o "$tmp/path.js" https://raw.githubusercontent.com/nodejs/node/v24.13.0/lib/path.js
{ sed -n 1,3p "$here/node-path.js"; sed -n 1,21p "$tmp/path.js"; cat "$here/prologue.js"; sed -n '64,$p' "$tmp/path.js"; } > "$tmp/out.js"
mv "$tmp/out.js" "$here/node-path.js"; rm -rf "$tmp"
