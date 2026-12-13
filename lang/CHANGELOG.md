# Mycel 0.4.1-alpha

- **Fix light runtime crash in active `isv` environments.** Running a file (`myc file.myc` or `myc run file.myc`) when an `isv` environment is active in the project now hands over to `mycel-node` on all platforms before touching `isv` sandbox setup (fixing the Linux `linuxFilter` `TypeError` crash on 0.4.0-alpha). If `mycel-node` is missing, `mycel` refuses with `E0703` instead of falling back to an unsandboxed run.

---

# Mycel 0.4.0-alpha

## New since 0.3.0-alpha

- **Light runtime by default on macOS and Linux.** Running a file (`mycel run hello.myc` or `myc hello.myc`) now starts on a small (~2 MB) QuickJS-ng executable with the compiler and standard library embedded as bytecode, using under 10 MB RAM on simple scripts instead of Node's ~70 MB. A per-user compile cache (`~/.mycel/cache/lite`; set `MYCEL_LITE_CACHE=0` to disable) keeps repeat runs fast. Commands and programs that need the full runtime (`repl`, `lsp`, `test`, `ply`, `--isolated`, `std.http.get`/`post`/`request`, `std.sqlite`, or Python/npm/Java packages) automatically hand over to the bundled `mycel-node` binary (set `MYCEL_LITE=0` to always use Node).
- **`ply install` works without a project.** Outside a project, `ply install <package>` installs Mycel packages for your user (`~/.mycel/global` on macOS and Linux, `%LOCALAPPDATA%\Mycel\global` on Windows, no admin rights), like `pip install`. `ply list`, `ply uninstall` and `ply upgrade` are new (they work in projects too), and `--global` (`-g`) uses your user's packages from inside a project. A project's own pinned version always wins, and your user keeps one version of each package (installing another version replaces it and says so).
- **Apply corrections (`-ac`, `-acs`, `-aac`, `-aacs`, `-dsc`).** `mycel run app.myc --apply-correction` (`-ac`) applies the first suggested fix in memory and runs; `-acs` applies the first, runs and saves; `-aac` applies all; `-aacs` applies all, runs and saves. Safe spelling and habit fixes apply automatically and print each change (`line 3: prnt -> print (did you mean)`). Risky fixes (range migration, 2+ candidates, deleted code, or a near-miss that changes digits like `count1 -> count`) ask `[y/N]` or show a numbered list; with no terminal they are listed and not applied (exit 3). `--dangerously-skip-confirmation` (`-dsc`) answers yes to confirmation menus (including `ply install`) with one warning. Correct running code (such as `1..N` or still-accepted retired words like `continue`) gets no spurious offers under `-ac`/`-aac`. `mycel explain corrections` prints the safety table.
- **List/map type habits and nested generics.** Habits such as `List[T]`, `Vec<T>`, `Array<T>`, `T[]`, `Dict[K, V]` and `HashMap<K, V>` now report a single safe `did you mean` fix (including nested types such as `List[List[Bool]]` → `[[Bool]]`) instead of stopping at `[`. Nested closing angle brackets such as `Box<Box<Int>>` now parse cleanly.
- **REPL and digit-name fixes.** `mycel repl` now keeps implicit assignments across lines (`var1 = 5`), variables named `v`, and tuple destructuring, clears module names properly on `:reset`, and starts with zero prelude warnings. `1var` reports that names cannot start with a digit. Older Node 18 source runs and container JVMs that print startup logs on stdout are handled cleanly.
- **AI pack and read-only docs server.** Added a verified prompt pack, a GBNF grammar (`mycel.gbnf`), and a read-only stdio MCP docs server (`node lang/ai/mcp/server.mjs`) in `lang/ai/` (and on `/mycel/ai-learn/`).

## Opt-in features (off by default)

- **Correction model weights (opt-in, not bundled).** The optional int8 correction model (`lang/src/assist.ts`) scores grammar-bounded fixes using a compact project gist, with deterministic safety rules and compiler re-checks. Weights are **not bundled** by default; absent or invalid weights keep the deterministic compiler rules unchanged. To opt in from a source checkout, copy `lang/assist/weights/m7-corrector.bin` to `~/.mycel/models/m7-corrector.bin` (or set `MYCEL_CORRECTOR=/path/to/m7-corrector.bin`); remove the file to revert. Measured held-out accuracy: 84.78% useful fixes at 99.45% precision on natural programs (just under the 85% target; 64.82% on unseen-template splits).
- **Quiet by default (`MYCEL_HINTS`).** Startup tips, legacy `--allow-*` notes, and the `help: mycel explain <code>` footer are off by default. Set `MYCEL_HINTS=1` to show error explain footers.

## Known gaps

