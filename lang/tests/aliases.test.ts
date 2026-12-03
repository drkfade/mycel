import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { check, compile } from "../src/host";
import { migrateSource } from "../src/migrate";
import { format } from "../src/fmt";
import { explain } from "../src/explain";
import { out, spawnCli } from "./helpers";

const cli = path.resolve(__dirname, "../../bin/mycel");

test("M1: all 13 new keywords + nil work cleanly with zero warnings", async () => {
  const src = `# mycel: ranges=inclusive
contract Greeter {
  fn greet() -> String
}
choice Mode { Fast, Safe }
record Pair {
  let a: Int
  let b: Int
}
class Base: Greeter {
  let name: String
  shared let tag: String = "B"
  new(name: String) {
    self.name = name
  }
  fn greet() -> String => f"hi {self.name}"
}
class Sub: Base {
  new(name: String) {
    parent.new(name)
  }
  replace fn greet() -> String => parent.greet() + "!"
}
public fn runDemo() -> String {
  let m: Mode = .Fast
  let w = when m {
    .Fast => 1
    .Safe => 2
  }
  var sum = 0
  for i in 0..5 {
    if i == 1 { skip }
    if i == 4 { stop }
    sum += i
  }
  var cleaned = false
  try {
    fail Error("boom")
  } else e {
    sum += len(e.message)
  } always {
    cleaned = true
  }
  let p = Pair(a: w, b: sum)
  let opt: Int? = nil
  return f"{Sub(name: "Ada").greet()} {Base.tag} {p.a} {p.b} {cleaned} {opt}"
}
print(runDemo())
`;
  const c = check({ source: src });
  assert.equal(c.errors, 0, c.text);
  assert.equal(c.diagnostics.length, 0, c.text);
  assert.equal(await out(src), "hi Ada! B 1 9 true nil");
});

test("M1: all legacy words compile with exact warnings and fixes, and retire under legacyWords: error", async () => {
  const cases: [string, string, string][] = [
    ["match", "when", "let x = match 1 { 1 => 2, _ => 3 }"],
    ["break", "stop", "for i in 0..3 { if i == 1 { break } }"],
    ["continue", "skip", "for i in 0..3 { if i == 1 { continue } }"],
    ["throw", "fail", 'try { throw Error("x") } else _ { }'],
    ["raise", "fail", 'try { raise Error("x") } else _ { }'],
    ["pub", "public", "pub fn f() -> Int => 1"],
    ["enum", "choice", "enum E { A, B }"],
    ["struct", "record", "struct P { let x: Int }"],
    ["init", "new", "class C { let x: Int\ninit(x: Int) { self.x = x } }"],
    ["finally", "always", "try { print(1) } finally { print(2) }"],
    ["interface", "contract", "interface I { fn f() -> Int }"],
    ["super", "parent", "class A { fn f() -> Int => 1 }\nclass B: A { replace fn f() -> Int => super.f() }"],
    ["static", "shared", "class C { static let x: Int = 1 }"],
    ["override", "replace", "class A { fn f() -> Int => 1 }\nclass B: A { override fn f() -> Int => 2 }"],
    ["None", "nil", "let x: Int? = None"],
    ["null", "nil", "let x: Int? = null"],
  ];
  for (const [oldWord, newWord, code] of cases) {
    const c = check({ source: code });
    assert.equal(c.errors, 0, `${oldWord}: ${c.text}`);
    const w = c.diagnostics.find((d) => d.message.includes(`\`${oldWord}\` is the old word`));
    assert.ok(w, `expected legacy warning for ${oldWord}, got: ${JSON.stringify(c.diagnostics)}`);
    assert.equal(w.severity, "warning");
    assert.ok(w.message.includes(`Mycel says \`${newWord}\``), w.message);
    assert.ok(w.fix, `expected exact fix for ${oldWord}`);
    assert.equal(w.fix.original, oldWord);
    assert.equal(w.fix.replacement, newWord);

    // Retirement switch: legacyWords: "error" turns the warning into an error.
    const retired = check({ source: code, legacyWords: "error" });
    assert.ok(retired.errors >= 1, `expected error under legacyWords: "error" for ${oldWord}`);
  }
});

