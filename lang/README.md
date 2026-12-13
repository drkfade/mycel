# Mycel

A friendly, typed programming language for your first program and your hundredth. It compiles to sandboxed
JavaScript and runs on a light runtime (QuickJS-ng) on macOS and Linux, or on Node (no runtime dependencies). Programs run with `mycel` (or the short alias `myc`: `myc hello.myc`); packages install with `ply` (like
Python's `pip`). Source files are `.myc`; `.olx` files work everywhere too. (Mycel was called Ply until 2026-11-06.)

```mycel
print("hi")
```

That is a whole program. A bigger one:

```mycel
choice Shape { Circle(r: Float), Rect(w: Float, h: Float) }

fn area(s: Shape) -> Float {
  return when s {
    .Circle(r) => 3.14159 * r * r
    .Rect(w, h) => w * h
  }
}

for s in [Shape.Circle(r: 1.0), Shape.Rect(w: 2.0, h: 3.0)] { print(f"{area(s):.2f}") }
```

* **Readable from any first language.** Python's `and`/`or`/`not`, `print(a, b)`, f-strings and `for i, x in xs`
  work as-is; habits from Python, JS/TS, Java, Go, Rust and Swift that don't fit get an error naming the habit and the
  Mycel spelling ("`elif` is Python — Mycel writes `else if`"); see `docs/HABITS.md`.
* **Safe types without ceremony.** `let`/`var`, inference, optionals (`T?`), `Result<T, E>` with `?`, choices with
  payloads and exhaustive `when`, generics, classes, records (`record`) and contracts (`contract`), extensions, generators, `async`/`await`.
* **Errors that say what to type.** Every error says what, where, why and how to fix it, in text and as JSON
  (`mycel check --json`: `code`, `line`, `col`, `message`, `why`, `suggestion`).
* **Choose how a script runs.** A plain CLI run or opev enables files, network, subprocesses, environment-variable
  reads, package bridges and desktop control. Use an isv on macOS or Linux to sandbox unfamiliar code. The
  browser playground blocks access to your files, network, processes and environment variables.

## Install and use

Standalone builds bundle Node. To build and run from a source checkout, use Node 24+:

```sh
cd lang
npm install             # TypeScript and Node types are development dependencies only
npm run build            # tsc → dist/ (bin/mycel builds on first use too)
bin/mycel --version      # mycel 0.4.0-alpha
bin/myc hello.myc        # short alias of mycel (runs a file directly)
```

```sh
bin/mycel new shop && cd shop      # project: ply.json, src/main.myc, tests/
../bin/mycel run                   # runs src/main.myc  (or: mycel run file.myc -- arg1 arg2)
../bin/mycel test                  # every  test "name" { ... }  block in src/ and tests/
../bin/mycel check --json          # type-check only, diagnostics as JSON
../bin/mycel fmt                   # canonical formatting (idempotent; --check for CI; --fix rewrites old "${x}")
../bin/mycel run app.myc --apply-all-corrections   # apply the suggested fixes in memory (shown line by line), then run; -ac = first only, -aac = all, -aacs = all + save; -dsc answers yes to every question
../bin/mycel build                 # build/shop.js, runs with: node build/shop.js
../bin/mycel doc --out=docs        # Markdown from signatures and ## comments
../bin/mycel repl                  # interactive session (:type, :reset, :help)
../bin/ply add mathx               # packages: add / remove / install / publish (local registry, ply.lock with sha256)
```

Plain runs and opev enable account access for trusted scripts. Run unfamiliar files with `myc file.myc --isv`.
Narrow a run with trailing switches such as `--network=false` or `--files=read`. Put dashed program
arguments after `--`, as in `myc file.myc --network=false -- --format=json`. Misspelled run flag assignments exit 2.
See [environments and run flags](docs/ENVIRONMENTS.md).

## Standalone builds

The [0.4.0 alpha downloads](https://ol1x.xyz/mycel/download/) cover macOS 13.5+
on Apple Silicon, Windows 10/11 x64, and Linux x64 and arm64. On macOS and Linux, `mycel run` uses the QuickJS-ng light runtime (a few MB of memory) and hands a program to the bundled `mycel-node` runtime when the light runtime cannot run it; `MYCEL_LITE=0` forces Node.
See [Linux builds](release/LINUX.md) and [Windows builds](release/WINDOWS.md).

Windows PowerShell install:

```powershell
irm https://ol1x.xyz/mycel/install.ps1 | iex
```

It installs per user into `%LOCALAPPDATA%\Mycel\bin`, verifies the ZIP's
SHA-256 and adds that directory to the user PATH. For a source checkout on
Windows with Node 24 installed, use `bin\mycel.cmd`, `bin\myc.cmd` and `bin\ply.cmd`
(or `node bin/mycel`, `node bin/myc` and `node bin/ply`).

## Packages

Outside a project, `ply install <package>` installs a Mycel package for your user
(`~/.mycel/global`, or `%LOCALAPPDATA%\Mycel\global` on Windows), like `pip install`.
Any `mycel run` can then import it. Inside a project, `ply install` pins the package
in that project's `ply.json`, and the project's version always wins. `ply list`,
`ply uninstall` and `ply upgrade` work in both places; add `--global` (`-g`) to use
your user's packages from inside a project.

```sh
ply install leftpad      # outside a project: for your user
ply list
```

Install and import Python and npm packages by their module names. Java classes
use a JDK, and Maven packages install with `ply install group:artifact --java`.

```sh
ply install requests --python
ply install lodash --npm
```

```mycel
import requests --python
import lodash --npm
from java.util import ArrayList --java
```

## Documents

* `docs/SPEC.md` — the language specification (syntax, types, semantics, errors, modules).
* `docs/stdlib/*.md` — standard library reference, generated by `mycel doc` from `std/*.olx` (`ui`, `db`, `files`, `time`, `web`, `json`, etc.).
* `docs/EMBEDDING.md` — the host API (`run`, capabilities, limits, native modules) and a host-app integration pattern.
* `STATUS.md` — implemented / tested / partial / planned, and the next step.
* `examples/` — `tour/` (one file per topic), and applications: `calc/` (lexer + parser + evaluator),
  `todo/` (JSON on disk, args), `api/` (REST server and client), `guestbook/` (web app with `web`),
  `notes/` (database + file export/import with `db` and `files`).

## Layout

`src/` lexer → parser → checker (types, patterns, exhaustiveness) → codegen → runtime/natives/stdlib → host (`run`,
`runIsolated`) → cli; `std/` the prelude and standard modules *written in Mycel* with `extern` declarations bound to
natives; `tests/` (`npm test`, compiler, runtime, integration and sabotage-checked cases).

`ply run`, `ply check` and `ply test` stay as aliases of the `mycel` commands (old scripts and IDE run configs keep
working); `ply.json` / `ply.lock` / `ply_modules/` keep their names because they belong to the package manager.
