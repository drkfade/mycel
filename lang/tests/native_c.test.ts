import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as cp from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const LANG_ROOT = path.resolve(__dirname, "..", "..");
const MYCEL = path.join(LANG_ROOT, "bin", "mycel");
// The C backend uses POSIX getline/ssize_t and builds extensionless binaries; it targets macOS/Linux (the JS backend is the Windows path).
const NO_NATIVE = process.platform === "win32" ? "native C backend targets macOS/Linux" : false;
const COMPILER = path.join(LANG_ROOT, "native", "compiler.cjs");

test("native: differential test suite (examples + learn samples) matches mycel run", { skip: NO_NATIVE }, () => {
  const res = cp.spawnSync(process.execPath, [path.join(LANG_ROOT, "native", "test.cjs")], {
    cwd: LANG_ROOT,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(res.status, 0, res.stdout + res.stderr);
});

test("native: CLI mycel build --native and mycel run --native work", { skip: NO_NATIVE }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-cli-native-"));
  try {
    const src = path.join(dir, "hi.myc");
    const exe = path.join(dir, "hi");
    fs.writeFileSync(src, 'let xs = [1, 2, 3]\nprint(xs.map((x) => x * 10))\n');
    const b = cp.spawnSync(MYCEL, ["build", "--native", "-o", exe, src], { cwd: LANG_ROOT, encoding: "utf8" });
    assert.equal(b.status, 0, b.stderr);
    const e = cp.spawnSync(exe, [], { encoding: "utf8" });
    assert.equal(e.status, 0, e.stderr);
    assert.equal(e.stdout, "[10, 20, 30]\n");

    const r = cp.spawnSync(MYCEL, ["run", "--native", src], { cwd: LANG_ROOT, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "[10, 20, 30]\n");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("native: panic messages match JS runtime on division by zero and out-of-range", { skip: NO_NATIVE }, () => {
  const { build } = require(COMPILER);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-panic-native-"));
  try {
    const cases: Array<[string, string, RegExp]> = [
      ["div0.myc", "print(10 // 0)\n", /division by zero/i],
      ["oob.myc", "let xs = [1, 2]\nprint(xs[5])\n", /out of range/i],
    ];
    for (const [name, code, pat] of cases) {
      const src = path.join(dir, name);
      const exe = path.join(dir, name + ".bin");
      fs.writeFileSync(src, code);
      build(src, exe);
      const j = cp.spawnSync(MYCEL, ["run", src], { cwd: LANG_ROOT, encoding: "utf8" });
      const n = cp.spawnSync(exe, [], { encoding: "utf8" });
      assert.notEqual(j.status, 0);
      assert.notEqual(n.status, 0);
      assert.match(j.stderr, pat);
      assert.match(n.stderr, pat);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
