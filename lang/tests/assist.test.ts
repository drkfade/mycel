// M7: the Mycel correction model's runtime (lang/src/assist.ts). The real weights are optional and never bundled, so these
// tests build tiny synthetic models: file format + integrity, integer forward pass, fallback to the rules, trace validator,
// the bounded gist and the edit grammar.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { check } from "../src/host";
import * as A from "../src/assist";
import { chooseCorrections as rulesChooser } from "../src/corrections";

const chk = (t: string) => check({ source: t, file: "main.myc" }).diagnostics;
function tiny(over: Partial<A.ModelFile> = {}) {
  const B = 64, D = 4, H = 3, O = 4;
  const E = Int8Array.from({ length: B * D }, (_, i) => ((i * 37) % 21) - 10);
  const W1 = Int8Array.from({ length: H * D }, (_, i) => ((i * 13) % 9) - 4);
  const W2 = Int8Array.from({ length: O * H }, (_, i) => ((i * 7) % 11) - 5);
  return { B, D, H, O, M0: 3, S0: 2, M1: 5, S1: 3, E, b0: Int32Array.from([1, -2, 3, 0]), W1, b1: Int32Array.from([2, -1, 0]), W2, b2: Int32Array.from([0, 1, -1, 2]),
    rules: [{ id: 0, lhs: ["console", ".", "log"], rhs: "print", n: 9 }], vocab: new Set(["console", "log", "print"]),
    meta: { tau: 0.5, tauTrace: 0.5, mode: "direct", useGist: true, scale2: 8, version: "test" }, ...over } as A.ModelFile;
}

test("M7 weights: a packed model loads back exactly; any defect is refused", () => {
  const m = tiny();
  const buf = A.packModel(m);
  const back = A.loadModel(buf)!;
  assert.ok(back);
  assert.deepEqual([back.B, back.D, back.H, back.O, back.M0, back.S0, back.M1, back.S1], [64, 4, 3, 4, 3, 2, 5, 3]);
  assert.deepEqual([...back.E], [...m.E]); assert.deepEqual([...back.W2], [...m.W2]); assert.deepEqual([...back.b2], [...m.b2]);
  assert.equal(A.loadModel(null), null);
  assert.equal(A.loadModel(buf.slice(0, 40)), null);
  for (const at of [0, 9, 60, buf.length - 20, buf.length - 1]) { const bad = buf.slice(); bad[at] ^= 0x41; assert.equal(A.loadModel(bad), null, `flipped byte ${at} must be refused`); }
});

test("M7 forward: integer-only, matches a hand computation (floor shifts on negatives)", () => {
  const m = tiny();
  const f = Uint32Array.from([3, 17, 3]);
  const acc0 = [0, 0, 0, 0].map((_, d) => m.E[3 * 4 + d] * 2 + m.E[17 * 4 + d] + m.b0[d]);
  const h0 = acc0.map((v) => (v > 0 ? Math.max(-127, Math.min(127, Math.floor((v * 3) / 4))) : 0));
  const h1 = [0, 1, 2].map((j) => { let a = m.b1[j]; for (let d = 0; d < 4; d++) a += m.W1[j * 4 + d] * h0[d]; return a > 0 ? Math.max(-127, Math.min(127, Math.floor((a * 5) / 8))) : 0; });
  const out = [0, 1, 2, 3].map((o) => { let a = m.b2[o]; for (let j = 0; j < 3; j++) a += m.W2[o * 3 + j] * h1[j]; return a; });
  assert.deepEqual([...A.forward(m, f)], out);
});

test("M7 fallback: no weights, or a corrupt file, gives exactly today's rules choice (sabotage 2)", () => {
  const src = "def f(x) { return x }\nlet totl = 1\nprint(totla)\nconsole.log(1)\n";
  const ds = chk(src);
  const good = A.packModel(tiny());
  const corrupt = good.slice(); corrupt[100] ^= 1;
  for (const bytes of [null, corrupt]) {
    const model = A.loadModel(bytes);
    assert.equal(model, null);
    const choose = A.modelChooser(model, rulesChooser, chk);
    assert.deepEqual(choose(ds, src), rulesChooser(ds, src));
    const picks = A.chooseCorrections(src, ds, { model, check: chk }).filter((c) => c.cand).map((c) => [c.diag.code, c.cand!.repl]);
    const rules = ds.filter((d) => d.fix).map((d) => [d.code, d.fix!.alternatives?.[0] ?? d.fix!.replacement]);
    assert.deepEqual(picks, rules);
  }
});

test("M7 trace: grammar + facts are verified; an invented fact is refused", () => {
  const src = "let total = 1\nlet totals = [1]\nprint(totl)\n";
  const ds = chk(src), d = ds[0];
  const g = A.buildGist([{ text: src }]);
  const T = A.tokenize(src);
  const n = g.names.get("total")!;
  assert.ok(A.validateTrace(`good? ok -> why? ${d.code} \`totl\`; gist \`total\` ${n.kind} x${n.n} -> fix: c0`, d, g, T));
  assert.ok(!A.validateTrace(`good? ok -> why? ${d.code} \`totl\`; gist \`total\` ${n.kind} x${n.n + 5} -> fix: c0`, d, g, T), "wrong count");
  assert.ok(!A.validateTrace(`good? ok -> why? ${d.code} \`flarb\` -> fix: c0`, d, g, T), "symbol not in the diagnostic");
  assert.ok(!A.validateTrace(`good? ok -> why? E9999 \`totl\` -> fix: c0`, d, g, T), "code must be the diagnostic's");
  assert.ok(!A.validateTrace(`good? sure -> why? ${d.code} \`totl\` -> fix: c0`, d, g, T), "verdict outside the grammar");
  assert.match(A.TRACE_GBNF, /verdict ::= "ok" \| "no" \| "unsure"/);
});

test("M7 gist: bounded symbol table and counters, whatever the project size", () => {
  let big = "";
  for (let i = 0; i < 3000; i++) big += `let name${i} = ${i}\nprint(name${i})\n`;
  const g = A.buildGist([{ text: big }]);
  assert.ok(g.names.size <= A.GIST_NAMES);
  assert.equal(g.ng.length, A.GIST_NG);
  assert.ok(A.gistBytes(g) < 16 * 1024, `gist ${A.gistBytes(g)} bytes`);
});

test("M7 edit grammar: learned rewrite, the project's own helper, near-miss names and keywords", () => {
  const m = tiny();
  // the parser stops at the first habit, so each mistake gets its own source (as the -aac passes would see them)
  const all: string[] = [];
  for (const src of ["fn show(x: Any) { print(x) }\nshow(1)\nshow(2)\nconsole.log(3)\n", "let total = 1\nprint(totl)\n", "extren fn f() -> Int\n"]) {
    const ds = chk(src), T = A.tokenize(src), g = A.buildGist([{ text: src }]);
    all.push(...ds.flatMap((d) => A.candidatesFor(src, T, d, g, m, 24).map((c) => c.repl)));
  }
  for (const want of ["print", "show", "total", "extern"]) assert.ok(all.includes(want), `missing candidate ${want}: ${all.join(",")}`);
});
