# Mycel language specification

Mycel (formerly Ply) is statically typed, expression-friendly, and compiles to JavaScript with host-managed capabilities.
File extension `.myc` (`.olx` is accepted everywhere); project manifest `ply.json`; CLI `mycel` (short alias `myc`: `myc file.myc`), package manager `ply`. A file may be just statements
(`print("hi")` is a whole program): top-level statements become the implicit `fn main()`.

## 1. Lexical structure

* Source is UTF-8. Identifiers: letters (any script), digits, `_`; they cannot start with a digit or contain `$`
  (that is how generated code can never collide with a user name).
* Comments: `# line` (to the end of the line; a `#` inside a string is text) and `## doc` (read by `mycel doc`). There are no block
  comments: put `#` on each line. `//` is whole-number division, so using it (or `/* */`) as a comment is an error that shows the fixed
  line; `mycel fmt --fix` rewrites old files.
* Statements end at a newline or `;`. A newline is *ignored* inside `(...)`/`[...]`, after a binary operator or `,`,
  and when the next line starts with `.name`, `?.`, `and`, `or` or `then` (so method chains and long conditions
  wrap naturally). A capitalised `.Variant` at the start of a line begins a new statement/arm.
* Keywords: `let var fn class record contract choice type extend import public private protected shared if else while for in
  when return stop skip fail try catch always true false nil is as async await spawn gen give new self parent
  replace operator extern then`. Contextual keywords (`when`, `stop`, `skip`, `fail`, `public`, `choice`, `record`, `new`, `always`, `contract`, `parent`, `shared`, `replace`, `get`, `set`, `test`, `repeat`, `times`, `show`) remain usable as identifiers where unambiguous. Old spellings (`match`, `break`, `continue`, `throw`, `raise`, `pub`, `enum`, `struct`, `init`, `finally`, `interface`, `super`, `static`, `override`, `None`, `null`) are accepted with a warning and rewritten by `mycel fmt --fix`.
* Literals: `42`, `1_000`, `0xFF`, `0b101`, `0o17` (Int); `3.14`, `1e9`, `20%` (Float; `%` directly after a decimal number with no operand after it is shorthand for `number / 100`, e.g. `20%` is `0.2`, while `20%3` and `20 %3` are compile errors with a fix); `"text"`, f-strings `f"total {a + b} {x:.2f} {x=}"` (`{{`/`}}` for braces) with escapes
  `\n \t \r \0 \\ \" \' \$ \u{1F600}`; `"""multi-line"""` (indentation of the closing quotes is removed);
  `'c'` (Char); `true false nil`; `[1, 2]`, `{"k": v}` (empty map `{}`), `Set([1, 2])` (set), `(a, b)` (tuple).

## 2. Types

| | |
|---|---|
| `Int` | signed 64-bit; overflow, division by zero and shifts out of range **panic** |
| `Float` | IEEE-754 double; prints with a decimal point (`1.0`) |
| `Bool`, `String`, `Char`, `Void`, `Never`, `Any` | `String` indexes/lengths count Unicode characters |
| `[T]`, `{K: V}`, `Set<T>`, `(A, B)` | arrays, maps, sets, tuples; map keys and set elements are `Int String Char Bool Float` |
| `T?` | optional (nil or a `T`); nested optionals are rejected |
| `(A, B) -> R` | function type |
| `Result<T, E>`, `Task<T>`, `Gen<T>`, `Range` | built in (`Result` is a `choice` declared in the prelude; `.value` gives `T?`, `.error` gives `E?`) |
| `class`, `record`, `choice`, `contract`, `type X = ...` | declared types; generics `Box<T: Comparable>` |

