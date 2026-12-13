#!/bin/sh
# Run the packaged CLI on Linux, including CPU training on machines without a sandbox-capable kernel.
set -eu
[ "$(uname -s)" = Linux ] || { echo "Run this smoke test on Linux." >&2; exit 2; }
case "${2:-}" in
  '') ;;
  --allow-unavailable-isv) ;;
  *) echo "Usage: sh lang/release/smoke-linux.sh <tarball> [--allow-unavailable-isv]" >&2; exit 2 ;;
esac
[ "$#" -ge 1 ] && [ "$#" -le 2 ] || { echo "Pass a Linux tarball with its .sha256 sidecar." >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd -P)"
lang="$(dirname "$here")"
installer="$here/install.sh"
[ -f "$installer" ] || installer="$lang/../site/public/mycel/install.sh"
archive_dir="$(cd "$(dirname "$1")" && pwd -P)"
archive="$(basename "$1")"
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) echo "Expected Linux x64 or arm64." >&2; exit 2 ;;
esac
case "$archive" in
  mycel-*-linux-"$arch".tar.gz) ;;
  *) echo "Expected a Linux $arch tarball." >&2; exit 2 ;;
esac
hash="$(awk -v name="$archive" '$2 == name {print $1}' "$archive_dir/$archive.sha256")"
[ -n "$hash" ] || { echo "Missing SHA-256 for $archive." >&2; exit 2; }

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' 0
export HOME="$scratch/home" MYCEL_HOME="$scratch/home/.mycel" PLY_REGISTRY="$scratch/registry"
mkdir "$HOME"
MYCEL_BASE_URL="file://$archive_dir" MYCEL_LOCAL_SHA256="$hash" sh "$installer"
export PATH="$MYCEL_HOME/bin:$PATH"
[ "$(command -v myc)" = "$MYCEL_HOME/bin/myc" ]
[ "$(command -v ply)" = "$MYCEL_HOME/bin/ply" ]
[ -x "$MYCEL_HOME/bin/mycel" ]
[ -x "$MYCEL_HOME/bin/mycel-node" ]
[ -f "$MYCEL_HOME/LICENSE.txt" ]
[ -f "$MYCEL_HOME/NODE-LICENSE.txt" ]
[ -f "$MYCEL_HOME/std/fs.myc" ] || [ -f "$MYCEL_HOME/std/fs.olx" ]

example="$lang/examples/tensor/tiny_gpt"
mkdir -p "$scratch/tiny_gpt/src" "$scratch/index"
cp "$example/names.txt" "$scratch/tiny_gpt/"
sed -e 's/^let steps = 600$/let steps = 20/' -e 's/^  for step in 0\.\.=steps {/  for step in 0..steps {/' \
  "$example/src/main.myc" > "$scratch/tiny_gpt/src/main.myc"
grep -qx 'let steps = 20' "$scratch/tiny_gpt/src/main.myc"
grep -Fqx '  for step in 0..steps {' "$scratch/tiny_gpt/src/main.myc"
printf '%s\n' '{"name":"tiny_gpt","version":"0.1.0","main":"src/main.myc"}' > "$scratch/tiny_gpt/ply.json"

# Exercise the actual package index and archive checks without depending on a published tensor version.
tensor="$lang/packages/tensor"
tensor_version="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*$/\1/p' "$tensor/ply.json")"
[ -n "$tensor_version" ]
tar -czf "$scratch/index/tensor.tar.gz" -C "$tensor" ply.json src native
tensor_hash="$(sha256sum "$scratch/index/tensor.tar.gz" | cut -d' ' -f1)"
printf '{"packages":{"tensor":{"versions":{"%s":{"url":"tensor.tar.gz","sha256":"%s"}}}}}\n' \
  "$tensor_version" "$tensor_hash" > "$scratch/index/index.json"
export PLY_PACKAGE_INDEX="$scratch/index/index.json"

cd "$scratch/tiny_gpt"
printf '%s\n' 'print("hello linux")' > hello.myc
hello="$(myc hello.myc)"
[ "$hello" = 'hello linux' ]
ply install tensor --yes
myc run > "$scratch/training.log" || { cat "$scratch/training.log"; exit 1; }
cat "$scratch/training.log"
grep -Eq 'train loss [0-9]+\.[0-9]+  held-out loss [0-9]+\.[0-9]+' "$scratch/training.log"
grep -Eq '^trained 20 steps in [0-9]+\.[0-9]+ seconds$' "$scratch/training.log"
myc env new open --opev
myc env use open
hello="$(myc hello.myc)"
[ "$hello" = 'hello linux' ]
myc env off
if myc env new locked --isv > "$scratch/isv.log" 2>&1; then
  cat "$scratch/isv.log"
  myc env use locked
  hello="$(myc hello.myc)"
  [ "$hello" = 'hello linux' ]
  hello_run="$(myc run hello.myc)"
  [ "$hello_run" = 'hello linux' ]
  myc env off
else
  cat "$scratch/isv.log" >&2
  [ ! -e locked ]
  grep -Eiq 'E0703.*bubblewrap' "$scratch/isv.log"
  [ "${2:-}" = "--allow-unavailable-isv" ] || exit 1
  if myc hello.myc --isv > "$scratch/output" 2> "$scratch/error"; then
    echo "isv unexpectedly ran without a working bubblewrap sandbox." >&2
    exit 1
  fi
  [ ! -s "$scratch/output" ]
  grep -Eiq 'E0703.*bwrap|E0703.*bubblewrap' "$scratch/error"
  echo 'PASS: Linux install, CLI, tensor and 20 training steps; isv refused on this host.'
  exit 0
fi
echo 'PASS: Linux install, CLI, tensor, 20 training steps and bubblewrap isv.'
