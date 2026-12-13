#!/bin/sh
# Mycel installer — https://ol1x.xyz/mycel/
#   curl -fsSL https://ol1x.xyz/mycel/install.sh | sh
# Installs mycel, myc (short alias) and ply into ~/.mycel/bin (no sudo) after verifying the download's SHA-256.
# Uninstall: rm -rf ~/.mycel  (and remove the "Mycel" lines from your shell profile)
set -eu

VERSION="0.4.1-alpha"
BASE="${MYCEL_BASE_URL:-https://ol1x.xyz/mycel/download}"
DEST="${MYCEL_HOME:-$HOME/.mycel}"

say() { printf '%s\n' "$*"; }
fail() { printf 'mycel install: %s\n' "$*" >&2; exit 1; }

OS="$(uname -s)"
ARCH="$(uname -m)"
case "$OS/$ARCH" in
  Darwin/arm64)
    TARGET=macos-arm64
    SHA256="c990d8c2c3ca82ba1ac513767410b3f61460ce284f9d96307d75c9eab6a0bc6f"
    ;;
  Darwin/*) fail "this release needs an Apple Silicon Mac (M1 or later)." ;;
  Linux/x86_64)
    TARGET=linux-x64
    SHA256="c86d315d5ae9101470b48061dd7dc43c7cde355be3f788847bbf038f092a4569"
    ;;
  Linux/aarch64|Linux/arm64)
    TARGET=linux-arm64
    SHA256="cf105231bed5a93f5e9acead873915c22fa412ef6fb71f07c9889fb808b5d7f0"
    ;;
  Linux/*) fail "Linux $ARCH is unsupported. Use a 64-bit x86 or ARM system." ;;
  *) fail "unsupported platform $OS/$ARCH. For Windows, use /mycel/install.ps1." ;;
esac
if [ "$OS" = "Linux" ]; then
  LIBC="$(getconf GNU_LIBC_VERSION 2>/dev/null || true)"
  printf '%s\n' "$LIBC" | awk '$1 == "glibc" { split($2, v, "."); if (v[1]+0 > 2 || (v[1]+0 == 2 && v[2]+0 >= 28)) ok=1 } END { exit !ok }' ||
    fail "Linux needs glibc 2.28 or later. musl distributions such as Alpine are unsupported."
  # The local acceptance script supplies a reviewed hash for its explicit file:// archive.
  case "$BASE" in file:///*) SHA256="${MYCEL_LOCAL_SHA256:-$SHA256}" ;; esac
fi
case "$SHA256" in *[!0-9a-f]*) fail "invalid archive SHA-256." ;; esac
[ "${#SHA256}" -eq 64 ] || fail "invalid archive SHA-256."
FILE="mycel-${VERSION}-${TARGET}.tar.gz"

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' 0
say "Downloading Mycel ${VERSION}…"
curl -fsSL "${BASE}/${FILE}" -o "$TMP/$FILE" || fail "download failed (check your connection)."
if [ "$OS" = "Linux" ]; then
  GOT="$(sha256sum "$TMP/$FILE" | cut -d' ' -f1)"
else
  GOT="$(shasum -a 256 "$TMP/$FILE" | cut -d' ' -f1)"
fi
[ "$GOT" = "$SHA256" ] || fail "checksum mismatch (expected $SHA256, got $GOT) — nothing was installed."

tar -xzf "$TMP/$FILE" -C "$TMP"
PAYLOAD="$TMP/mycel-${VERSION}"
"$PAYLOAD/bin/mycel" --version >/dev/null || fail "mycel did not start on $TARGET. Check system requirements."
mkdir -p "$DEST/bin"
cp "$PAYLOAD/bin/mycel" "$DEST/bin/mycel"
if [ -f "$PAYLOAD/bin/mycel-node" ]; then
  cp "$PAYLOAD/bin/mycel-node" "$DEST/bin/mycel-node"
  chmod 755 "$DEST/bin/mycel-node"
fi
cp "$PAYLOAD/LICENSE.txt" "$PAYLOAD/NODE-LICENSE.txt" "$DEST/"
if [ -d "$PAYLOAD/std" ]; then
  mkdir -p "$DEST/std"
  cp -R "$PAYLOAD/std/." "$DEST/std/"
fi
chmod 755 "$DEST/bin/mycel"
ln -sf mycel "$DEST/bin/myc"
ln -sf mycel "$DEST/bin/ply"

LINE="export PATH=\"$DEST/bin:\$PATH\""
case ":$PATH:" in
  *":$DEST/bin:"*) ;;
  *)
    if [ "$OS" = "Darwin" ]; then
      for RC in "$HOME/.zshrc" "$HOME/.bash_profile"; do
        if [ -f "$RC" ] || [ "$RC" = "$HOME/.zshrc" ]; then
          grep -Fqs "$DEST/bin" "$RC" || printf '\n# Mycel\n%s\n' "$LINE" >> "$RC"
        fi
      done
    fi
    ;;
esac

say ""
say "Mycel ${VERSION} is installed in $DEST/bin (mycel, myc and ply)."
say "Run $LINE to use Mycel in this shell, then try:"
say "  echo 'print(\"hi\")' > hello.myc && mycel hello.myc"
say "License: $DEST/LICENSE.txt · Learn: https://ol1x.xyz/mycel/learn/"