Inference is local: `let x = 1`, lambdas get parameter types from context, generic arguments are inferred from
arguments and the expected type. Un-annotated functions infer their return type (also across mutual recursion);
parameters and fields always need a type or an initial value. Nothing converts implicitly *except* literals: an integer
literal is accepted where a Float is expected (`let f: Float = 3`), and where a `json.Json` is expected, JSON-shaped
literals are that JSON value (JavaScript): `let v: json.Json = {"name": "Ada", "tags": [1, true, nil]}`. A variable
still names its kind (`.Str(name)`); the compiler suggests it. Type parameters are **invariant** and erased at
run time. Numbers mix like Python: `Int` and `Float` arithmetic yields `Float` (`n * 1.5`), `7 / 2` is `3.5` (`/` returns Float), and whole-number division is `//` with Python's floor semantics: `7 // 2` is `3`,
`-7 // 2` is `-4`, and with a `Float` operand the result is a floored `Float` (`7.0 // 2` is `3.0`); `//=` compounds it, and `x // 0`
is a division-by-zero panic. `%` is the matching floor remainder (`-7 % 3` is `2`), so `(a // b) * b + a % b == a`. `a *% b` computes what percent `a` is of `b` as a `Float` (`10 *% 200` is `5.0`, `2 *% 4` is `50.0`), panicking if `b == 0`. `round(x, digits)` rounds a Float to decimal places. `x.round()` returns an Int.

## 3. Declarations

```
let name[: T] = expr         var name[: T] = expr         # let: binding is immutable. var of optional type may omit "= nil"
fn name<T: Bound>(a: T, b: Int = 1, ...rest: Int) -> R { ... }      fn f(x: Int) => x * 2
async fn / gen fn / extern fn (body supplied by the host) / public fn
class Name<T>: Base, Iface { var x: Int = 0   let y: Int   new(...) {}   fn m() {}   shared fn s() {}
                             get area: Float { ... }   set area(v: Float) { ... }   operator +(o: Name) -> Name { ... } }
record P { let x: Int, y: Int }     # immutable value type: structural ==, generated with(x: ...) copy, no inheritance
choice E { A, B(n: Int), C(String, Int)   fn method() {}   get prop: T { ... } }
contract I: J { get name: String   fn f() -> Int   fn g() -> String { default body } }
type Alias<T> = ...        extend Int { fn double() -> Int { self * 2 } }      extend Int: Iface { ... }
test "name" { ... }        import a.b      import a.b as c      from a.b import x, Y as Z     from a.b import *
```

* **Destructuring**: `let (a, b) = pair`, `let P{x, y} = p`, `for (k, v) in map`, and in parameters:
  `fn f((a, b): (Int, Int))`, `fn g(P{x, y}: P)`, `((k, v)) => k` (one tuple argument; `(a, b) => ...` takes two).
  Like `let`, a parameter pattern must always match (no choice variants or list patterns; use `when`) and has no default.
* **Overloading**: functions/methods/initializers with the same name and different parameter types or counts.
* **Named arguments**, default values (evaluated per call), variadic last parameter.
* **Access**: members are `public` unless `private` (declaring class only) or `protected` (class and subclasses).
  Top-level declarations are visible to other modules only when `public`. Checked at compile time.
* **Classes**: single inheritance; `replace` is mandatory (and checked) when replacing a base method; contracts
  can carry default methods; every non-optional field must be assigned in each `new` (or have a default); a
  `new` of a subclass must call `parent.new(...)` unless the base has a no-argument initializer. A class without
  `new` gets a memberwise initializer (all fields in order, defaults optional).
* **Operators** overloadable via `operator`: `+ - * / // % ** == < [] & | ^ << >>` and unary `-`. Defining `<` gives
  `> <= >=`; `T: Comparable` generics use `<` on class types that define it.
* **Extensions** add methods (not stored fields) to any type, including builtins and arrays (`extend<T> [T]`), and
  may declare conformance to a contract.

## 4. Expressions

Precedence, low to high: assignment (`= += -= *= /= %= **= ??= <<= >>=`) · `if c { a } else { b }` · `then` · `else` · `or` ·
`and` · `not` · `== !=` · `< <= > >= is as as? in not in` · `..` (`..=` retired) · `|` · `^` · `&` · `<< >>` · `+ -` · `* / // % *%` · `**` (right) · unary
`- ~ await spawn try give` · postfix `() [] . ?. ! ?`.

