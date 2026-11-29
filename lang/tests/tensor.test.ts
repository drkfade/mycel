import { after, before, test } from "node:test";
import * as assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createTarGz, DEFAULT_PACKAGE_INDEX, install, readLock } from "../src/project";
import { packageIndexForTest, spawnCli } from "./helpers";

const LANG = path.resolve(__dirname, "../..");
const PKG = path.join(LANG, "packages", "tensor");
const PLY = path.join(LANG, "bin", "ply");
const MYCEL = path.join(LANG, "bin", "mycel");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "tensor-idx-"));
const indexPath = packageIndexForTest("tensor", work);
const registry = path.join(work, "registry");
const app = path.join(work, "official");
const installedDir = path.join(app, "ply_modules", "tensor");
const nativePlatform = process.platform === "darwin" && ["arm64", "x64"].includes(process.arch);
const core = require(path.join(PKG, "native", "core.cjs"));
let accelerated: typeof core;
let T = core;
let rng = new core.Rng(123);

function createApp(dir: string, dependency?: string) {
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "ply.json"), JSON.stringify({
    name: "demo", version: "0.1.0", main: "src/main.myc", ...(dependency ? { dependencies: { tensor: dependency } } : {}),
  }));
  fs.writeFileSync(path.join(dir, "src", "main.myc"), `import tensor
fn main() {
  let a = tensor.zeros([2, 2], "f32") + 2.0
  print(tensor.version(), tensor.backend(), a.dtype, a.matmul(a).toList())
}
`);
}

before(async () => {
  createApp(app, "0.2.0");
  // Supply the staged release bytes at the official URLs while exercising the real resolver.
  const oldFetch = globalThis.fetch;
  const previousIndex = process.env.PLY_PACKAGE_INDEX, previousRegistry = process.env.PLY_REGISTRY;
  delete process.env.PLY_PACKAGE_INDEX;
  process.env.PLY_REGISTRY = registry;
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  const localArchive = new URL(index.packages.tensor.versions["0.2.0"].url, pathToFileURL(indexPath));
  const archiveUrl = new URL(localArchive.pathname.split("/").pop()!, DEFAULT_PACKAGE_INDEX).href;
  const archive = fs.readFileSync(fileURLToPath(localArchive));
  const requests: string[] = [];
  let corrupt = true;
  globalThis.fetch = async (url, options) => {
    const address = String(url);
    requests.push(address);
    if (address === DEFAULT_PACKAGE_INDEX) assert.equal(options?.redirect, "error");
    assert.ok(address === DEFAULT_PACKAGE_INDEX || address === archiveUrl, address);
    return new Response(address === DEFAULT_PACKAGE_INDEX ? fs.readFileSync(indexPath) : corrupt ? Buffer.from("wrong archive") : archive);
  };
  try {
    // The first install verifies the archive and fills the cache; the second is offline.
    await assert.rejects(install(app), /sha256 mismatch for tensor@0.2.0/);
    assert.equal(readLock(app).packages.tensor, undefined);
    corrupt = false;
    requests.length = 0;
    await install(app, { approve: async () => {} });
    assert.deepEqual(requests, [DEFAULT_PACKAGE_INDEX, archiveUrl]);
    const lock = await install(app, { offline: true });
    assert.equal(lock.packages.tensor.source, `index:${DEFAULT_PACKAGE_INDEX}`);
    assert.equal(lock.packages.tensor.verifiedTarball?.sha256, index.packages.tensor.versions["0.2.0"].sha256);
  } finally {
    globalThis.fetch = oldFetch;
    if (previousIndex === undefined) delete process.env.PLY_PACKAGE_INDEX; else process.env.PLY_PACKAGE_INDEX = previousIndex;
    if (previousRegistry === undefined) delete process.env.PLY_REGISTRY; else process.env.PLY_REGISTRY = previousRegistry;
  }
  if (nativePlatform) {
    const forced = process.env.MYCEL_TENSOR_BACKEND;
    delete process.env.MYCEL_TENSOR_BACKEND;
    try { accelerated = require(path.join(installedDir, "native/core.cjs")); }
    finally { if (forced !== undefined) process.env.MYCEL_TENSOR_BACKEND = forced; }
    assert.equal(accelerated.backend(), "accelerate");
  }
});
after(() => fs.rmSync(work, { recursive: true, force: true }));

