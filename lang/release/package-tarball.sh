#!/bin/sh
# Makes dist/mycel-<version>-macos-arm64.tar.gz (what site/public/mycel/install.sh fetches) from dist/mycel (Node SEA)
# and the QuickJS-ng light runtime (staged as mycel + mycel-node via lang/lite/stage.mjs).
# Layout: mycel-<version>/{bin/{mycel,mycel-node,myc,ply},LICENSE.txt,NODE-LICENSE.txt}. Run after package.mjs / verify-package.mjs.
set -eu
cd "$(dirname "$0")"
VERSION="$(node -p "require('../package.json').version")"
ARCHIVE="mycel-$VERSION-macos-arm64.tar.gz"
if [ "${1:-}" = "--list" ]; then
  printf '%s\n' "$ARCHIVE"
  exit 0
fi
LITE="work/lite-macos-arm64"
if [ -f ../node_modules/typescript/bin/tsc ]; then
  node ../node_modules/typescript/bin/tsc -p ../tsconfig.json
fi
node ../lite/build.mjs --out="$LITE"
STAGE="work/tarball/mycel-$VERSION"
rm -rf work/tarball && mkdir -p "$STAGE/bin"
cp dist/mycel "$STAGE/bin/mycel" && chmod 755 "$STAGE/bin/mycel"
ln -s mycel "$STAGE/bin/myc"
ln -s mycel "$STAGE/bin/ply"
node ../lite/stage.mjs "$STAGE/bin" --lite="$LITE"
node check-artifact.mjs "$STAGE/bin/mycel" "$STAGE/bin/mycel-node"
cp LICENSE.txt NODE-LICENSE.txt "$STAGE/"
COPYFILE_DISABLE=1 tar -czf "dist/$ARCHIVE" -C work/tarball "mycel-$VERSION"
node check-artifact.mjs "dist/$ARCHIVE"
shasum -a 256 "dist/$ARCHIVE"
