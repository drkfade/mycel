// measure-proxy.mjs — API-free proxies for "does the pack reduce Mycel syntax errors?" (no model is run).
//  A. copy-quality of in-context material: the 5 pack examples vs the ```mycel blocks of the docs, judged by the real
//     parser (syntax) and `mycel check` (warnings/errors). A model that copies a block inherits its defects.
//  B. what grammar-constrained decoding could remove: plausible wrong-language mutants of valid samples, rejected by the grammar.
// This does NOT measure model accuracy; see docs/rebuild/reports/M5_mycel_ai_pack.md "not measured".
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parseGBNF, recognize } from "./gbnf.mjs";
import { samples, realParse, LANG } from "./corpus.mjs";
const CLI = path.join(LANG, "bin/mycel");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-measure-"));
function fullCheck(code) {
  const f = path.join(tmp, "x.myc"); fs.writeFileSync(f, code);
  let out = ""; try { out = execFileSync("node", [CLI, "check", "--json", f], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { out = e.stdout ?? ""; }
  try { const d = JSON.parse(out || "[]"); return { err: d.filter((x) => x.severity === "error").length, warn: d.filter((x) => x.severity === "warning").length }; } catch { return { err: 1, warn: 0 }; }
}
const tally = (name, blocks) => {
  let syntaxOk = 0, clean = 0, withErr = 0, withWarn = 0;
  for (const b of blocks) { const p = realParse(b); if (p.ok) syntaxOk++; const c = fullCheck(b); if (c.err) withErr++; else if (c.warn) withWarn++; else clean++; }
  return { source: name, blocks: blocks.length, "syntax ok": syntaxOk, "check clean": clean, "check warnings": withWarn, "check errors": withErr, "clean %": Math.round((100 * clean) / blocks.length) };
};
const pack = fs.readFileSync(path.join(LANG, "ai/prompt_pack.md"), "utf8");
const packBlocks = [...pack.matchAll(/```mycel\n([\s\S]*?)```/g)].map((m) => m[1]);
const docsBlocks = samples().filter((s) => /\.md#\d+$/.test(s.id) && /docs\/(SPEC|HABITS|ENVIRONMENTS|TENSOR)\.md|mycel-for-ai(-short)?\.md/.test(s.id)).map((s) => s.text);
console.table([tally("prompt pack", packBlocks), tally("docs-only (SPEC/HABITS/ENVIRONMENTS/TENSOR + mycel-for-ai*.md)", docsBlocks)]);

const g = parseGBNF(fs.readFileSync(path.join(LANG, "ai/mycel.gbnf"), "utf8"));
const valid = samples().filter((s) => { const r = realParse(s.text, s.id); return r.ok && !r.warnings.length; });
const habits = {
  "def instead of fn": (t) => t.replace(/\bfn\b/, "def"),
  "colon block instead of { }": (t) => t.replace(/\)\s*\{/, "):"),
  "missing closing }": (t) => { const i = t.lastIndexOf("}"); return i < 0 ? t : t.slice(0, i) + t.slice(i + 1); },
  "elif": (t) => t.replace(/else if/, "elif"),
  "C-style for(": (t) => t.replace(/for (\w+) in/, "for ($1 of"),
  "print without ()": (t) => t.replace(/^print\((.*)\)$/m, "print $1"),
  "const instead of let": (t) => t.replace(/\blet\b/, "const"),
  "multi-char single quotes": (t) => t.replace(/"([^"\n{}\\]{2,})"/, "'$1'"),
};
const rows = [];
for (const [name, f] of Object.entries(habits)) {
  let n = 0, parserRejects = 0, grammarRejects = 0, grammarMissesParserError = 0;
  for (const s of valid) {
    const m = f(s.text); if (m === s.text) continue; n++;
    const pr = !realParse(m).ok, gr = !recognize(g, m).ok;
    if (pr) parserRejects++; if (gr) grammarRejects++; if (pr && !gr) grammarMissesParserError++;
  }
  rows.push({ habit: name, mutants: n, "real parser rejects": parserRejects, "grammar rejects": grammarRejects, "syntax errors the grammar lets through": grammarMissesParserError });
}
console.table(rows);
const tot = rows.reduce((a, r) => ({ pr: a.pr + r["real parser rejects"], miss: a.miss + r["syntax errors the grammar lets through"] }), { pr: 0, miss: 0 });
console.log(`syntax errors in the mutants: ${tot.pr}; let through by the grammar: ${tot.miss} (${(100 * (tot.pr - tot.miss) / tot.pr).toFixed(1)}% removed)`);
fs.rmSync(tmp, { recursive: true, force: true });