* `a else b` (nil-coalescing fallback), `a?.b`, `a?[i]`, `a!` (panics on nil), `r?` (propagates `Err`/nil to the caller). An optional chain short-circuits as a whole: `a?.b.c()` is nil if `a` is.
* `if c { a } else { b }` is the value form of `if` (one expression per branch, `else if` chains; Rust/Kotlin/Swift), and Python's `a if c else b` works too; `when` is an expression; `try expr` and `try { ... }` turn a failing computation into a `Result<T, Error>`. Where a `Bool` is expected (`if saved`, `saved == true`, `while`, `and`/`or`/`not`, `let b: Bool = saved`), a `Result` means whether it succeeded (`true` for `Ok`, `false` for `Err`); `.value` holds the `T?` and `.error` holds the `Error?`.
* `a then f` calls `f(a)`; `a then g(b)` calls `g(a, b)`. **Ranges**: `a..b` includes **both** `a` and `b` for any integers including negatives (`-2..100` is -2, -1, 0, …, 100; `1..100` is 1 through 100). If `a > b`, the range is empty (no countdown); write `(a..b).reversed()` to count down. There is no exclusive range operator; list positions use `list.indices` (`0..list.length - 1`). Ranges also work for slicing (`xs[1..2]`, `s[..2]`), `in`, and `for`. `a..=b` is accepted as an old spelling with a `W0222` warning and rewritten to `a..b` by `mycel fmt --fix`. For older files with exclusive ranges, `mycel fmt --fix` rewrites `a..b` to `a..b - 1` (or `x.indices` for `0..x.length`/`0..len(x)`) and adds `# mycel: ranges=inclusive` at the top; un-migrated files without `# mycel: ranges=inclusive` (or `"ranges": "inclusive"` in `ply.json`) emit `W0223`.
* **Membership with `in`**. If the left value has the right collection’s item type, Mycel looks for that one value.
  For maps the item type is the key type. Ranges look for whole numbers, and text looks for a substring.
  If the left is a list or set of that item type, Mycel checks every item. An empty subset is true.
  The checker chooses the meaning from the types. With `rows: [[Int]]`, `[1, 2] in rows` looks for one row,
  and `[[1, 2], [3]] in rows` checks for both rows. A bare `[]` on the left denotes the empty subset.
* **Option groups**. `item in (first or second or third)` checks the options in order and stops at the first match.
  `item in (first and second)` needs a match in every option. All options must have the same collection type.
  In a subset check, `or` lets each item come from any option, even if no single option contains the whole subset.
  `and` requires every option to hold every item. Options are evaluated at most once and only as needed.
* **Naming a match**. In `if item in (first or second) as found { ... }`, `found` prints the source text
  of the first matching option and `found.value` gives that option’s collection. For a subset it names the first
  option that supplied an item. An empty subset with `as` names the first option. The binding exists in the
  matching `if` or `while` body. The group can also be part of an `and` condition that guarantees the match.
  `as` on an `and` group has no single match and is a compile error. Use parentheses for options. Square brackets still build lists, such as `[true or false]`.
  `not x in options` and `x not in options` both negate the membership test.
* Leading-dot shorthand `.Circle(r: 1.0)` takes its enum type from context. Lambdas: `x => x + 1`, `fn(x) => x + 1`, `fn(x) { return x + 1 }`,
  `(a, b) => a + b`, `(x: Int) -> Int => { return x }` (the old forms; closures in braces below are the form to teach).
* **Closures in braces**: a closure has a visible start and end. `nums.filter { it > 5 }`, `nums.map { it * 2 }`,
  `nums.reduce(0) { (a, b) => a + b }`, `{ x => x * 2 }`, `{ (x: Int) => x * 2 }`; `it` is the single argument when none is named, and
  only exists in a closure given where a one-argument function is expected (elsewhere: "`it` can only be used inside a `{ ... }` closure").
  Several statements go on separate lines; the last expression is the result (or `return`). A closure can trail a call (`text.extract(Int) { it > 5 }`),
  or sit inside the parentheses (`nums.filter({ it > 5 })`). **Where `{` is a closure and where it is a map:** a `{` where a value is
  expected is a *map* when it is `{}` or has a `key: value` colon directly inside it; anything else (`it > 5`, `x => ...`,
  `(a, b) => ...`, `let`/`return`/`if` first, or statements on separate lines) is a *closure*. After a call, member or lower-case name, `{` with a space
  before it is a trailing closure. In the head of an `if`/`while`/`for`/`match` the `{` starts the body, unless the closure's `}` (plus any
  `.member` / `(args)` chained after it) is followed by the body's own `{`: `if xs.any { it > 0 } { ... }` works, `if xs.any(x => x > 0) { ... }` too.
  A struct pattern's `{` touches the name (`P{x, y}`) and is never a closure.
