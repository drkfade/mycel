// M11: `List[T]` / `Array<T>` / `Vec<T>` / `T[]` / `Dict[K, V]` / `HashMap<K, V>` in type positions get ONE precise error with the
// Mycel spelling as a SAFE fix (applied by -ac/-aac), and never "has no body" when a body exists.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { check } from "../src/host";
import { classifyFix } from "../src/diag";
import { Confirmer, Prompter } from "../src/confirm";
import { applyCorrections } from "../src/corrections";

const errs = (source: string) => check({ source, file: "t.myc" }).diagnostics.filter((d) => d.severity === "error");
const quiet: Prompter = { interactive: false, say: () => {}, ask: async () => null };

// [habit spelling, Mycel spelling]
const FORMS: [string, string][] = [
  ["List[Int]", "[Int]"], ["list[Int]", "[Int]"], ["Array<Int>", "[Int]"], ["array<Int>", "[Int]"], ["Vec<Int>", "[Int]"],
  ["Int[]", "[Int]"], ["List[List[Bool]]", "[[Bool]]"], ["Array<Vec<Int>>", "[[Int]]"], ["Int[][]", "[[Int]]"], ["Vec<String>?", "[String]"],
  ["Dict[String, Int]", "{String: Int}"], ["dict[String, Int]", "{String: Int}"], ["Map<String, Int>", "{String: Int}"],
  ["HashMap<String, Int>", "{String: Int}"], ["Dict[String, List[Int]]", "{String: [Int]}"], ["List[Dict[String, Int]]", "[{String: Int}]"],
];
const POSITIONS: [string, (t: string) => string][] = [
  ["return type", (t) => `fn f() -> ${t} {\n  return nil\n}\n`],
  ["param", (t) => `fn f(xs: ${t}) {\n  print(xs)\n}\n`],
  ["let annotation", (t) => `let xs: ${t} = nil\nprint(xs)\n`],
  ["var annotation", (t) => `var xs: ${t} = nil\nprint(xs)\n`],
  ["field", (t) => `class Box {\n  var items: ${t}\n}\n`],
];

for (const [pos, make] of POSITIONS) for (const [habit, want] of FORMS) {
  test(`M11 ${pos}: ${habit} -> ${want}`, () => {
    const e = errs(make(habit));
    assert.equal(e.length, 1, `one error, got ${e.map((d) => d.message).join(" | ")}`);
    assert.doesNotMatch(e[0].message, /no body/);
    assert.ok(e[0].message.includes(`\`${want}\``), `did-you-mean ${want}; said: ${e[0].message}`);
    assert.equal(e[0].fix?.replacement, want);
    assert.equal(classifyFix(e[0].code, { ...e[0].fix!, original: habit }), "safe");
  });
}

test("M11: -ac applies the habit fix and the program then compiles", async () => {
  const text = `fn empty() -> List[List[Bool]] {\n  return []\n}\nlet m: HashMap<String, Vec<Int>> = {}\nprint(m)\n`;
  const r = await applyCorrections({ text, file: "t.myc", count: "all", confirm: new Confirmer(quiet, false), say: () => {}, check: (t) => check({ source: t, file: "t.myc" }).diagnostics });
  assert.equal(r.text, `fn empty() -> [[Bool]] {\n  return []\n}\nlet m: {String: [Int]} = {}\nprint(m)\n`);
});

test("M11: a type the program declares itself is not a habit", () => {
  assert.deepEqual(errs(`class Vec<T> {\n  var items: [T]\n}\nfn f(v: Vec<Int>) {\n  print(v)\n}\n`).map((d) => d.message), []);
});

test("M11: nested generics closed by `>>` parse (they did not before)", () => {
  assert.deepEqual(errs(`class Box<T> {\n  var v: T\n}\nfn f(b: Box<Box<Int>>) {\n  print(b)\n}\n`).map((d) => d.message), []);
});

test("M11: a function with a body never says 'has no body'", () => {
  for (const [habit] of FORMS) for (const [, make] of POSITIONS) for (const d of errs(make(habit))) assert.doesNotMatch(d.message, /no body/);
});