const rnd = (shape: number[], std = 1) => T.randn(rng, shape, std);
const leaf = (shape: number[], std = 1) => T.requireGrad(rnd(shape, std));
const positive = (shape: number[]) => { const t = T.requireGrad(T.rand(rng, shape)); for (let i = 0; i < t.data.length; i++) t.data[i] += 0.5; return t; };

const baseline = new Map<string, Float64Array[]>();

function within(actual: ArrayLike<number>, expected: ArrayLike<number>, tolerance: number, label: string) {
  assert.equal(actual.length, expected.length, label);
  for (let i = 0; i < actual.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance, `${label} at ${i}: ${actual[i]} vs ${expected[i]}`);
  }
}

/** loss = sum(f(inputs) * fixed random weights): a non-trivial scalar so every output element matters */
function check(name: string, inputs: any[], f: (...xs: any[]) => any, tol = 1e-5, eps = 1e-6) {
  const probe = f(...inputs);
  const weights = T.randn(new core.Rng(7), probe.shape, 1, probe.dtype);
  const lossOf = () => T.sum(T.mul(f(...inputs), weights));
  for (const x of inputs) T.zeroGrad(x);
  T.backward(lossOf());
  const analytic = inputs.map((x) => Float64Array.from(x.gdata));
  if (eps === 1e-6) {
    const actual = [Float64Array.from(probe.data), ...analytic];
    if (T === core) baseline.set(name, actual);
    else actual.forEach((v, i) => within(v, baseline.get(name)![i], 1e-12, `${name} output/grad ${i}`));
  }
  inputs.forEach((x, k) => {
    for (let i = 0; i < x.data.length; i++) {
      const old = x.data[i];
      x.data[i] = old + eps; const up = lossOf().data[0];
      x.data[i] = old - eps; const down = lossOf().data[0];
      x.data[i] = old;
      const numeric = (up - down) / (2 * eps);
      const err = Math.abs(numeric - analytic[k][i]) / Math.max(1, Math.abs(numeric));
      assert.ok(err < tol, `${name}: input ${k} element ${i}: autograd ${analytic[k][i]} vs numeric ${numeric}`);
    }
  });
}

function gradientTest(name: string, fn: () => void) {
  for (const backend of ["js", "accelerate"]) {
    test(`gradient check (${backend}): ${name}`, { skip: backend === "accelerate" && !nativePlatform }, () => {
      rng = new core.Rng(123);
      T = backend === "accelerate" ? accelerated : core;
      try { fn(); }
      finally { T = core; }
    });
  }
}

gradientTest("elementwise binary ops with and without broadcasting", () => {
  check("add", [leaf([3, 4]), leaf([3, 4])], T.add);
  check("add bcast row", [leaf([3, 4]), leaf([4])], T.add);
  check("add bcast col", [leaf([3, 1]), leaf([1, 4])], T.add);
  check("sub", [leaf([2, 3]), leaf([3])], T.sub);
  check("sub 3d bias", [leaf([2, 3, 4]), leaf([3, 4])], T.sub);
  check("mul bcast row", [leaf([3, 4]), leaf([4])], T.mul);
  check("mul same shape", [leaf([3, 4]), leaf([3, 4])], T.mul);
  check("sub same shape", [leaf([3, 4]), leaf([3, 4])], T.sub);
  check("mul", [leaf([2, 3, 4]), leaf([3, 1])], T.mul);
  check("mul scalar", [leaf([2, 3]), T.requireGrad(T.scalar(1.7))], T.mul);
  check("div", [leaf([3, 4]), positive([4])], T.div);
  check("maximum", [leaf([3, 4]), leaf([4])], T.maximum);
});

gradientTest("unary ops", () => {
  check("neg", [leaf([3, 4])], T.neg);
  check("exp", [leaf([3, 4], 0.5)], T.exp);
  check("log", [positive([3, 4])], T.log);
  check("sqrt", [positive([3, 4])], T.sqrt);
  check("tanh", [leaf([3, 4])], T.tanh);
  check("sigmoid", [leaf([3, 4])], T.sigmoid);
  check("relu", [leaf([3, 4])], T.relu);
  check("gelu", [leaf([3, 4])], T.gelu);
  check("pow", [positive([3, 4])], (x: any) => T.pow(x, 3));
});