* **Pulling things out of text** (the design rule: the common thing a beginner wants is ONE obvious call with a plain-English name; regex,
  manual loops and index juggling are the fallback, never the first answer): `text.extract(kind)` with the closed kind set `Int, Float, Number,
  Word, Operator, Bool`, typed results (`"12 + 3*4".extract(Int)` is `[12, 3, 4]`, a `[Int]`). `Int` is a whole number (`3.5` is a Float, not an Int),
  `Float` has a decimal point, `Number` is either as a `Float`; `Word` is letters, digits and `_` with inner `@ . - '` kept and edge punctuation
  dropped (`"Hi, a@b.com!"` gives `Hi`, `a@b.com`); `Operator` is `+ - * / // % ** ^ = == != < > <= >= && || ! & | ~ ( )`; `Bool` is the whole words
  true/false/yes/no in any case. A `-` is a sign when the nearest non-space character before it is not part of a value (`(-3)`, `2 * -3`, `1, -2`); in
  `12 - 3` and `5 -3` it is subtraction. A number glued to letters before it (`abc123`, `v2`) is not a number. Several kinds keep their order and give
  `Piece` values for `match`: `"12 + 3*4".extract(Number, Operator)` is `[Piece.Number(12.0), Piece.Operator("+"), ...]`. A filter uses the same closure form as
  everywhere: `text.extract(Word) { "@" in it and ".com" in it }` or `text.extract(Word, where: { "@" in it })` (one kind only). `in` is THE way to ask
  whether text holds something (`"@" in w`; "all of" is `a in w and b in w`, "any" is `or`): there is no `.has`, `containsAll` or `containsAny`.
  There are no Email/Url/Date/Line/Letter/Digit kinds (lines are `.lines()`), and no regex strings in this API; a digit or word regex gets a hint pointing here.
* Comprehensions (Python): `[e for p in xs]`, `[e for p in xs if c]`, `{k: v for p in xs}` (a map). Several
  `for`/`if` clauses run left to right like nested loops (`[(a, b) for a in xs for b in ys if a != b]`); `p` is any
  pattern (`for (k, v) in m`, `for i, x in list` = position + value); `xs` is anything `for` can walk. The names
  live only inside the comprehension. Sets are built with `Set([...])` (one way to make a set).
* Collections are mutable reference types; `let` fixes the binding, not the contents. Use `.copy()`.

## 5. Statements and control flow

`if / else if / else`, `if let pat = optionalOrValue { }`, `while`, `while let`, `for pat in iterable`, `stop`,
`skip`, labeled loops (`outer: for ... { for ... { stop outer } }`, also `skip outer` and `name: while`), `return`, `fail`, `try { } catch e: Type { } else e { } always { }`, `when` with guards.
`repeat count times { ... }` evaluates its Int count once and runs the body that many times; zero or a negative count runs it zero times. `stop` and `skip` work inside it, and a label can name it (`outer: repeat 3 times { ... }`). `repeat` is contextual, so the existing `text.repeat(n)` method remains valid.
`show expr` is a debug print statement that writes `<source text> = <value>` to stdout (for example, `show total` prints `total = 42` and `show a + b` prints `a + b = 7`). `show` is contextual.
The prelude's `askInt(prompt, min: ..., max: ...)` reads and parses a whole number, retrying invalid answers and values outside its inclusive bounds. Bounds are optional; if both are given, `min` must not exceed `max`. End of input preserves `input()`'s normal runtime error.
For lists, `counts()` returns a map from each first-seen primitive key to its frequency; `groups(n)` splits in order and may leave a shorter final group (n must be positive); `swap(i, j)` swaps two items in place with bounds checking, and `swap()` with no arguments flips the whole list in place (the same as reversing it); and `average()` returns a Float optional, nil for an empty list. Averages accept Int and Float lists, with Int values widened safely before summing. On 2-tuples, `(a, b).swap()` returns `(b, a)`.
`for` iterates arrays, sets, maps (as `(key, value)`), ranges, strings (characters), generators and any type with
`fn iter() -> Iterator<T>`. A function that can reach its end without returning a declared value is an error;
unreachable code and unused variables are warnings.

