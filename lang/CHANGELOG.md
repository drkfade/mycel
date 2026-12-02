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