gradientTest("matmul (2-d, batched, shared right side, vectors)", () => {
  check("matmul 2d", [leaf([3, 4]), leaf([4, 5])], T.matmul);
  check("matmul batched", [leaf([2, 3, 4]), leaf([2, 4, 5])], T.matmul);
  check("matmul shared", [leaf([2, 3, 4]), leaf([4, 5])], T.matmul);
  check("matmul 4d", [leaf([2, 2, 3, 4]), leaf([2, 2, 4, 3])], T.matmul);
  check("matmul vec-mat", [leaf([4]), leaf([4, 3])], T.matmul);
  check("matmul mat-vec", [leaf([3, 4]), leaf([4])], T.matmul);
  check("matmul dot", [leaf([4]), leaf([4])], T.matmul);
});

gradientTest("shape ops", () => {
  check("reshape", [leaf([2, 6])], (x: any) => T.reshape(x, [3, -1]));
  check("transpose", [leaf([2, 3, 4])], T.transpose);
  check("permute", [leaf([2, 3, 4])], (x: any) => T.permute(x, [2, 0, 1]));
  check("rows", [leaf([5, 3])], (x: any) => T.rows(x, 1, 4));
  check("indexSelect (repeated ids)", [leaf([5, 3])], (x: any) => T.indexSelect(x, [4, 0, 4, 2]));
});

gradientTest("reductions", () => {
  check("sum all", [leaf([3, 4])], (x: any) => T.sum(x));
  check("sum axis 0", [leaf([3, 4])], (x: any) => T.sum(x, 0));
  check("sum axis -1 keep", [leaf([3, 4, 2])], (x: any) => T.sum(x, -1, true));
  check("sum middle axis", [leaf([3, 4, 2])], (x: any) => T.sum(x, 1));
  check("mean all", [leaf([3, 4])], (x: any) => T.mean(x));
  check("mean axis 1", [leaf([3, 4, 2])], (x: any) => T.mean(x, 1));
  check("max all", [leaf([3, 4])], (x: any) => T.max(x));
  check("max axis 1", [leaf([3, 4, 2])], (x: any) => T.max(x, 1));
});

gradientTest("softmax family, cross-entropy, layer norm", () => {
  check("softmax last", [leaf([3, 5])], (x: any) => T.softmax(x));
  check("softmax axis 0", [leaf([3, 5])], (x: any) => T.softmax(x, 0));
  check("softmax 3d middle", [leaf([2, 4, 3])], (x: any) => T.softmax(x, 1));
  check("logSoftmax", [leaf([3, 5])], (x: any) => T.logSoftmax(x));
  check("crossEntropy", [leaf([4, 6])], (x: any) => T.crossEntropy(x, [0, 5, 2, 2]));
  check("crossEntropy 3d", [leaf([2, 3, 4])], (x: any) => T.crossEntropy(x, [0, 1, 2, 3, 0, 1]));
  check("layerNorm", [leaf([3, 5]), leaf([5]), leaf([5])], (x: any, g: any, b: any) => T.layerNorm(x, g, b), 1e-4);
  check("layerNorm 3d", [leaf([2, 3, 4]), leaf([4]), leaf([4])], (x: any, g: any, b: any) => T.layerNorm(x, g, b), 1e-4);
});

gradientTest("a whole one-head attention block", () => {
  const T_ = 4, D = 6;
  const mask = T.causalMask(T_);
  check("attention", [leaf([T_, D]), leaf([D, D], 0.5), leaf([D, D], 0.5), leaf([D, D], 0.5)], (x: any, wq: any, wk: any, wv: any) => {
    const q = T.matmul(x, wq), k = T.matmul(x, wk), v = T.matmul(x, wv);
    const scores = T.add(T.mul(T.matmul(q, T.transpose(k)), 1 / Math.sqrt(D)), mask);
    return T.matmul(T.softmax(scores), v);
  }, 1e-4);
});