**Patterns**: `_`, `name`, literals (`1`, `"s"`, `nil`, `true`), ranges (`1..9`, inclusive), `(a, b)`, `[first, ..rest]`,
`Variant(a, b)` / `.Variant(r: x)`, `Type{field, other: pat}`, `is Type`, `name @ pattern` (bind and test).
`when` must be exhaustive for choices, `Bool`, optionals, tuples and list patterns, else the compiler lists the
missing cases.

## 6. Errors

* **Compile-time**: syntax, names, types, arity, access, overrides, contract conformance, exhaustiveness, definite
  initialisation, missing returns. A diagnostic carries a `code`, a `message` and, when available, a source span,
  `why` and `suggestion`. An exact edit appears in `mycel check --json` as `fix`, with `file`, a half-open
  `range` of UTF-16 offsets (`start`, `end`), the `original` text, and its `replacement`.
  `mycel fix <file>` previews the exact fixes for that file as a diff. Use `mycel fix <file> --write` to save them.
  The playground’s Fix button and editor quick fixes use the same edit.
  `mycel explain <code>` (Rust's `--explain`) prints a longer explanation of any code with a wrong program and its fix
  (every example is compiled by the test suite); `mycel run`/`check` end with a `help:` line naming it.
* **Result/optional**: explicit, propagated with `?` (error types must be compatible).
* **Exceptions**: `fail` any `Error` (class, subclasses are typed errors); `catch e: Sub` and catch-all `else e`. Stack captured at `fail`.
* **Panics**: index out of range, nil force-unwrap, overflow, division by zero, failed cast, failed assert, stack
  overflow, and every limit. A panic **cannot be caught**; the host receives a typed failure with a stack trace.
* **Fixing a program in place (corrections).** `mycel run app.myc -ac` applies the first suggested fix in memory, prints one line
  for it (`line 3: prnt -> print (did you mean)`), and runs. `-aac` applies every suggested fix. `-acs` and `-aacs` also save the file;
  a declined fix is never saved. A fix that changes behaviour is **risky**: a rewritten range, a choice between two or more names, or
  deleted code. A terminal asks `Apply "..."? [y/N]`; with 2+ candidates you pick a number, or `s` to skip. With no terminal a risky fix
  is listed, not applied, and the run exits with status 3. `-dsc` (`--dangerously-skip-confirmation`) answers yes to every menu and
  prints a warning. Corrections are refused with `--isv` and `--native`. `mycel explain corrections` prints the table.
  An optional correction model can rank the candidates when its weights are installed at `~/.mycel/models/m7-corrector.bin` (or
  the path in `MYCEL_CORRECTOR`). The weights are not bundled and the model is off by default. Without them the rules decide. On its
  held-out test set it did not reach its 85% target (84.78% on natural programs, 64.82% on the cluster split), so treat it as a preview.

## 7. Concurrency

One thread, cooperative. `async fn` returns `Task<T>`; `await` unwraps it (allowed only in `async` code);
`spawn call()` starts it without waiting; `task` provides `sleep`, `all`, `race`, `timeout`, `Channel<T>` and
`select(channels)` / `select(channels, timeout: ms)` (Go's select, as a function: the first channel with a value wins and
the others keep theirs).
`gen fn` produces a `Gen<T>` (`give`, `give*`). A dropped `Task` that fails is reported, never silently lost.

## 8. Modules and packages

Built-in modules use plain names, such as `import math` and `from math import sqrt`.
A file is a module named by its path under `src/` (`src/models/user.olx` → `models.user`); modules form namespaces
(`user.User`). Import cycles are rejected with the cycle spelled out. A package is a directory with `ply.json`
(`name`, `version`, `dependencies`, `capabilities`); dependencies are semver ranges (`^1.2.0 ~1.2.3 >=1.0.0 1.x *`)
or `path:../dir`, installed flat into `ply_modules/` with `ply.lock` (SHA-256 integrity and capability consent).
`ply publish` copies a package to the local registry (`$PLY_REGISTRY`, default `~/.ply/registry`); versions are immutable.

**Installing for your user (no project)**: outside a project or environment, `ply install leftpad` installs for your user, the
way `pip install` does, with no admin rights: `~/.mycel/global` on Mac and Linux (`$XDG_DATA_HOME/mycel/global` on Linux when
set), `%LOCALAPPDATA%\Mycel\global` on Windows. `ply list`, `ply uninstall` (= `remove`) and `ply upgrade` (= `update`) work
there too; `--global` / `-g` picks the user's packages from inside a project. Imports look in the project or environment first
(its packages, then its own files), and only then in the user's packages, so a project's pinned version always wins. The
user's packages keep one version each (installing another version replaces it and says so); for two versions, use two
projects. Python, npm and Java packages are never installed for the user: they need a project, and ply never touches the
system pip or npm.

**Python, npm and Java packages**: `ply install requests --python` / `ply install lodash --npm` / `ply install group:artifact --java` (the runtime flag may
stand anywhere among the arguments; two runtimes in one command are refused with both commands to type; Rust,
Go and Swift flags are recognised and refused as "not supported yet"). ply.json lists exact versions under `python` /
`npm` / `java`; ply.lock's `foreign` section records hashes (sha256 / npm integrity) and the modules each package provides.
Imports use the module's real name: `import requests --python`, `import numpy as np --python`, `from requests import get --python`,
`from java.util import ArrayList --java`, `import "@scope/pkg" as pkg --npm` (a name that is not an identifier is quoted and needs `as`).
JDK classes (`java.*`, `javax.*`) and the Python standard library need no package install. Maven jars go in `.ply/java/`.
Java classes are called like functions, with no `new`: `from java.util import ArrayList --java`, then `let xs = ArrayList()`,
`LocalDate.of(2024, 2, 29)` for a static method, and `d.isLeapYear()` for an instance method. `new ArrayList()` is error E0101.
Third-party bridge packages require install consent because they can run with the full power of the user's account. An isv also requires named bridge grants. Both the compiler's binding discovery and the runtime check bridge permission. Import errors are
E0207 with the fix (installed under another name, wrong runtime, not installed). Each foreign module becomes a
generated Mycel module whose functions return `Result<foreign.Value, Error>` (`foreign`).
Call Python, npm and Java libraries directly from Mycel. For example, install `lodash` with
`ply install lodash --npm` and import it with `import lodash --npm`.

## 9. Safety model

Compiled code can only call functions the compiler resolved: there is no way to name host objects, `eval`, or JS
properties. In plain CLI runs and opev, Mycel enables file, network, subprocess, environment, bridge and desktop access by default.
The browser sandbox blocks these operations. An isv applies OS-enforced limits and named grants. Embedding applications
supply their own capabilities. Denied calls return `Err(CapabilityError)` with the applicable restriction or grant.
Limits: steps, wall time, output bytes, collection size, string length, abort signal. `runIsolated` (worker thread)
adds a hard heap cap and kills runaway native work. Known boundaries: see `STATUS.md`.

## 10. Standard library

Every module is written in Mycel (`std/*.olx` / `std/*.myc`) with typed interfaces and capability enforcement:
* `ui` — Beginner-friendly UI kit (`window`, `text`, `button`, `input`, `list`, `image`, `row`, `column`, event handlers). First backend is the playground browser sandbox using a safe structured message protocol to DOM renderer without arbitrary HTML/JS injection.
* `db` — Key-value store (`db.openKV()`, `set`, `get`, `has`, `remove`, `keys`) and simple typed tables (`db.open()`, `table`, `insert`, `all`, `find`, `findOne`, `update`, `delete`, `count`) over SQLite. File-backed databases require write access.
* `files` — Python-style file and path operations (`files.path()`, `read`, `write`, `append`, `exists`, `list`, `remove`, `mkdir`, `lines`) and `Path` class (`name`, `extension`, `stem`, `parent`, `join`, `text`). Operations require file access.
* `time` — Python-style time operations (`time.now()`, `time.today()`, `time.sleep()`, `time.format()`, `Duration`, `seconds`, `minutes`, `hours`, `days`).
* `web` — Minimal web apps and routing (`web.App`, `html`, `json`, `redirect`, `files`).
* `json`, `fs`, `http`, `sqlite`, `task`, `env`, `process`, `math`, `crypto`, `re`, `log`, `test`.

## 11. Environments

`myc env new <name> --isv` and `myc env new <name> --opev` make a project-local folder containing `env.json` (kind, creation time, Mycel version and named grants), `ply_modules/` and `cache/`. `myc env use <name>`, `off`, `list` and `info` manage the selection in `.mycel/env`. `myc run` and `myc file.myc` use the selected environment. A trailing `--isv` or `--opev` creates a temporary environment for one run.

Plain `myc run` and `myc file.myc` commands and opev grant files, network, subprocesses, environment variables, bridges and desktop control by default. `--network=false`, `--files=false`, `--files=read`, `--run=false`, `--env=false`, `--bridges=false` and `--control=false` narrow the selected environment. Legacy `--allow-*` flags are still accepted for compatibility. Extra isv access comes from `env.json`. Put dashed program arguments after `--`. In a narrowed plain run or opev, arbitrary native helpers and foreign bridges are refused when their account access could bypass the switches. A subprocess you explicitly allow in an open run still has account-level access.

An isv reads only the project and its own folder by default and writes inside its own folder on macOS or its `cache/` directory on Linux. Its configuration and package lock are protected from the program. The compiler and runtime run under the OS policy. The worker starts with a minimal environment and only passes named variable values to Mycel. Raw network access is blocked by the OS. A trusted parent makes HTTP and HTTPS requests, checks each redirect and all resolved addresses, and connects directly to a checked address. It blocks loopback, private, link-local, metadata, local-interface and other non-public destinations unless named in `allow.net`. Client requests and HTTP serving both obey `--network=false`.

| `env.json` key in `allow` | Value |
| --- | --- |
| `read`, `write` | Lists of additional file or directory paths, relative to the project or absolute |
| `net` | Exact hostnames, addresses or host-and-port pairs for private HTTP(S) access |
| `listen` | Exact loopback HTTP listener ports on macOS |
| `run` | Exact executable paths or names for macOS. Interpreters also need access to their libraries. |
| `env` | Names of environment variables made available to Mycel |
| `python`, `npm`, `java` | Install names. Use `jdk` for JDK classes. Python and Java also need named executables. |
| `native` | Names of consented Mycel packages with native helpers |
| `control`, `screen`, `clipboard` | Boolean grants for desktop operations. The sandbox and OS permissions still apply to the helper. |

macOS uses Seatbelt through `sandbox-exec`. Linux uses bubblewrap with user, PID and network namespaces, selective file mounts and seccomp filtering of child process creation. Linux requires a compatible bubblewrap on x64 or arm64 with user namespaces enabled. Named executable and listener grants currently require macOS. Windows and other platforms without a backend refuse isv runs. Mycel will report an error if the sandbox fails to start.

`ply install` displays new package capabilities and asks for consent. Non-interactive installs require `--yes` when consent is needed. Mycel packages declare capabilities in `ply.json` and additions need fresh approval. Foreign packages without a Mycel capability manifest are presented as account-level code. The active environment has its own `ply.lock`. Imports of older installs without consent ask you to reinstall.

## 12. Runtime

`mycel run file.myc` (and `mycel file.myc`) runs on a **light runtime** on macOS and Linux: QuickJS-ng with a small host shim, a
few megabytes in size. It uses less memory than the Node build. Compiled programs are cached in `~/.mycel/cache/lite` (set
`MYCEL_CACHE_DIR` to move it, or `MYCEL_LITE_CACHE=0` to turn the cache off). On Windows, and for any command other than `run`
(`build`, `test`, `--npm`, the REPL, the language server), Mycel uses the Node build.

A program the light runtime cannot run in full (for example, an HTTP client call or SQLite) is handed to the Node build before it
starts. Mycel prints one note line first. `MYCEL_LITE_QUIET=1` hides the note; `MYCEL_LITE=0` forces the Node build for every run.
The two runtimes gave the same stdout, stderr and exit code on 156 sample programs in the differential test (`lang/lite/difftest.mjs`).

