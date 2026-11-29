// round(x, digits): the beginner-facing way to tidy a float (the receipt challenge printed 14.850000000000001).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("round(x, digits) rounds to decimal places; print and x.round() are unchanged", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "myc-round-"));
  const f = path.join(dir, "main.myc");
  fs.writeFileSync(f, 'x = 13.5 * 1.1\nprint(round(x, 2))\nprint(round(2.675, 2), round(-1.005, 2), round(7.5), x.round())\nprint(x)\n');
  const out = execFileSync(path.join(__dirname, "..", "..", "bin", "mycel"), ["run", f], { encoding: "utf8" });
  assert.equal(out, "14.85\n2.68 -1.01 8.0 15\n14.850000000000001\n");
});

test("round(x, digits) works for tiny and huge floats (exponent-form strings gave nan)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "myc-round-"));
  const f = path.join(dir, "main.myc");
  fs.writeFileSync(f, 'print(round(0.0000001234, 9), round(1e-7, 2), round(1e21, 2), round(-0.00000056, 7))\nprint(round(2.675, 2), round(-1.005, 2), round(5e-324, 2))\n');
  const out = execFileSync(path.join(__dirname, "..", "..", "bin", "mycel"), ["run", f], { encoding: "utf8" });
  assert.equal(out, "1.23e-7 0.0 1e+21 -6e-7\n2.68 -1.01 0.0\n");
});

test("round with negative digits rounds to tens and hundreds like Python", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "myc-round-neg-"));
  const f = path.join(dir, "main.myc");
  fs.writeFileSync(f, "print(round(1234.5678, -2), round(-1250.0, -2), round(55.0, -1))\n");
  const out = execFileSync(path.join(__dirname, "..", "..", "bin", "mycel"), ["run", f], { encoding: "utf8" });
  assert.equal(out, "1200.0 -1300.0 60.0\n");
});