gradientTest("large contiguous elementwise kernels and float32 matmul", () => {
  for (const name of ["add", "sub", "mul"]) check(`vector ${name}`, [leaf([256]), leaf([256])], T[name]);
  const a = T.requireGrad(T.randn(rng, [4, 5], 0.3, "f32"));
  const b = T.requireGrad(T.randn(rng, [5, 3], 0.3, "f32"));
  const product = T.matmul(a, b);
  assert.equal(product.dtype, "f32");
  assert.ok(a.gdata instanceof Float32Array);
  check("f32 matmul backward", [a, b], T.matmul, 2e-4, 0.002);
  check("f32 cast backward", [a], (x) => T.astype(x, "f64"), 2e-4, 0.002);
  assert.equal(T.matmul(a, T.astype(b, "f64")).dtype, "f64");
  assert.equal(T.sum(T.ones([1024], "f32")).data[0], 1024);
  assert.deepEqual(Array.from(T.matmul(T.zeros([2, 0]), T.zeros([0, 2])).data), [0, 0, 0, 0]);
  assert.deepEqual(T.add(T.zeros([0, 3]), T.ones([1, 3])).shape, [0, 3]);
});

test("Accelerate matches JS for larger f64 GEMM, including both gradients", { skip: !nativePlatform }, () => {
  function evaluate(backend: typeof core) {
    const rng = new core.Rng(112);
    const a = backend.requireGrad(backend.randn(rng, [2, 65, 135], 0.5));
    const b = backend.requireGrad(backend.randn(rng, [135, 137], 0.5));
    const y = backend.matmul(a, b);
    backend.backward(backend.sum(backend.mul(y, backend.randn(rng, y.shape, 0.5))));
    return [y.data, a.gdata, b.gdata];
  }
  const expected = evaluate(core);
  evaluate(accelerated).forEach((v, i) => within(v, expected[i], 1e-12, `larger GEMM output/grad ${i}`));
});

test("hand maths: y = (3x + 2)^2 has gradient 6 * (3x + 2) at x = 1, i.e. 30", () => {
  const x = T.requireGrad(T.scalar(1));
  const y = T.pow(T.add(T.mul(x, 3), 2), 2);
  T.backward(y);
  assert.equal(y.data[0], 25);
  assert.equal(x.gdata[0], 30);
});

test("forward values", () => {
  const a = T.fromNested([[1, 2], [3, 4]]);
  const b = T.fromNested([[5, 6], [7, 8]]);
  assert.deepEqual(Array.from(T.matmul(a, b).data), [19, 22, 43, 50]);
  assert.deepEqual(Array.from(T.add(a, T.fromData([10, 20], [2])).data), [11, 22, 13, 24]);
  assert.deepEqual(Array.from(T.sum(a, 0).data), [4, 6]);
  assert.deepEqual(Array.from(T.mean(a, 1).data), [1.5, 3.5]);
  assert.deepEqual(Array.from(T.max(a, 0).data), [3, 4]);
  assert.deepEqual(Array.from(T.transpose(a).data), [1, 3, 2, 4]);
  assert.deepEqual(T.reshape(T.arange(6), [2, -1]).shape, [2, 3]);
  assert.deepEqual(Array.from(T.indexSelect(a, [1, 1, 0]).data), [3, 4, 3, 4, 1, 2]);
  const sm = T.softmax(T.fromData([1, 2, 3], [3]));
  assert.ok(Math.abs(sm.data[0] + sm.data[1] + sm.data[2] - 1) < 1e-12);
  assert.ok(Math.abs(sm.data[2] - 0.6652409557748219) < 1e-12);
  const mask = T.causalMask(3);
  assert.equal(mask.data[0], 0); assert.equal(mask.data[1], -1e9); assert.equal(mask.data[3], 0);
  const ln = T.layerNorm(T.fromData([1, 2, 3, 4], [1, 4]), T.ones([4]), T.zeros([4]));
  const mu = ln.data.reduce((s: number, v: number) => s + v, 0) / 4;
  assert.ok(Math.abs(mu) < 1e-12);
  assert.ok(Math.abs(T.crossEntropy(T.zeros([2, 4]), [1, 3]).data[0] - Math.log(4)) < 1e-12);
});