test("M1: ply.json legacyWords: error rejects old words via CLI", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mycel-legacy-"));
  try {
    writeFileSync(path.join(dir, "ply.json"), JSON.stringify({ name: "legtest", version: "0.1.0", legacyWords: "error" }));
    writeFileSync(path.join(dir, "src/main.myc"), "");
  } catch {
    // create src dir
  }
  const srcDir = path.join(dir, "src");
  require("node:fs").mkdirSync(srcDir, { recursive: true });
  const mainFile = path.join(srcDir, "main.myc");
  writeFileSync(mainFile, "struct P { let x: Int }\nprint(P(x: 1).x)\n");
  try {
    const res = spawnCli(cli, ["check", mainFile], { encoding: "utf8" });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr + res.stdout, /`struct` is the old word — Mycel says `record`/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("M1: fmt --fix rewrites old words to new words while preserving strings and comments", () => {
  const oldCode = `# struct match break in comment
pub enum Color { Red, Blue }
pub class Box {
  let c: Color
  init(c: Color) { self.c = c }
  static fn zero() -> Int => 0
}
class Base { fn f() -> Int => 1 }
class Sub: Base {
  override fn f() -> Int => super.f()
}
let s = "struct enum match break continue throw pub init finally interface super static override None null"
let x: Int? = None
let y: Int? = null
for i in 0..3 {
  if i == 0 { continue }
  if i == 2 { break }
}
let n = match 1 { 1 => 10, _ => 20 }
try {
  throw Error("oops")
} catch e {
  print(e.message)
} finally {
  print(s, x, y, n)
}
`;
  const fixed = format(migrateSource(oldCode));
  assert.ok(fixed.includes("# struct match break in comment"));
  assert.ok(fixed.includes('let s = "struct enum match break continue throw pub init finally interface super static override None null"'));
  assert.ok(fixed.includes("public choice Color"));
  assert.ok(fixed.includes("public class Box"));
  assert.ok(fixed.includes("new(c: Color)"));
  assert.ok(fixed.includes("shared fn zero()"));
  assert.ok(fixed.includes("replace fn f() -> Int => parent.f()"));
  assert.ok(fixed.includes("let x: Int? = nil"));
  assert.ok(fixed.includes("let y: Int? = nil"));
  assert.ok(fixed.includes("skip"));
  assert.ok(fixed.includes("stop"));
  assert.ok(fixed.includes("when 1"));
  assert.ok(fixed.includes('fail Error("oops")'));
  assert.ok(fixed.includes("always {"));
  const c = check({ source: fixed });
  assert.equal(c.errors, 0, c.text);
  assert.equal(c.diagnostics.length, 0, c.text);
});

test("M1: try { ... } else e { ... } catch-all on error + always + Python else diagnostic", async () => {
  const src = `
class MyErr: Error { }
var log: [String] = []
try {
  fail Error("other")
} catch e: MyErr {
  log.push("typed:" + e.message)
} else e {
  log.push("else:" + e.message)
} always {
  log.push("always")
}
print(log.join(","))
`;
  assert.equal(await out(src), "else:other,always");

  const pyElse = check({ source: `try {\n  print(1)\n} catch e: Error {\n  print(e)\n} else:\n  print("ok")` });
  assert.ok(pyElse.errors >= 1);
  assert.match(pyElse.text, /in Mycel `else` in `try` runs on error, unlike Python's `else:`/);

  const badOrder = check({ source: `try { print(1) } else e { print(e) } catch e: Error { print(e) }` });
  assert.ok(badOrder.errors >= 1);
  assert.match(badOrder.text, /`else` in `try` must be the last error arm/);
});

test("M1: try as a value (Result) and Result-as-Bool in every Bool context + ambiguous Bool warning", async () => {
  const src = `
fn save(ok: Bool) -> String {
  if not ok { fail Error("disk full") }
  return "saved-ok"
}

let saved = try { save(true) }
let failed = try { save(false) }

print(saved.value else "none", saved.error == nil)
print(failed.value == nil, failed.error?.message else "noerr")

# if saved / if not failed
if saved { print("if-ok") }
if not failed { print("not-fail") }

# saved == true / failed == false
if saved == true and failed == false { print("eq-bool") }

# and / or
if saved and not failed { print("and-ok") }
if failed or saved { print("or-ok") }

# while
var tries = 0
while saved and tries < 1 {
  tries += 1
  print("while-ok")
}

# assigning to Bool, passing to Bool param, if-expr
let b: Bool = saved
fn takeBool(x: Bool) -> String => if x { "param-ok" } else { "param-err" }
print(b, takeBool(failed), if saved { "tern-ok" } else { "tern-err" })
`;
  const c = check({ source: src });
  assert.equal(c.errors, 0, c.text);
  assert.equal(c.diagnostics.length, 0, c.text);
  assert.equal(await out(src), [
    "saved-ok true",
    "true disk full",
    "if-ok",
    "not-fail",
    "eq-bool",
    "and-ok",
    "or-ok",
    "while-ok",
    "true param-err tern-ok",
  ].join("\n"));

  // Ambiguous Bool case: try body returns Bool, using Result as Bool warns once and suggests .value
  const ambig = `
fn checkFlag() -> Bool => false
let res = try { checkFlag() }
if res { print("went through") }
`;
  const ac = check({ source: ambig });
  assert.equal(ac.errors, 0, ac.text);
  const w = ac.diagnostics.filter((d) => d.code === "W0303");
  assert.equal(w.length, 1, ac.text);
  assert.match(w[0].suggestion ?? "", /res\.value/);
  assert.equal(await out(ambig), "went through");
});

test("M1: contextual identifier safety for all 13 new words", async () => {
  const src = `
class Server {
  fn stop() -> String => "stopped"
}
fn fail(msg: String) -> String => "fn:" + msg
let when = 1
let stop = 2
let skip = 3
let public = 4
let choice = 5
let record = 6
let new = 7
let always = 8
let contract = 9
let parent = "dir"
let shared = 10
let replace = "ab".replace("a", with: "x")
print(when, stop, skip, fail("ok"), public, choice, record, new, always, contract, parent.upper(), shared, replace, Server().stop())
`;
  const c = check({ source: src });
  assert.equal(c.errors, 0, c.text);
  assert.equal(await out(src), "1 2 3 fn:ok 4 5 6 7 8 9 DIR 10 xb stopped");
});

test("M1: mycel explain entries cover all new words and warning codes", () => {
  for (const topic of ["when", "stop", "skip", "fail", "public", "choice", "record", "new", "always", "contract", "parent", "shared", "replace", "try", "else", "none", "null", "and", "or", "not", "then", "give"]) {
    const text = explain(topic);
    assert.ok(text, `missing explain entry for ${topic}`);
  }
  for (const code of ["W0203", "W0204", "W0205", "W0206", "W0207", "W0208", "W0209", "W0210", "W0211", "W0212", "W0213", "W0214", "W0215", "W0216", "W0217", "W0218", "W0219", "W0220", "W0221", "W0303"]) {
    const text = explain(code);
    assert.ok(text, `missing explain entry for ${code}`);
  }
});

test("M1 rev2: and/or/not, else (coalesce), then (pipe), give/give* work cleanly with zero warnings; postfix ! kept", async () => {
  const src = `
fn trim(s: String) -> String => s.trim()
fn upper(s: String) -> String => s.upper()
fn wrap(s: String, side: String) -> String => side + s + side

let opt: String? = "  hi  "
let none: String? = nil
let shown = none else "guest"
let chained = none else nil else "fallback"
let piped = opt!
  then trim
  then upper
  then wrap("*")
let logic = (true and not false) or false
let mem = 2 not in [1, 3]
let py = "yes" if logic else "no"
let condElse: Bool? = true
var ran = false
if condElse else false { ran = true }

gen fn nums() -> Gen<Int> {
  give 10
  give* [20, 30]
}
let give = "contextual-ok"
print(shown, chained, piped, logic, mem, py, ran, [x for x in nums()].join(","), give)
`;
  const c = check({ source: src });
  assert.equal(c.errors, 0, c.text);
  assert.equal(c.diagnostics.length, 0, c.text);
  assert.equal(await out(src), "guest fallback *HI* true true yes true 10,20,30 contextual-ok");

  // `if a else b` without `{ ... }` is a clear syntax error (missing `{`), not silently misparsed.
  const badIf = check({ source: `let a = true\nlet b = false\nif a else b` });
  assert.ok(badIf.errors >= 1);
});

test("M1 rev2: old operators (&&, ||, !, ??, |>, ternary ?:, yield) warn + fix + migrate + retire under legacyWords: error", async () => {
  const cases: [string, string, string][] = [
    ["&&", "and", "print(true && false)"],
    ["||", "or", "print(true || false)"],
    ["!", "not", "print(!false)"],
    ["??", "else", 'let x: String? = nil\nprint(x ?? "guest")'],
    ["|>", "then", 'fn inc(n: Int) -> Int => n + 1\nprint(1 |> inc)'],
    ["yield", "give", 'gen fn g() -> Gen<Int> { yield 1 }\nprint([x for x in g()][0])'],
  ];
  for (const [oldTok, newTok, code] of cases) {
    const c = check({ source: code });
    assert.equal(c.errors, 0, `${oldTok}: ${c.text}`);
    const w = c.diagnostics.find((d) => d.message.includes(`\`${oldTok}\` is the old word`));
    assert.ok(w, `expected legacy warning for ${oldTok}, got: ${c.text}`);
    assert.equal(w.severity, "warning");
    assert.ok(w.message.includes(`Mycel says \`${newTok}\``), w.message);
    assert.ok(w.fix, `expected exact fix for ${oldTok}`);

    const retired = check({ source: code, legacyWords: "error" });
    assert.ok(retired.errors >= 1, `expected error under legacyWords: "error" for ${oldTok}`);
  }

  // Ternary retirement + nested ternary migration
  const ternCode = `let a = true\nlet b = false\nprint(a ? (b ? 1 : 2) : 3)`;
  const tc = check({ source: ternCode });
  assert.equal(tc.errors, 0, tc.text);
  assert.ok(tc.diagnostics.some((d) => d.code === "W0220" && d.severity === "warning"), tc.text);
  const tretired = check({ source: ternCode, legacyWords: "error" });
  assert.ok(tretired.errors >= 1);

  const oldAll = `
fn inc(x: Int) -> Int => x + 1
let a: String? = nil
let b = a ?? "guest"
let c = 1 |> inc
let d = !false && (true || false)
let e = d ? (false ? 1 : 2) : 3
gen fn g() -> Gen<Int> {
  yield 1
  yield* [2]
}
print(b, c, d, e, [x for x in g()].join(","))
`;
  const fixed = format(migrateSource(oldAll));
  assert.ok(!fixed.includes("??") && !fixed.includes("|>") && !fixed.includes("&&") && !fixed.includes("||") && !fixed.includes("yield"), fixed);
  const fc = check({ source: fixed });
  assert.equal(fc.errors, 0, fc.text);
  assert.equal(fc.diagnostics.length, 0, fc.text);
  assert.equal(await out(fixed), "guest 2 true 2 1,2");
});

test("M2 rev2: else coalescing precedence, short-circuiting, a if c else b with parens, and if..else..else", async () => {
  const src = `
var hits = 0
fn bump(v: String?) -> String? {
  hits += 1
  return v
}
# Right-associative chaining: (nil else nil) vs nil else (expr)
let a: String? = nil
let b: String? = "second"
let c = a else bump(b) else bump("third")
# Precedence: else (3) < + (13) and else (3) < or (4) and then (1) < else (3)
let n: Int? = nil
let sum = n else 1 + 2
let flag: Bool? = nil
let logic = flag else false or true
fn dbl(x: Int) -> Int => x * 2
let piped = n else 5 then dbl
# Python a if c else b with parenthesized else inside condition
let opt: Bool? = nil
let py = "yes" if (opt else false) else "no"
# Optional ? and force-unwrap ! keep zero warnings
let x: Int? = 42
let y = x! + 1
print(c, hits, sum, logic, piped, py, y)
`;
  const c = check({ source: src });
  assert.equal(c.errors, 0, c.text);
  assert.equal(c.diagnostics.length, 0, c.text);
  assert.equal(await out(src), "second 1 3 true 10 no 43");

  // `if ... then ...` still produces the friendly E0101 error
  const ifThen = check({ source: `if true then print(1)` });
  assert.ok(ifThen.errors >= 1);
  assert.match(ifThen.text, /`if \.\.\. then \.\.\.` is not Mycel syntax/);
});

test("M2 rev2: unspaced &&, ||, ??, |>, ! migrate cleanly without fusing tokens", async () => {
  const unspaced = `
fn inc(n: Int) -> Int => n + 1
let s: String? = nil
let a = s??"guest"
let b = 1|>inc
let c = !false&&true||false
print(a, b, c)
`;
  const fixed = format(migrateSource(unspaced));
  const fc = check({ source: fixed });
  assert.equal(fc.errors, 0, fc.text);
  assert.equal(fc.diagnostics.length, 0, fc.text);
  assert.equal(await out(fixed), "guest 2 true");
});

test("F2: std warnings are hidden for Windows-style backslash paths too (CI run 46997467379)", async () => {
  const { isStdWarning } = await import("../src/host");
  const mk = (name: string, severity: "warning" | "error" = "warning") => ({ severity, code: "W0103", message: "m", span: { src: { name, text: "" }, start: 0, end: 0 } }) as any;
  assert.equal(isStdWarning(mk("/opt/mycel/lang/std/prelude.olx")), true);
  assert.equal(isStdWarning(mk("D:\\a\\mycel\\mycel\\lang\\std\\prelude.olx")), true);
  assert.equal(isStdWarning(mk("D:\\proj\\src\\main.myc")), false);
  assert.equal(isStdWarning(mk("D:\\a\\std\\prelude.olx", "error")), false);
});
