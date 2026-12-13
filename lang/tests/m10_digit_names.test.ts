// M10 (owner, 10 Dec): "when a variable is clearly defined with a number in it like var1 or var2, mycel takes the
// integer in the var". Root causes: the REPL scoped a first assignment (`var1 = 5`) to that one input, and its module
// setter (`set v(v) { v = v; }`) dropped every later write. Plus the surfaces around names with digits.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "node:path";
import { run, check } from "../src/host";
import { ReplSession } from "../src/repl";
import { Loader, makeResolver } from "../src/modules";
import { classifyFix } from "../src/diag";

/** Names that start with a keyword or a value word, or carry digits in odd places. */
const NAMES = ["var1", "var2", "let1", "fn2", "in1", "if2", "true1", "and1", "or3", "not4", "for5", "e1", "x2y", "item_2", "x1e3"];

async function repl(lines: string[]): Promise<{ out: string[]; errors: string[] }> {
  const s = new ReplSession();
  const out: string[] = [], errors: string[] = [];
  for (const l of lines) {
    const r = await s.eval(l);
    out.push(r.output.trimEnd());
    if (r.status !== "ok") errors.push(`${l}: ${r.text ?? r.error?.human}`);
  }
  return { out, errors };
}

test("M10 REPL: `name = value` at top level persists to the next input (owner's repro)", async () => {
  const r = await repl(["var1 = 5", "print(var1)", "x = 5", "x"]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.out[1], "5");
  assert.equal(r.out[3], "5");
});

test("M10 REPL: every keyword-prefixed / digit name persists and is never split", async () => {
  for (const [i, n] of NAMES.entries()) {
    const r = await repl([`${n} = ${i + 10}`, `print(${n})`, `${n} = ${n} + 1`, n, `f"{${n}}"`]);
    assert.deepEqual(r.errors, [], n);
    assert.deepEqual(r.out, ["", String(i + 10), "", String(i + 11), `"${i + 11}"`], n);
  }
});

test("M10 REPL: later writes to an earlier variable stick (from a line, a compound op and a function)", async () => {
  const r = await repl(["var v1 = 1", "v1 = 2", "v1", "v1 += 5", "v1", "fn bump() { v1 = v1 + 100 }", "bump()", "v1"]);
  assert.deepEqual(r.errors, []);
  assert.deepEqual([r.out[2], r.out[4], r.out[7]], ["2", "7", "107"]);
  // the module setter's parameter was literally `v`: a global named `v` assigned the parameter to itself
  const v = await repl(["var v = 1", "v = 2", "v", "fn bumpV() { v = v + 100 }", "bumpV()", "v"]);
  assert.deepEqual(v.errors, []);
  assert.deepEqual([v.out[2], v.out[5]], ["2", "102"]);
});

test("M10 REPL: tuples, same-line use, block scope and type rules match a file", async () => {
  const r = await repl(["a2, b2 = 1, 2", "a2 + b2", "var (m1, m2) = (3, 4)", "m1 = 9", "m1 * m2", "c3 = 7; print(c3 * 2)", "c3"]);
  assert.deepEqual(r.errors, []);
  assert.deepEqual([r.out[1], r.out[4], r.out[5], r.out[6]], ["3", "36", "14", "7"]);
  // still a block local, still typed, still cannot shadow a built-in function
  const bad = await repl(["if true { z1 = 1 }", "z1", "s1 = \"a\"", "s1 = 4", "print = 3", "let k1 = 1", "k1 = 2"]);
  assert.equal(bad.errors.length, 4, bad.errors.join("\n"));
  assert.match(bad.errors[0], /z1/);
  assert.match(bad.errors[1], /E0300/);
  assert.match(bad.errors[2], /E0300/);
  assert.match(bad.errors[3], /E0371/);
});

test("M10 REPL: a first-input warning comes from the user's line only (no prelude W0103)", async () => {
  const s = new ReplSession();
  const r = await s.eval("var1 = 5");
  assert.equal(r.status, "ok");
  assert.equal(r.text, undefined, r.text);
});

test("M10 files: the same names work in a file (top level, functions, f-strings, ranges, indexing)", async () => {
  const src = NAMES.map((n, i) => `${n} = ${i}`).join("\n") + `
print(${NAMES.join(", ")})
fn f2(n1: Int) -> Int { return n1 * var2 }
xs1 = [10, 20, 30]
for k1 in var2..fn2 { print(f"{k1}:{xs1[k1 - 1]}") }
print(f2(e1 + 2))
`;
  const r = await run({ source: src, file: "m10.myc", inclusiveRanges: true });
  assert.equal(r.ok, true, r.error?.human ?? "");
  assert.equal(r.output, `${NAMES.map((_, i) => i).join(" ")}\n1:10\n2:20\n3:30\n${(11 + 2) * 1}\n`);
});

test("M10 prelude: std/prelude compiles with 0 warnings", () => {
  const loader = new Loader(makeResolver({ roots: [] }));
  loader.add("m10_empty", { file: "m10_empty.myc", text: "print(1)\n" });
  const all = [...loader.diagnostics, ...loader.checker.diags];
  const prelude = all.filter((d) => d.span && /prelude\.(olx|myc)$/.test(d.span.src.name));
  assert.deepEqual(prelude.map((d) => `${d.code} ${d.span!.src.pos(d.span!.start).line}: ${d.message}`), []);
});

