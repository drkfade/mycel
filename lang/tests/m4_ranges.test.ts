import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { check, run } from "../src/host";
import { format } from "../src/fmt";
import { migrateSource } from "../src/migrate";

async function out(source: string): Promise<string> {
  const r = await run({ source, inclusiveRanges: true });
  assert.equal(r.ok, true, r.error?.human);
  return r.output.trimEnd();
}

test("M4 1: a..b includes both ends (-2..100 prints 103 numbers, 1..100 ends at 100)", async () => {
  const neg = await out(`
var items: [Int] = []
for i in -2..100 { items.push(i) }
print(items.length, items[0], items[-1])
`);
  assert.equal(neg, "103 -2 100");

  const hundred = await out(`
var last = 0
for i in 1..100 { last = i }
print(last, (1..100).length, (1..100).hi, (1..100).last)
`);
  assert.equal(hundred, "100 100 100 100");
});

test("M4 2: empty range when a > b and (a..b).reversed() counts down", async () => {
  const res = await out(`
var count = 0
for i in 5..1 { count += 1 }
let r = 5..1
print(count, r.isEmpty, r.length, r.toArray())
print((1..5).reversed())
print((5..1).reversed())
`);
  assert.equal(res, "0 true 0 []\n[5, 4, 3, 2, 1]\n[]");
});

test("M4 3: list.indices (0..length-1) including empty list", async () => {
  const res = await out(`
let xs = ["a", "b", "c"]
var out: [String] = []
for i in xs.indices { out.push(f"{i}:{xs[i]}") }
let empty: [Int] = []
var emptyCount = 0
for i in empty.indices { emptyCount += 1 }
print(out, xs.indices, empty.indices.isEmpty, emptyCount)
`);
  assert.equal(res, '["0:a", "1:b", "2:c"] 0..2 true 0');
});

test("M4 4: patterns and `in` include both ends", async () => {
  const res = await out(`
fn bucket(x: Int) -> String => when x {
  -5..-1 => "neg"
  0 => "zero"
  1..9 => "digit"
  _ => "big"
}
print(bucket(-5), bucket(-1), bucket(1), bucket(9), bucket(10))
print(-2 in -5..0, 9 in 1..9, 10 in 1..9, 3 in 5..1)
`);
  assert.equal(res, "neg neg digit digit big\ntrue true false false");
});

test("M4 5: a..=b is retired with W0222 warning + ExactFix, and errors under legacyWords: error", async () => {
  const c = check({ source: `# mycel: ranges=inclusive\nfor i in 1..=5 { print(i) }\n` });
  assert.equal(c.errors, 0, c.text);
  assert.equal(c.warnings, 1, c.text);
  assert.equal(c.diagnostics[0].code, "W0222");
  assert.equal(c.diagnostics[0].fix?.replacement, "..");

  const e = check({ source: `# mycel: ranges=inclusive\nfor i in 1..=5 { print(i) }\n`, legacyWords: "error" });
  assert.equal(e.ok, false);
  assert.equal(e.diagnostics[0].code, "W0222");

  const r = await out(`for i in 1..=3 { print(i) }`);
  assert.equal(r, "1\n2\n3");
});

test("M4 6: fmt --fix (migrateSource) rewrites exclusive a..b, 0..x.length/len(x), a..=b, and pattern ranges idempotently", () => {
  const old = `let xs = [10, 20, 30]
for i in 0..xs.length { print(xs[i]) }
for j in 0..len(xs) { print(xs[j]) }
for k in 0..5 { print(k) }
for m in 1..=4 { print(m) }
let label = when 9 {
  1..9 => "small"
  _ => "big"
}
`;
  const migrated = format(migrateSource(old));
  assert.match(migrated, /^# mycel: ranges=inclusive\n/);
  assert.match(migrated, /for i in xs\.indices/);
  assert.match(migrated, /for j in xs\.indices/);
  assert.match(migrated, /for k in 0\.\.5 - 1/);
  assert.match(migrated, /for m in 1\.\.4/);
  assert.match(migrated, /1\.\.8 => "small"/);
  assert.equal(format(migrateSource(migrated)), migrated);
});

test("M4 7: un-migrated file emits W0223; marker or ply.json ranges=inclusive silences it", () => {
  const unmarked = check({ source: `for i in 1..5 { print(i) }\n`, file: "old.myc" });
  assert.equal(unmarked.errors, 0, unmarked.text);
  assert.equal(unmarked.warnings, 1, unmarked.text);
  assert.equal(unmarked.diagnostics[0].code, "W0223");

  const marked = check({ source: `# mycel: ranges=inclusive\nfor i in 1..5 { print(i) }\n`, file: "new.myc" });
  assert.equal(marked.errors, 0, marked.text);
  assert.equal(marked.warnings, 0, marked.text);

  const pkgMarked = check({ source: `for i in 1..5 { print(i) }\n`, file: "src/main.myc", inclusiveRanges: true });
  assert.equal(pkgMarked.errors, 0, pkgMarked.text);
  assert.equal(pkgMarked.warnings, 0, pkgMarked.text);
});

test("M4 8: native C backend matches JS for -2..100, 1..100, list.indices, empty range, and reversed()", { skip: process.platform === "win32" ? "native C backend targets macOS/Linux" : false }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-m4-native-"));
  try {
    const file = path.join(dir, "m4.myc");
    const exe = path.join(dir, "m4");
    const src = `# mycel: ranges=inclusive
var neg: [Int] = []
for i in -2..100 { neg.push(i) }
print(neg.length, neg[0], neg[-1])
let xs = [10, 20, 30]
for i in xs.indices { write(f"{i}:{xs[i]} ") }
print("")
print((5..1).toArray(), (1..4).reversed(), 100 in 1..100)
`;
    fs.writeFileSync(file, src);
    const { build: buildNative } = require(path.resolve(__dirname, "..", "..", "native", "compiler.cjs"));
    buildNative(file, exe);
    const nat = execFileSync(exe, [], { encoding: "utf8", cwd: dir });
    const js = await out(src);
    assert.equal(nat.trimEnd(), js);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