test("gradient accumulates across uses and zeroGrad resets it", () => {
  const x = T.requireGrad(T.scalar(2));
  T.backward(T.add(T.mul(x, x), x)); // x^2 + x -> 2x + 1 = 5
  assert.equal(x.gdata[0], 5);
  T.zeroGrad(x);
  assert.equal(x.gdata[0], 0);
  T.backward(T.mul(x, 3));
  assert.equal(x.gdata[0], 3);
});

test("random numbers: same seed, same numbers; different seed, different numbers", () => {
  const a = new core.Rng(42), b = new core.Rng(42), c = new core.Rng(43);
  const xs = [a.random(), a.random(), a.normal()], ys = [b.random(), b.random(), b.normal()];
  assert.deepEqual(xs, ys);
  assert.notEqual(c.random(), xs[0]);
  const r = new core.Rng(1);
  let s = 0, s2 = 0; const n = 20000;
  for (let i = 0; i < n; i++) { const v = r.normal(); s += v; s2 += v * v; }
  assert.ok(Math.abs(s / n) < 0.03);
  assert.ok(Math.abs(s2 / n - 1) < 0.05);
  const u = new core.Rng(9);
  for (let i = 0; i < 1000; i++) { const v = u.random(); assert.ok(v >= 0 && v < 1); }
});

test("sample follows the probabilities and rejects bad ones", () => {
  const r = new core.Rng(5);
  const counts = [0, 0, 0];
  for (let i = 0; i < 20000; i++) counts[T.sample(r, [0.1, 0.0, 0.9])]++;
  assert.equal(counts[1], 0);
  assert.ok(Math.abs(counts[0] / 20000 - 0.1) < 0.01);
  assert.throws(() => T.sample(r, [0, 0]), /at least one probability above 0/);
  assert.throws(() => T.sample(r, [-1, 2]), /0 or more/);
});

test("optimizers: hand-computed SGD and Adam steps, and both fit a line", () => {
  const w = T.requireGrad(T.fromData([1, 2], [2]));
  w.gdata.set([0.5, -1]);
  new T.SGD([w], 0.1).step();
  assert.deepEqual(Array.from(w.data), [0.95, 2.1]);
  const p = T.requireGrad(T.fromData([1], [1]));
  p.gdata.set([4]);
  new T.Adam([p], 0.1).step(); // first Adam step moves by lr * sign(g)
  assert.ok(Math.abs(p.data[0] - 0.9) < 1e-6);
  for (const make of [(ps: any[]) => new T.SGD(ps, 0.1), (ps: any[]) => new T.Adam(ps, 0.1)]) {
    const m = T.requireGrad(T.scalar(0)), c = T.requireGrad(T.scalar(0));
    const opt = make([m, c]);
    const xs = T.fromData([0, 1, 2, 3], [4]), ys = T.fromData([1, 3, 5, 7], [4]); // y = 2x + 1
    for (let i = 0; i < 400; i++) {
      opt.zeroGrad();
      const err = T.sub(T.add(T.mul(xs, m), c), ys);
      T.backward(T.mean(T.mul(err, err)));
      opt.step();
    }
    assert.ok(Math.abs(m.data[0] - 2) < 0.01 && Math.abs(c.data[0] - 1) < 0.02, `slope ${m.data[0]} intercept ${c.data[0]}`);
  }
});

test("clipGradNorm shrinks big gradients and reports the old norm", () => {
  const w = T.requireGrad(T.zeros([2]));
  w.gdata.set([3, 4]);
  assert.equal(T.clipGradNorm([w], 1), 5);
  assert.ok(Math.abs(w.gdata[0] - 0.6) < 1e-12 && Math.abs(w.gdata[1] - 0.8) < 1e-12);
});