- **Windows still uses the Node build as `mycel`.** The QuickJS-ng light runtime has not been run or tested on real Windows yet, so the Windows x64 download keeps the Node build as `mycel.exe`.
- **Foreign packages require a project.** Python (`--python`), npm (`--npm`) and Java (`--java`) packages are refused outside a project with a one-line explanation: `ply` keeps their virtual environments and caches inside a project and never modifies your system pip or npm. Run `mycel new <name>` first.

See the [download page](https://ol1x.xyz/mycel/download/) for installers, system requirements and checksums.

---

# Mycel 0.3.0-alpha

## New since 0.2.2

- **Friendlier words.** Mycel now says what it means: `when` (was `match`), `stop` and `skip` (were `break` and `continue`), `fail` (was `throw`), `public` (was `pub`), `choice` (was `enum`), `record` (was `struct`), `new` (was `init`), `always` (was `finally`), `contract` (was `interface`), `parent`, `shared`, `replace`, `give` (was `yield`), `and` / `or` / `not` (were `&&` / `||` / `!`), `else` for a fallback value (was `??`), `then` (was `|>`), and `if c { a } else { b }` (was `c ? a : b`). `nil` is the one word for "nothing".
- **Your old programs still run.** Every old word still works. Mycel shows a warning that names the new word, and `mycel fmt --fix` rewrites a file for you. A project can turn the warnings into errors with `legacyWords: "error"` in `ply.json`.
- **`try ... else`.** `try { ... } else e { ... }` handles any error that is left over after your `catch` arms. A `try` also works as a yes/no value: `if try { save(file) } { ... }` is true when it worked and false when it failed.
- **`show`.** `show total` prints `total = 42`: the text you wrote, then its value.
- **`.swap()`.** `(a, b).swap()` gives `(b, a)`. `list.swap(i, j)` swaps two items in place. New: `list.swap()` with nothing in the brackets flips the whole list in place, the same as reversing it.
- **Percent.** `20%` is the number `0.2`. `a *% b` tells you what percent `a` is of `b` as a plain Float, so `10 *% 200` is `5.0`.
- **Ranges are normal maths, and this CHANGES old code.** `a..b` now includes both ends: `1..100` is 1 through 100, and `-2..100` is -2, -1, 0, 1 and so on up to 100. If `a` is bigger than `b` the range is empty (use `(a..b).reversed()` to count down). It works the same in `for`, `in`, `when` patterns and slices. To loop over the positions of a list or string, use `list.indices` (it means `0..length - 1`). In 0.2.2, `a..b` stopped one before `b`, so a program written then that says `for i in 0..3` used to give 0 1 2 and now gives 0 1 2 3. Run `mycel fmt --fix` on old files: it rewrites `a..b` to `a..b - 1` (or `list.indices`) and adds the line `# mycel: ranges=inclusive`, so running it again changes nothing. A file without that line that uses a range shows a warning (W0223) until you migrate it. New projects (`mycel new`) are already marked. The old `a..=b` spelling still works with a warning (W0222), and `mycel fmt --fix` turns it into `a..b`.
- **Native build (experimental).** `mycel build --native app.myc -o app` and `mycel run --native app.myc` turn a program into C and then into a machine program. You need `clang` on your PATH, and for now it works when you run Mycel from the source repository, not from the standalone downloads (they say so if you try). For now only programs that finish in one go work: `async`, `spawn`, channels, `select`, `std.sqlite` and `std.web` are not supported, and programs that use outside packages such as `tensor` are not covered. Of the sample programs in the repo, the 93 that do not use those give the same output as `mycel run`. One known difference: `upper()` in the native build changes plain English letters only, so `"héllo".upper()` gives `HéLLO` where the normal build gives `HÉLLO`. Treat the native build as a preview.
- The playground, the learning pages and the AI reference use the new words and the new ranges.

See the [download page](https://ol1x.xyz/mycel/download/) for installers, system requirements and checksums.

---

# Mycel 0.2.2-alpha

## New since 0.2.1

- Download standalone Mycel for Linux x64 and arm64. The installer chooses the right build and verifies its SHA-256. macOS on Apple Silicon and Windows x64 downloads are also available.
- Choose an `isv` for OS-enforced isolation on macOS or on Linux with bubblewrap and working user namespaces. Use an `opev` for a separate package store and cache with the same access as a plain run. Third-party package installs ask for consent. Misspelled run switches stop the program and show a correction when Mycel recognizes the intended switch.
- `round(number, digits)` rounds to a chosen number of decimal places. Negative digits round to tens, hundreds and so on. Numbers written in scientific notation round correctly.
- The switching guides now have interactive exercises. AI lesson 16 trains a larger language model from scratch and includes datasets and measured results so you can repeat the run.
- `tensor` 0.2.0 speeds up matrix operations on supported Macs with Apple's Accelerate library. Ply verifies the official package and tensor checks the native library before loading it. Linux and Windows use the JavaScript backend.
- The file translator has been retired. Mycel still calls Python, npm and Java packages directly through its bridges.

See the [download page](https://ol1x.xyz/mycel/download/) for installers, system requirements and checksums.
