import { test } from "node:test";
import * as assert from "node:assert/strict";
import { exec, out, errors } from "./helpers";
import { format } from "../src/fmt";

test("M3 1: show statement prints source text = value and stays contextual", async () => {
  const src = `
fn main() {
  let total = 42
  let a = 3
  let b = 4
  show total
  show a + b
  show (a + b) * 2
}
`;
  assert.equal(await out(src), "total = 42\na + b = 7\n(a + b) * 2 = 14");

  // Contextual: `show` as variable, parameter, and function name still works.
  const ctxSrc = `
fn show(x: Int) -> Int => x + 1
fn main() {
  let y = show(10)
  print(y)
}
`;
  assert.equal(await out(ctxSrc), "11");
  assert.equal(errors(ctxSrc).length, 0);
});

test("M3 2: .swap() on 2-tuples and lists, rejects 3-tuple and panics on out-of-range", async () => {
  const src = `
fn main() {
  let p = (1, "two")
  print(p.swap())
  let xs = [10, 20, 30]
  xs.swap(0, 2)
  print(xs)
  xs.swap(-1, 0)
  print(xs)
  xs.swap()
  print(xs)
  let e: [Int] = []
  e.swap()
  print(e)
}
`;
  assert.equal(await out(src), '("two", 1)\n[30, 20, 10]\n[10, 20, 30]\n[30, 20, 10]\n[]');
  // one argument is still an error (swap takes none or two)
  assert.ok(errors(`fn main() { var xs = [1, 2]\n xs.swap(1) }`).some((d: any) => d.code === "E0405"));

  // 3-tuple .swap() is a compile error
  const badTuple = `fn main() { print((1, 2, 3).swap()) }`;
  assert.ok(errors(badTuple).some((d: any) => /2-tuples/.test(d.message)));

  // Out-of-bounds list.swap() panics clearly
  const oob = await exec(`fn main() { let xs = [1, 2]\n xs.swap(0, 5) }`);
  assert.equal(oob.error?.kind, "panic");
  assert.match(oob.error!.message, /out of range/);
});

test("M3 3: percent literals (20% = 0.2 Float) and ambiguous-case errors", async () => {
  const src = `
fn main() {
  let p = 20%
  let price = 150
  print(p, price * 20%, 100 + 10%, 33.3%)
  print(20% + 5%)
  print([10%, 25%, 50%])
}
`;
  assert.equal(await out(src), "0.2 30.0 100.1 0.333\n0.25\n[0.1, 0.25, 0.5]");

  // Remainder with spaces still works
  assert.equal(await out(`fn main() { print(20 % 3) }`), "2");

  // Ambiguous cases must be clear compile errors with a fix
  for (const bad of ["let x = 20%3", "let x = 20 %3", "let x = 20% 3", "let x = 20%x"]) {
    const ds = errors(bad);
    assert.ok(ds.length > 0, `expected error for ${bad}`);
    assert.ok(ds.some((d: any) => /ambiguous `%`/.test(d.message) && d.fix), `expected ambiguous % error + fix for ${bad}: ${JSON.stringify(ds)}`);
  }
});

test("M3 4: a *% b returns Float percentage and panics on b == 0", async () => {
  const src = `
fn main() {
  print(10 *% 200)
  print(2 *% 4)
  print(18 *% 20)
  print(1 *% 3)
  print(1.5 *% 6.0)
}
`;
  assert.equal(await out(src), "5.0\n50.0\n90.0\n33.33333333333333\n25.0");

  // Precedence: same as * / % (higher than + -)
  assert.equal(await out(`fn main() { print(1 + 2 *% 4) }`), "51.0");

  // b == 0 panics
  const z1 = await exec(`fn main() { print(5 *% 0) }`);
  assert.equal(z1.error?.kind, "panic");
  assert.match(z1.error!.message, /division by zero/);

  const z2 = await exec(`fn main() { print(5 *% 0.0) }`);
  assert.equal(z2.error?.kind, "panic");
  assert.match(z2.error!.message, /division by zero/);
});

test("M3: formatter preserves show, .swap(), 20%, and *%", () => {
  const src = "fn main() {\n  let p = 20%\n  let q = 10 *% 200\n  let t = (1, 2).swap()\n  let xs = [1, 2, 3]\n  xs.swap(0, 2)\n  show p + q\n  print(t, xs)\n}\n";
  assert.equal(format(src), src);
});