test("save and load round-trip exactly, and mismatches are explained", () => {
  const a = T.requireGrad(rnd([3, 2])), b = T.requireGrad(rnd([4]));
  const buf = T.serialize([a, b]);
  const a2 = T.requireGrad(T.zeros([3, 2])), b2 = T.requireGrad(T.zeros([4]));
  T.deserializeInto(buf, [a2, b2], "w.bin");
  assert.deepEqual(Array.from(a2.data), Array.from(a.data));
  assert.deepEqual(Array.from(b2.data), Array.from(b.data));
  assert.throws(() => T.deserializeInto(buf, [a2], "w.bin"), /holds 2 tensors but you asked to load 1/);
  assert.throws(() => T.deserializeInto(buf, [b2, a2], "w.bin"), /Tensor number 0 in w.bin is a table of 3 rows and 2 columns, but the tensor you are loading into is a list of 4 numbers/);
  assert.throws(() => T.deserializeInto(Buffer.from("hello world, not weights"), [a2], "x.bin"), /not a tensor weights file/);
});

test("error messages are plain words with both shapes", () => {
  const a = T.zeros([2, 3]), b = T.zeros([4]);
  assert.throws(() => T.add(a, b), /Cannot add these two tensors: the left side is a table of 2 rows and 3 columns and the right side is a list of 4 numbers/);
  assert.throws(() => T.matmul(a, T.zeros([2, 5])), /number of columns on the left \(3\) must equal the number of rows on the right \(2\)/);
  assert.throws(() => T.reshape(a, [4, 2]), /Cannot reshape a table of 2 rows and 3 columns \(6 numbers\) into a table of 4 rows and 2 columns \(8 numbers\)/);
  assert.throws(() => T.sum(a, 2), /There is no axis 2/);
  assert.throws(() => T.backward(a), /single number/);
  assert.throws(() => T.backward(T.scalar(1)), /nothing to do/);
  assert.throws(() => T.indexSelect(a, [0, 9]), /item 1 of the id list is 9/);
  assert.throws(() => T.crossEntropy(T.zeros([3, 4]), [0, 1]), /3 predictions\) but you gave 2 correct answers/);
  assert.throws(() => T.crossEntropy(T.zeros([1, 4]), [7]), /only 4 classes/);
  assert.throws(() => T.fromData([1, 2, 3], [2, 2]), /needs 4 numbers\) from a list of 3 numbers/);
  assert.throws(() => new T.Adam([a], 0.1), /not marked with .requireGrad/);
  assert.throws(() => T.rows(a, 1, 5), /rows 0 to 1/);
});

test("printing is readable", () => {
  assert.equal(core.format(T.scalar(2.5)), "tensor(2.5)");
  assert.equal(core.format(T.fromData([1, 2.5, 0.3333333], [3])), "tensor([1.0, 2.5, 0.3333])");
  assert.equal(core.format(T.fromNested([[1, 2], [3, 4]])), "tensor([[1.0, 2.0],\n        [3.0, 4.0]])");
  assert.match(core.format(T.requireGrad(T.zeros([1]))), /requires_grad\)$/);
  assert.match(core.format(T.arange(100)), /\.\.\./);
});

test("a tiny network learns XOR with autograd + Adam", () => {
  const r = new core.Rng(3);
  const w1 = T.requireGrad(T.randn(r, [2, 8])), b1 = T.requireGrad(T.zeros([8]));
  const w2 = T.requireGrad(T.randn(r, [8, 2])), b2 = T.requireGrad(T.zeros([2]));
  const x = T.fromNested([[0, 0], [0, 1], [1, 0], [1, 1]]), y = [0, 1, 1, 0];
  const opt = new T.Adam([w1, b1, w2, b2], 0.05);
  let last = 0;
  for (let i = 0; i < 300; i++) {
    opt.zeroGrad();
    const loss = T.crossEntropy(T.add(T.matmul(T.tanh(T.add(T.matmul(x, w1), b1)), w2), b2), y);
    T.backward(loss); opt.step(); last = loss.data[0];
  }
  assert.ok(last < 0.05, `loss ${last}`);
});

