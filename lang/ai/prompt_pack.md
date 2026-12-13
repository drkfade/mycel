# Mycel prompt pack (5 worked examples)

Paste this whole file before a coding request. It is for a language you have probably never seen: Mycel (`.myc`, 0.4.0-alpha).
Study the examples, copy their shapes, and do not borrow syntax from Python, JavaScript or Rust where the examples differ.

Every example below was run with the repo's `mycel` CLI by `lang/ai/check-ai-pack.mjs`: `mycel check` reports no problems and
`mycel run` prints exactly the output shown. If you edit an example, re-run that check.

## Rules that differ from other languages

- Blocks use `{ }`, never `:` or indentation. Statements are separated by a newline or `;`. Comments start with `#`.
- `let` is fixed, `var` can change. Functions are `fn name(a: Int) -> Int { ... }` or `fn name(a: Int) => expr`.
- Text is `"double quotes"` with `f"hello {name}"`; single quotes hold exactly one character.
- Use `and`, `or`, `not`; `if c { a } else { b }` is also a value; `else if`, never `elif`.
- Beginner words: `when` (match), `stop` (break), `skip` (continue), `fail` (throw), `choice` (enum), `record` (struct),
  `new(...)` (constructor), `contract` (interface), `nil` (no value), `x else fallback` (default), `then` (pipe).
  The old spellings still run but warn; never write them.
- `/` always gives a Float; `//` is whole-number division. `a..b` includes both ends (`1..3` is 1, 2, 3).

## 1. Values, loops, inclusive ranges, `show`, `*%`

`a..b` includes BOTH ends. Put `# mycel: ranges=inclusive` on the first line of any file that uses a range. `show x` prints `x = value`. `a *% b` is what percent `a` is of `b`.

```mycel
# mycel: ranges=inclusive
# Names, numbers, loops. a..b includes BOTH ends.
let name = "Mycel"
var total = 0
for n in 1..5 {
  total += n
}
print(f"Hello, {name}! 1..5 adds up to {total}")
show total
let share = 30 *% 200
print(f"30 is {share}% of 200")
let nums = [3, 1, 2]
for i in nums.indices {
  print(i, nums[i])
}
```

Output:

```text
Hello, Mycel! 1..5 adds up to 15
total = 15
30 is 15.0% of 200
0 3
1 1
2 2
```

## 2. Functions, `when`, optionals and the `else` fallback

`when` is the match word and is an expression. `T?` may be `nil`; `x else fallback` supplies a default; `if let name = maybe { ... }` unwraps.

```mycel
# mycel: ranges=inclusive
# Functions, an optional with a fallback, and when.
fn grade(score: Int) -> String {
  return when score {
    90..100 => "A"
    80..89 => "B"
    _ => "keep going"
  }
}

fn firstWord(text: String) -> String? {
  if text.isEmpty { return nil }
  return text.split(" ")[0]
}

print(grade(85), grade(40))
print(firstWord("") else "no words")
if let word = firstWord("hello world") {
  print(f"first: {word}")
}
```

Output:

```text
B keep going
no words
first: hello
```

## 3. Errors: `fail`, `try ... else e`

`fail Error("...")` raises. `try { ... } else e { ... }` handles any failure (`catch e: Type { }` for one type, `always { }` for cleanup). `try expr` gives a `Result` whose `.value` is `nil` on failure.

```mycel
# Errors are values. `fail` raises one; try ... else e handles it.
fn parseAge(text: String) -> Int {
  let age = text.toInt()
  if age == nil { fail Error(f"'{text}' is not a number") }
  if age < 0 { fail Error("age cannot be negative") }
  return age
}

for text in ["25", "abc", "-4"] {
  try {
    print(f"{text} -> {parseAge(text)}")
  } else e {
    print(f"{text} failed: {e.message}")
  }
}
let safe = try parseAge("x")
print(safe.value else -1)
```

Output:

```text
25 -> 25
abc failed: 'abc' is not a number
-4 failed: age cannot be negative
-1
```

## 4. `record`, `choice`, `extend`

`record` is an immutable value type (`.with(y: 5)` copies it). `choice` variants carry data and are read with `when` and `.Variant(...)` patterns. `extend Type { fn ... }` adds methods; `self` is the receiver.

```mycel
# record, choice, contract, extend
record Point { let x: Int, y: Int }

choice Shape {
  Circle(radius: Float)
  Rect(width: Float, height: Float)
}

fn area(shape: Shape) -> Float {
  return when shape {
    .Circle(r) => 3.14159 * r * r
    .Rect(w, h) => w * h
  }
}

extend String {
  fn shout() => self.upper() + "!"
}

let p = Point(x: 1, y: 2).with(y: 5)
print(p.x, p.y)
print(area(.Rect(width: 2.0, height: 3.5)))
print("hey".shout())
```

Output:

```text
1 5
7.0
HEY!
```

## 5. Maps, list comprehensions, `then` pipes

Maps are `{"k": v}`; a missing key is `nil`, so `m["k"] else 0`. `for k, v in map` walks pairs. `a then f()` pipes. Lists grow with `push`. `Name: Type` annotates (`var xs: [String] = []`).

```mycel
# mycel: ranges=inclusive
# Collections, comprehensions, pipes (then), maps
let scores = {"ana": 90, "bo": 72}
scores["cy"] = 85
var names: [String] = []
for name, score in scores {
  if score >= 80 { names.push(name) }
}
print(names)
let squares = [n * n for n in 1..5 if n % 2 == 1]
print(squares)
let total = squares then sum()
print(total)
print(scores["zed"] else 0)
```

Output:

```text
["ana", "cy"]
[1, 9, 25]
35
0
```

## Check before you answer

1. Every `{` has its `}`; no `:` after a condition or function header.
2. Loops are `for x in xs { }` / `for i in 0..9 { }` / `while c { }`; ranges include both ends.
3. Use `fn`, `let`/`var`, `when`, `fail`, `nil` — not `def`, `const`, `match`, `throw`, `None`.
4. Run `mycel check file.myc` (then `mycel run file.myc`) and fix what it says: its messages name the Mycel spelling.
