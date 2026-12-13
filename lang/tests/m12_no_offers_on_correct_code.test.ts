import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

const CLI = path.resolve(__dirname, "../src/cli.js");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-m12-"));
let n = 0;
function cli(text: string) {
  const f = path.join(scratch, `f${n++}.olx`);
  fs.writeFileSync(f, text);
  const r = spawnSync(process.execPath, [CLI, "run", f, "-aac"], { encoding: "utf8", input: "", timeout: 30000 });
  return { out: r.stdout, err: r.stderr, code: r.status };
}

// the shape of ~/claude-corner/life.olx: `1..H` rows, `0..H - 1` already inclusive, and a still-accepted `continue`
const LIFE = `let H = 3
var rows = 0
for y in 1..H { rows = rows + 1 }
for y in 0..H - 1 {
  if y == 1 { continue }
  print(y)
}
print(rows)
`;

test("M12: correct, running code gets zero offers under -aac (1..N, inclusive-style file, continue)", () => {
  const r = cli(LIFE);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.err, /NOT applied|range migration|continue -> skip/);
  assert.equal(r.out, "0\n2\n3\n");
});

test("M12: a lone `1..N` range is never offered the migration", () => {
  const r = cli(`for i in 1..3 { print(i) }\n`);
  assert.doesNotMatch(r.err, /range migration/);
  assert.equal(r.out, "1\n2\n3\n");
});

test("M12: genuinely old-style `0..n` still gets the range offer", () => {
  const r = cli(`for i in 0..3 { print(i) }\n`);
  assert.match(r.err, /range migration/);
});
