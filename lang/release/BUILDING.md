# Mycel 0.4.1 alpha release build

Mycel is open source (Apache-2.0 OR MIT, see `lang/LICENSE`); the compiler source
is published as a repository, not inside the packages. The release deliverable is
the `.pkg` and the macOS `.tar.gz`. See [Linux releases](LINUX.md) for the
x64 and arm64 tarball build and [Windows releases](WINDOWS.md) for the ZIP.

Prerequisites: macOS on arm64, Node **24.13.0**, npm/npx, Apple Command Line Tools
(`lipo`, `strip`, `codesign`, `pkgbuild`, `productbuild`, `pkgutil`). Network is
used only at build time for the pinned development tools. No installer runs.

From the repo root:

```sh
node lang/release/build.mjs
node lang/release/verify.mjs
node lang/release/package.mjs
node lang/release/verify-package.mjs
node lang/release/regressions.mjs
sh lang/release/package-tarball.sh
shasum -a 256 lang/release/dist/Mycel-0.4.1-alpha.pkg lang/release/dist/mycel-0.4.1-alpha-macos-arm64.tar.gz
```

`build.mjs` copies only compiler/CLI/std/LSP/bridge sources and manifests into
`work/compiler`, installs the declared pinned development dependencies with
hooks disabled, and compiles there. It never relies on the checkout's development
`node_modules` symlink. `source-manifest.json` and `work/source-manifest.json` record the actual inputs.
A new build updates both manifests. Verify the resulting binary and package
before publishing.
`bundle.mjs` follows relative CommonJS requires, explicitly includes the computed
worker/LSP entries, strips source-map links and embeds all std `.olx`/`.myc` files,
`tools/*.py`, and `bridges/java/Bridge.java`.
Built-ins remain real Node requires; only reads of embedded compiler assets and the
bundled worker filename need adapters. Foreign Python tools extract to a hashed temp
file on use, and `Bridge.java` extracts/compiles to `~/.mycel/cache/bridges/<sha>/` on first use.

The installed universal Node is thinned to arm64; a thin-only Node binary is not
currently supported by this local recipe. Debug symbols are stripped and the two
upstream OpenSSL build-home prefixes are sanitized before compiler injection.
This changes upstream build metadata, not Mycel input. Both bundle and final
Mach-O are independently scanned for home paths and assistant imports. The
artifact test intentionally fails on injected forbidden tokens.

SEA follows Node's documented `--experimental-sea-config` + pinned
`postject@1.0.0-alpha.6` process. No snapshot/code cache, no inherited Node options.
The final executable is ad-hoc signed; the installer is **unsigned**, and neither
is notarized. Intel/x64 binaries are not produced or tested. Only the arm64 slice
is included; the Installer distribution enforces arm64/macOS 13.5+.

`package.mjs` builds the macOS light runtime (`lang/lite/build.mjs`), stages four commands (`mycel` as the QuickJS-ng light runtime, `mycel-node` as the Node SEA, plus `myc` and `ply` wrappers) via `lang/lite/stage.mjs` and four support files, includes the same
LICENSE.txt (the dual licence assembled from `lang/` by `license.mjs`; packaging
refuses a stale copy) in the payload and Installer license screen, and adds welcome
and conclusion resources. `verify-package.mjs` expands it in a temporary directory
and repeats the real binary checks on the payload; it never installs it.

Read `verification-plan.md` before running acceptance. The inherited tour-test
exclusion is not applied: regressions.mjs runs every unchanged compiler test
and any fixture disagreement is reported as a failure. Detailed command/stdout/
stderr receipts go under ignored `work/`; reports summarize the exact results.
No speed or unseen capability claim is made from these synthetic acceptance tests.

After changing `lang/LICENSE*` or `lang/TRADEMARK.md`, run
`node lang/release/license.mjs --write`, then rebuild and reverify.

Reference: https://github.com/nodejs/node/blob/v24.13.0/doc/api/single-executable-applications.md