test("M10 lexer/parser: `1var` and `2x` say a name cannot start with a digit (no newline fix)", () => {
  for (const [src, word] of [["1var = 5\n", "1var"], ["2x = 3\n", "2x"], ["y = 2x\n", "2x"]] as const) {
    const ds = check({ source: src, file: "t.myc" }).diagnostics.filter((d) => d.severity === "error");
    assert.equal(ds.length, 1, src);
    assert.equal(ds[0].message, `\`${word}\` is not a name: names cannot start with a digit`);
    assert.equal(ds[0].fix, undefined, "must not offer to split the name with a newline");
  }
  // a space still means two statements
  assert.match(check({ source: "z = 3 x\n", file: "t.myc" }).diagnostics[0].message, /unexpected `x` after the statement/);
});

test("M10 corrections: a did-you-mean that adds, drops or changes a digit is risky, never applied silently", () => {
  const name = (original: string, replacement: string) => classifyFix("E0352", { kind: "name", original, replacement });
  assert.equal(name("count1", "count"), "risky");
  assert.equal(name("count", "count1"), "risky");
  assert.equal(name("var3", "var1"), "risky");
  assert.equal(name("vr1", "var1"), "safe");
  assert.equal(name("totl", "total"), "safe");
  // and end to end: the compiler's own fix for `count1` with only `count` defined is classed risky
  const d = check({ source: "count = 5\nprint(count1)\n", file: "t.myc" }).diagnostics.find((x) => x.code === "E0352")!;
  assert.equal(d.fix?.replacement, "count");
  assert.equal(classifyFix(d.code, { ...d.fix!, original: "count1" }), "risky");
});

test("M10 LSP: rename refuses a new name that would not lex as one name", () => {
  const L = require(path.resolve(__dirname, "../../lsp/server.js"));
  for (const ok of ["var1", "x2y", "item_2", "let1"]) assert.equal(L.isValidName(ok), true, ok);
  for (const bad of ["1var", "var", "let", "a b", "", "2x"]) assert.equal(L.isValidName(bad), false, bad);
  const a = L.analyze("file:///tmp/m10.myc", "var1 = 5\nprint(var1)\n");
  assert.equal(L.renameSymbol(a, { line: 1, character: 7 }, "1var"), null);
  const ok = L.renameSymbol(a, { line: 1, character: 7 }, "count1");
  assert.equal(Object.values(ok.changes as Record<string, unknown[]>).flat().length, 2);
});

test("M10 Linux: no source file statically imports a builtin that older Node lacks (node:sea, node:sqlite)", () => {
  // Colab, Node 18.20.8: `mycel run a.myc` died with ERR_UNKNOWN_BUILTIN_MODULE `node:sea` before running anything.
  const fs = require("node:fs") as typeof import("node:fs");
  const dir = path.resolve(__dirname, "../../src");
  const bad: string[] = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    for (const m of text.matchAll(/^import[^;\n]*from\s+"(node:(?:sea|sqlite))"/gm)) bad.push(`${f}: ${m[1]}`);
  }
  assert.deepEqual(bad, []);
});

test("M10 Linux: JVM warnings on stdout (containers) do not break the Java bridge", { skip: (() => { try { require("node:child_process").execFileSync("java", ["-version"], { stdio: "ignore" }); return false; } catch { return "no java"; } })() }, async () => {
  // Colab: the JVM printed `[0.001s][warning][os,container] Cgroup ...` on stdout and every call failed with
  // "Java bridge sent invalid JSON ... at position 6". JAVA_TOOL_OPTIONS forces the same kind of line on any host.
  const fs = require("node:fs") as typeof import("node:fs"), os = require("node:os") as typeof import("node:os");
  const { JavaBridge } = require("../src/bridges/java") as typeof import("../src/bridges/java");
  const old = process.env.JAVA_TOOL_OPTIONS;
  process.env.JAVA_TOOL_OPTIONS = "-Xlog:os=info:stdout";
  const b = new JavaBridge({ projectDir: fs.mkdtempSync(path.join(os.tmpdir(), "m10-java-")), capabilities: { java: true }, headless: true, timeoutMs: 15000 });
  try {
    const s = await b.importClass("java.lang.String");
    assert.equal(await (await s.valueOf(42n)).toString(), "42");
  } finally {
    b.close();
    if (old === undefined) delete process.env.JAVA_TOOL_OPTIONS; else process.env.JAVA_TOOL_OPTIONS = old;
  }
});

test("M10 REPL: `:reset` forgets names and never re-runs earlier inputs", async () => {
  const s = new ReplSession();
  assert.equal((await s.eval('print("first")')).output, "first\n");
  await s.eval("var1 = 5");
  s.reset();
  assert.equal((await s.eval("print(99)")).output, "99\n");
  const r = await s.eval("var1");
  assert.equal(r.status, "error");
  assert.match(r.text ?? "", /cannot find `var1`/);
  await s.eval("var1 = 7");
  assert.equal((await s.eval("var1")).output, "7\n");
});
