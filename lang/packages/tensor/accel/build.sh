#!/bin/sh
# Build both Darwin slices from either Mac architecture. No node-gyp or downloads.
set -eu
cd "$(dirname "$0")"
case "$(uname -s)" in Darwin) ;; *) echo "Accelerate prebuilds require macOS" >&2; exit 1 ;; esac
node_include=${NODE_INCLUDE_DIR:-$(node -p 'require("node:path").resolve(require("node:fs").realpathSync(process.execPath), "../../include/node")')}
test -f "$node_include/node_api.h" || { echo "Set NODE_INCLUDE_DIR to the directory containing node_api.h" >&2; exit 1; }
sdk=$(xcrun --sdk macosx --show-sdk-path)
for platform in darwin-arm64 darwin-x64; do
    cpu=arm64
    if [ "$platform" = darwin-x64 ]; then cpu=x86_64; fi
    dest=../prebuilds/$platform
    mkdir -p "$dest"
    xcrun --sdk macosx clang -std=c11 -O3 -ffp-contract=off -Wall -Wextra -Werror -Wno-deprecated-declarations \
        -arch "$cpu" -isysroot "$sdk" -mmacosx-version-min=11.0 -DNAPI_VERSION=6 \
        -I "$node_include" -fvisibility=hidden -bundle -Wl,-undefined,dynamic_lookup \
        -Wl,-adhoc_codesign -framework Accelerate tensor_accel.c -o "$dest/tensor_accel.node"
    chmod 644 "$dest/tensor_accel.node"
done
node <<'JS'
const fs = require("node:fs");
const crypto = require("node:crypto");
const manifest = JSON.parse(fs.readFileSync("../ply.json", "utf8"));
manifest.prebuilds = Object.fromEntries(["darwin-arm64", "darwin-x64"].map((platform) => {
  const sha256 = crypto.createHash("sha256").update(fs.readFileSync(`../prebuilds/${platform}/tensor_accel.node`)).digest("hex");
  return [platform, { sha256 }];
}));
fs.writeFileSync("../ply.json", JSON.stringify(manifest, null, 2) + "\n");
JS