test("the Mycel package compiles, runs with no permissions, and saves weights only with permission", async () => {
  const { run } = require("../src/host");
  const PKG = path.resolve(__dirname, "..", "..", "packages", "tensor");
  const src = `
import tensor
fn main() {
  tensor.seed(1)
  let a = tensor.table([[1.0, 2.0], [3.0, 4.0]])
  let w = tensor.ones([2, 2]).requireGrad()
  let loss = (a.matmul(w)).sum()
  loss.backward()
  print(w.grad.toList())
  print(tensor.save("w.bin", [w]).isErr)
}
`;
  const lines: string[] = [];
  const r = await run({ source: src, file: "main.myc", packages: { tensor: PKG }, capabilities: {}, onOutput: (t: string) => lines.push(t) });
  assert.equal(r.ok, true, JSON.stringify(r.error ?? r));
  const out = lines.join("");
  assert.match(out, /\[4\.0, 4\.0, 6\.0, 6\.0\]/);
  assert.match(out, /^true$/m);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tensor-"));
  try {
    const lines2: string[] = [];
    await run({ source: src, file: "main.myc", packages: { tensor: PKG }, capabilities: { fs: { read: [dir], write: [dir] } }, onOutput: (t: string) => lines2.push(t) });
    assert.match(lines2.join(""), /^true$/m); // "w.bin" is relative to cwd, outside dir: still denied
    const abs = path.join(dir, "w.bin");
    const lines3: string[] = [];
    await run({
      source: src.replace('"w.bin"', JSON.stringify(abs)).replace("isErr", "isOk"),
      file: "main.myc", packages: { tensor: PKG }, capabilities: { fs: { read: [dir], write: [dir] } }, onOutput: (t: string) => lines3.push(t),
    });
    assert.match(lines3.join(""), /^true$/m);
    assert.ok(fs.existsSync(abs));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the Mycel-level tests in packages/tensor/tests pass in a project that installs the package", () => {
  const { spawnCli } = require("./helpers");
  const PKG = path.resolve(__dirname, "..", "..", "packages", "tensor");
  const MYCEL = path.resolve(__dirname, "..", "..", "bin", "mycel");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tensor-proj-"));
  try {
    fs.mkdirSync(path.join(dir, "src"));
    fs.mkdirSync(path.join(dir, "tests"));
    fs.writeFileSync(path.join(dir, "ply.json"), JSON.stringify({ name: "tt", version: "0.1.0", main: "src/main.myc", dependencies: { tensor: "path:" + PKG } }));
    fs.writeFileSync(path.join(dir, "src", "main.myc"), "fn main() { print(1) }\n");
    fs.copyFileSync(path.join(PKG, "tests", "tensor_pkg_test.myc"), path.join(dir, "tests", "tensor_pkg_test.myc"));
    fs.cpSync(PKG, path.join(dir, "ply_modules", "tensor"), { recursive: true });
    const r = spawnCli(MYCEL, ["test"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, String(r.stdout) + String(r.stderr));
    assert.match(String(r.stdout), /6 passed, 0 failed/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const defaultEnv = () => {
  const env = { ...process.env };
  delete env.MYCEL_TENSOR_BACKEND;
  return env;
};

test("Ply installs a current tensor tarball from a custom index, with JS only", () => {
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  const entry = index.packages.tensor.versions["0.2.0"];
  const fresh = createTarGz(PKG, path.join(work, "fresh.tar.gz"));
  assert.equal(entry.sha256, fresh, "rebuild the tensor 0.2.0 archive and update its index SHA-256");
  const custom = path.join(work, "custom");
  createApp(custom);
  const env = { ...defaultEnv(), PLY_REGISTRY: path.join(work, "custom-reg"), PLY_PACKAGE_INDEX: pathToFileURL(indexPath).href };
  const inst = spawnCli(PLY, ["install", "tensor", "--yes"], { cwd: custom, encoding: "utf8", env });
  assert.equal(inst.status, 0, String(inst.stderr) + String(inst.stdout));
  assert.match(String(inst.stdout), /added tensor \^0\.2\.0/);
  assert.equal(readLock(custom).packages.tensor.verifiedTarball, undefined);
  assert.deepEqual(probeBackend(custom, true), { backend: "js", attempts: 0 });
  const r = spawnCli(MYCEL, ["run"], { cwd: custom, encoding: "utf8", env });
  assert.equal(r.status, 0, String(r.stderr));
  assert.match(String(r.stdout), /0\.2\.0 js f32 \[8\.0, 8\.0, 8\.0, 8\.0\]/);
});

test("official index installs run from Mycel without permission flags and honor the JS override", () => {
  for (const forced of [false, true]) {
    const env = defaultEnv();
    if (forced) env.MYCEL_TENSOR_BACKEND = "js";
    const r = spawnCli(MYCEL, ["run"], { cwd: app, encoding: "utf8", env });
    assert.equal(r.status, 0, String(r.stderr));
    const expected = nativePlatform && !forced ? "accelerate" : "js";
    assert.equal(String(r.stdout).trim(), `0.2.0 ${expected} f32 [8.0, 8.0, 8.0, 8.0]`);
  }
});

function probeBackend(dir: string, intercept = false) {
  const script = `
    let attempts = 0;
    if (process.argv[2] === "true") {
      require("node:module")._extensions[".node"] = (mod) => {
        attempts++;
        // Record the load even when macOS code signing would reject the altered bytes.
        mod.exports = { gemm() {}, binary() {}, sumF32() {} };
      };
    }
    const backend = require(process.argv[1]).backend();
    console.log(JSON.stringify({ backend, attempts }));
  `;
  const file = path.join(dir, "ply_modules/tensor/native/core.cjs");
  const r = spawnSync(process.execPath, ["-e", script, file, String(intercept)], { encoding: "utf8", env: defaultEnv() });
  assert.equal(r.status, 0, String(r.stderr));
  return JSON.parse(r.stdout);
}

test("a path dependency with prebuilds and an index-source string still has no verification receipt", () => {
  const local = path.join(work, "local");
  createApp(local, "path:" + PKG);
  const r = spawnCli(PLY, ["install", "--offline", "--yes"], { cwd: local, encoding: "utf8", env: defaultEnv() });
  assert.equal(r.status, 0, String(r.stderr));
  const lock = readLock(local);
  assert.match(lock.packages.tensor.source, /^path:/);
  assert.equal(lock.packages.tensor.verifiedTarball, undefined);
  lock.packages.tensor.source = `index:${DEFAULT_PACKAGE_INDEX}`;
  fs.writeFileSync(path.join(local, "ply.lock"), JSON.stringify(lock));
  assert.deepEqual(probeBackend(local, true), { backend: "js", attempts: 0 });
});

test("one flipped addon byte is rejected before loading", { skip: !nativePlatform }, () => {
  const dir = path.join(work, "tampered-binary");
  fs.cpSync(app, dir, { recursive: true });
  const file = path.join(dir, "ply_modules/tensor/prebuilds", `darwin-${process.arch}`, "tensor_accel.node");
  const bytes = fs.readFileSync(file);
  bytes[bytes.length - 1] ^= 1;
  fs.writeFileSync(file, bytes);
  assert.deepEqual(probeBackend(dir, true), { backend: "js", attempts: 0 });
  assert.equal(probeBackend(dir).backend, "js");
});

test("changed manifest and actual addon load failures both fall back", { skip: !nativePlatform }, () => {
  const dir = path.join(work, "tampered-manifest");
  fs.cpSync(app, dir, { recursive: true });
  const pkg = path.join(dir, "ply_modules/tensor");
  const manifestFile = path.join(pkg, "ply.json");
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  const platform = `darwin-${process.arch}`;
  const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
  // A valid-looking new hash in the manifest does not match the verified download's manifest.
  manifest.prebuilds[platform].sha256 = "a".repeat(64);
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  assert.deepEqual(probeBackend(dir, true), { backend: "js", attempts: 0 });

  // Match both hashes in this synthetic fixture to exercise the dlopen error itself.
  const broken = "This is not a Mach-O binary.";
  fs.writeFileSync(path.join(pkg, "prebuilds", platform, "tensor_accel.node"), broken);
  manifest.prebuilds[platform].sha256 = digest(broken);
  const text = JSON.stringify(manifest);
  fs.writeFileSync(manifestFile, text);
  const lock = readLock(dir);
  lock.packages.tensor.verifiedTarball!.manifestSha256 = digest(text);
  fs.writeFileSync(path.join(dir, "ply.lock"), JSON.stringify(lock));
  assert.deepEqual(probeBackend(dir, true), { backend: "accelerate", attempts: 1 });
  assert.equal(probeBackend(dir).backend, "js");
});
