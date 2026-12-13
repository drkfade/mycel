# Mycel — implementation status

Last updated 2026-12-12. `cd lang && npm test` passes across the compiler, standard library, CLI, formatter, and examples.

## Implemented and tested
| Area | State |
|---|---|
| Lexer, parser, AST | all syntax in `docs/SPEC.md`; explained syntax errors (unclosed brackets name the opener, missing operands, reserved words) |
| Type checker | inference (local, generics, expected-type hints), optionals + narrowing (`if let`, `!= nil`, early exit, `&&`), `Result` + `?`, classes, records, choices and contracts, generics with bounds (invariant), overloading, named/default/variadic args, access modifiers, override checking, interface conformance, definite initialisation, missing-return, exhaustive `when` (choices, Bool, optionals, tuples, lists), operator overloading, extensions, type aliases |
| Language & stdlib highlights | list/map comprehensions with nested `for`/`if` and patterns; destructuring in parameters (`fn f((a, b): (Int, Int))`, `((k, v)) => k`, `P{x, y}`); labeled `stop`/`skip`; JSON-native literals where a `json.Json` is expected; `task.select(channels[, timeout:])`; `mycel explain <code>` for every code; playground live values per line; Swift `if let x {` fix-it |
| Codegen + runtime | Mycel → JS in a closed world (no way to name host objects); the light runtime (QuickJS-ng, Node fallback) runs `mycel run` on macOS and Linux; 64-bit `Int` (BigInt, overflow panics), Unicode-correct strings, generators, async/await/spawn, optional chaining that short-circuits whole chains, tail of `?` propagation, stack traces mapped back to Mycel lines |
| Diagnostics | text + JSON, did-you-mean (Damerau), concrete `suggestion` for the common mistakes, and fixes applied in memory or saved with `-ac`, `-aac`, `-acs`, `-aacs`. Risky fixes ask first; `-dsc` answers yes. |
| Python, npm and Java packages | `ply install` pins versions, hashes and provided modules in `ply.lock`. Use explicit trailing runtime flags (`import requests --python`, `import lodash --npm`, `from java.util import ArrayList --java`). Third-party installs require consent. Bridges are enabled in plain runs and opev, and an isv requires named grants. |
| Modules / packages | files = modules, `import` forms, `public`, cycle detection, `ply.json`, semver ranges, `path:` deps, local registry, flat install, `ply.lock` with sha256 integrity, publish (immutable versions) |
| Std library | Prelude and plain imports such as `import math`, `import fs` and `from math import sqrt`. Includes `round(x, digits)`, HTTP, files, SQLite, key-value and table APIs, and browser UI. See `docs/stdlib/`. |
| Safety | Plain CLI runs and opev enable files, network, subprocesses, environment, bridges and desktop control. Trailing run switches can narrow access. An isv uses OS enforcement with named grants and public HTTP(S) by default. Browser programs have no file or network access. The embedding API supports capability grants and execution limits. |
| Tooling | `mycel run check test build fmt doc repl new` (`ply` = same CLI; `ply add remove install publish`, plus `ply list`, `uninstall` and `upgrade`; packages without a project go to the user's store); `.myc` primary, `.olx` accepted everywhere, REPL with persistent state and `:type`, formatter (idempotent, token-verified), doc generator |
| Examples | `examples/tour` (7 topics), `calc` (lexer/parser/evaluator, 3 tests), `todo` (JSON + fs + args, 3 tests), `api` (REST server + client, 2 tests) |

## Partial / known limits (all documented, none silent)
* **Foreign packages**: Python and npm calls do not accept Mycel closures, and Python bytes stay a handle. Use `.attr()` and `.call()` on foreign handles. Use `python3` with `venv` for Python installs, `npm` for npm installs and a JDK for Java. Rust, Go and Swift package flags are recognised, but installation is unavailable.
* **Memory** is limited in-process only by collection/string caps; a true heap cap needs `runIsolated` / `--max-memory-mb`.
* **Native work cannot be interrupted in-process**: a catastrophic regex or a long `process.run` ignores `maxMillis` until it
  returns. `runIsolated` kills it (tested). `re` also caps pattern (2000 chars) and input (1 MB).
* **fs checks are path-based**: a symlink swapped between the check and the open could escape (TOCTOU); roots are resolved with
  `realpath` at check time.
* **Generics are erased and invariant**: no `is T` on a type parameter; `[Dog]` is not a `[Animal]` (compile error says why).
* **Char is a one-character String at run time**: `x is Char` is true for any String; `display` of a Char inside a collection prints like a String.
* **Collections are reference types** (`let` fixes the binding only); structs are immutable values.
* **Map keys / set elements** are limited to `Int String Char Bool Float`.
* `sqlite` rides Node's experimental `node:sqlite` (Node prints an ExperimentalWarning); `process.run` blocks the event loop.
* Top-level initialisers run in source order (using a later `let` at load time fails with the JS TDZ message mapped to a Mycel panic).
* `defer` is not added: `try { } finally { }` is the one way to clean up (Go/Swift habit gets a fix-it).
* The formatter keeps your line breaks (no line wrapping) and normalises spacing only around `,`, brackets, `{`, `=`, comparison and arrow operators.
* Windows drive, UNC, case and CRLF regressions have simulated coverage. The Windows x64 build also ran on real Windows machines. Linux x64 and arm64 have standalone installer downloads. See `release/WINDOWS.md` and `release/LINUX.md`.

## Planned (not started)
Async generators (`for await`; a producer that sends on a `task.Channel` covers it today), local `gen fn`, reified generics,
`where` clauses, a debugger, `mycel build` of a user program into one executable (today: one JS file + Node), a remote package registry. (Speed is not a problem today: a cold `mycel run`
of hello-world is ~60 ms wall including Node start-up; a warm in-process `check` is ~3.5 ms.)

## Next step
Embed in a host app per `docs/EMBEDDING.md` ("Host integration pattern"): `run_code` with check-first diagnostics, a `host` module generated from the host's tool registry, and hash-pinned saved scripts.
