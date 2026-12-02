import { test } from "node:test";
import * as assert from "node:assert/strict";
import { exec, out, errors } from "./helpers";
import { format } from "../src/fmt";

test("P27 repeat counts once, accepts zero and negative counts, and supports loop control", async () => {
  const repeatSource = 'repeat 2 times { print("go") }\n';
  assert.equal(format(format(repeatSource)), format(repeatSource));
  assert.equal(await out('print("ha".repeat(2))'), "haha");
  assert.equal(await out(`let repeat = 4
print(repeat - 1)
repeat (1 + 1) times { print("twice") }`), "3\ntwice\ntwice");
  assert.equal(await out(`
var reads = 0
fn amount() -> Int { reads += 1; return 4 }
var sum = 0
repeat amount() times { sum += 1; if sum == 2 { continue } }
repeat 0 times { sum = 99 }
repeat -3 times { sum = 99 }
print(sum, reads)
var escaped = 0
outer: repeat 5 times { repeat 5 times { escaped += 1; break outer } }
print(escaped)`), "4 1\n1");
  assert.ok(errors("repeat 2.5 times { print(1) }").some(e => /expected Int, found Float/.test(e.message)));
});

test("P27 askInt retries invalid and out-of-range answers, validates bounds, and preserves EOF failure", async () => {
  const inputs = ["  nope ", "-1", "8", "+7"];
  let i = 0;
  const r = await exec(`let age = askInt("Age: ", min: 0, max: 7)\nprint(age + 1)`, { inputSync: () => inputs[i++] ?? null });
  assert.equal(r.ok, true, r.error?.human);
  assert.equal(r.output, "Age: Enter a whole number.\nAge: Enter a whole number at least 0\nAge: Enter a whole number at most 7\nAge: 8\n");
  const badBounds = await exec(`askInt("Age: ", min: 4, max: 2)`, { inputSync: () => { throw new Error("must not read"); } });
  assert.equal(badBounds.ok, false);
  assert.match(badBounds.error?.message ?? "", /min is greater than max/);
  const eof = await exec(`askInt("Age: ")`, { inputSync: () => null });
  assert.equal(eof.ok, false);
  assert.match(eof.error?.message ?? "", /no more input/);
});

test("P27 counts preserve first-seen key order and empty maps; groups retain a short tail", async () => {
  assert.equal(await out(`
let votes = ["red", "blue", "red", "green", "blue", "red"]
let tally = votes.counts()
print(tally.get("red", 0), tally.get("missing", 0), tally.keys)
let empty: [String] = []
print(empty.counts(), empty.groups(2))
print(["Ada", "Bo", "Cy", "Di", "Eli"].groups(2))`), "3 0 [\"red\", \"blue\", \"green\"]\n{} []\n[[\"Ada\", \"Bo\"], [\"Cy\", \"Di\"], [\"Eli\"]]");
  assert.match((await exec(`[1, 2].groups(0)`)).error?.message ?? "", /n must be at least 1/);
  assert.ok(errors(`[ [1], [1] ].counts()`).some(e => /cannot be a counts\(\) key/.test(e.message)));
});

test("P27 plural handles zero, one and negative counts; average is optional and stable near Int limits", async () => {
  assert.equal(await out(`
print(plural(0, "task", "tasks"), plural(1, "task", "tasks"), plural(-1, "task", "tasks"))
print([90, 72, 85].average() ?? 0.0)
let noScores: [Int] = []
print(noScores.average() ?? 0.0)
print([Int.maxValue, Int.maxValue].average() ?? 0.0)
print([Int.minValue, Int.maxValue].average() ?? 0.0)
print([1e308, 1e308].average() ?? 0.0)
  print([Float.infinity, Float.infinity].average() ?? 0.0)`), "tasks task tasks\n82.33333333333333\n0.0\n9223372036854776000\n-0.5\n1e+308\ninf");
  assert.ok(errors(`["a", "b"].average()`).some(e => /numeric items/.test(e.message)));
});
