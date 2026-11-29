# Linux releases

The standalone Linux binaries target x64 (`x86_64`) and arm64 (`aarch64`).
They follow the [official Node 24 build baseline](https://github.com/nodejs/node/blob/v24.13.0/BUILDING.md)
of Linux kernel 4.18+, glibc 2.28+, and libstdc++ with `GLIBCXX_3.4.25`.
Alpine and other musl distributions are unsupported.

The installer below installs Mycel into `~/.mycel`. To test a locally built
archive, follow [Test on Linux](#test-on-linux).

```sh
curl -fsSL https://ol1x.xyz/mycel/install.sh | sh
```

The installer selects the platform, verifies the pinned archive SHA-256, and
prints the PATH command. Plain runs and `opev` need no sandbox helper. An
`isv` requires bubblewrap (`bwrap`) and a host policy permitting unprivileged
user namespaces. On hosts that block namespaces, including some containers
and notebooks, Mycel refuses to create or run an `isv`. Linux `isv` writes to
its `cache/` by default and can mount existing paths with explicit file grants.
Named executable and listener grants in an `isv` require macOS. Live desktop
controls are supported on macOS and Windows, and JXA is macOS only. The
portable tensor backend runs on CPU, including on GPU notebook machines.

## Build on macOS or Linux

Use Node 24.13.0, npm and tar. From the repository root:

```sh
node lang/release/build-linux.mjs
node lang/release/package-linux.mjs
node lang/release/check-artifact.mjs lang/release/dist/mycel-*-linux-*.tar.gz
```

Pass `x64` or `arm64` to both build commands to select a single target. The
builder verifies the pinned GPG key fingerprint and its signature over Node's
checksums, matches the official tarball SHA-256, and injects the compiler SEA
with postject. The Linux executable is never run by the build. Each tarball
contains `bin/mycel`, the `bin/myc` and `bin/ply` aliases, `std/`, and the
Mycel and Node license files. The matching `.sha256` sidecar is written in
`lang/release/dist/`.

## Test on Linux

The public exporter stages `ci/linux.yml` as `.github/workflows/linux.yml`
and copies the site installer into `lang/release/install.sh`. The workflow runs
the suite and the installed-binary smoke on GitHub's x64 and arm64 Ubuntu runners.
For a Linux machine or a T4 notebook, place the tarball and its reviewed
`.sha256` sidecar together and run from a checkout:

```sh
sh lang/release/smoke-linux.sh /path/to/mycel-0.2.2-alpha-linux-x64.tar.gz
```

Use the matching arm64 archive when appropriate. On a notebook host that
disables user namespaces, add `--allow-unavailable-isv` to verify that both
creation and execution are refused. The script still installs into a temporary
home, runs a hello program, installs tensor from a local package index, and
trains the included tiny GPT for 20 steps.

## Release handoff

Build from the release version, run acceptance on both
architectures, and enter the resulting archive SHA-256 values in the two Linux
branches of the site installer. Add the archive links and hashes to the download
page when the files are ready to serve.
