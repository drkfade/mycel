// assist/gen_rows.mjs <split> <shard> <nshards> <gist|nogist> — training rows for the M7 model.
// Teacher-forced -aac loop on each case: check, list every edit the grammar allows per diagnostic, label it against the
// clean original (positive = it restores one injected mistake exactly and touches nothing else), then apply the positive
// edits and go again. Verdict target: 0 ok / 1 no (re-check fails) / 2 unsure (re-check passes but the edit is wrong).
// Binary rows: u32 group, u8 y, u8 v, u16 nf, u32 feats[nf] (raw 32-bit hashes; the model takes them mod B).
import fs from "node:fs";
import { createRequire } from "node:module";
import { scoreCase, attribute } from "./score.mjs";
const require = createRequire(import.meta.url);
const DIST = process.env.M7_DIST ?? "/tmp/m7/dist";
const { check } = require(`${DIST}/src/host.js`);
const A = require(`${DIST}/src/assist.js`);
const [split, shard, nshards, variant] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5]];
const OUT = process.env.M7_ROWS ?? "/tmp/m7/rows";
fs.mkdirSync(OUT, { recursive: true });
const R = JSON.parse(fs.readFileSync(new URL("./data/rules.json", import.meta.url)));
const stub = { B: 2 ** 32, rules: R.rules, vocab: new Set(R.vocab) };
const file = process.env.M7_CASES ?? new URL(`./data/${split}.jsonl`, import.meta.url);
const cases = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((_, i) => i % nshards === shard);
const chk = (text, c) => {
  if (c.project) return check({ source: text, file: c.project.entry, roots: [c.project.dir] }).diagnostics;
  return check({ source: text, file: "main.myc" }).diagnostics;
};
const bufs = [];
let group = shard * 1e7, rows = 0, pos = 0, oracleFixed = 0, restorable = 0;
const byTpl = {};
const t0 = Date.now();
for (const c of cases) {
  let state = c.text;
  const others = c.project ? c.project.others.map((t) => ({ text: t })) : [];
  for (let pass = 0; pass < 5; pass++) {
    const diags = chk(state, c);
    if (!diags.length) break;
    const T = A.tokenize(state);
    const lines = state.split("\n").length;
    const cap = Math.min(40, 16 + Math.floor(lines / 250));
    const full = A.buildGist([{ text: state }, ...others]);
    const take = [];
    const base = attribute(c, state);
    for (const d of diags) {
      const gist = variant === "gist" ? full : A.buildGist([{ text: state }], { window: { file: 0, from: (d.line ?? 1) - 15, to: (d.line ?? 1) + 15 } });
      const cands = A.candidatesFor(state, T, d, gist, stub, cap);
      group++;
      for (const cd of cands) {
        const next = state.slice(0, cd.start) + cd.repl + state.slice(cd.end);
        // positive = one more injected mistake is fully restored, nothing becomes wrong, no new edit elsewhere
        const af = attribute(c, next);
        const nf = (a) => a.filter((x) => x === "fixed").length, nw = (a) => a.filter((x) => x === "wrong").length;
        const y = nf(af) > nf(base) && nw(af) <= nw(base) && af.extra <= base.extra ? 1 : 0;
        let v = 0;
        if (!y) {
          const after = chk(next, c);
          const target = after.some((x) => x.code === d.code && x.line === d.line);
          const errs = (a) => a.filter((x) => x.severity !== "warning").length;
          v = !target && errs(after) <= errs(diags) ? 2 : 1;
        }
        const { feats } = A.featurize(state, T, d, cd, cands, gist, stub, diags);
        const b = Buffer.alloc(8 + 4 * feats.length);
        b.writeUInt32LE(group >>> 0, 0); b.writeUInt8(y, 4); b.writeUInt8(v, 5); b.writeUInt16LE(feats.length, 6);
        for (let i = 0; i < feats.length; i++) b.writeUInt32LE(feats[i] >>> 0, 8 + 4 * i);
        bufs.push(b); rows++; pos += y;
        if (y && !take.some((t) => t.start < cd.end && cd.start < t.end)) take.push(cd);
      }
    }
    if (!take.length) break;
    take.sort((a, b) => b.start - a.start);
    for (const t of take) state = state.slice(0, t.start) + t.repl + state.slice(t.end);
  }
  // candidate recall (the oracle): which mistakes could a perfect chooser fix with this edit grammar?
  const out = attribute(c, state);
  const mixed = c.mistakes.some((m) => !m.restorable) ? "mixed" : c.mistakes.length > 1 ? "multi" : "single";
  c.mistakes.forEach((m, i) => { for (const k of [m.tpl, mixed]) { byTpl[k] ??= [0, 0]; if (m.restorable) { byTpl[k][1]++; if (out[i] === "fixed") byTpl[k][0]++; } } if (m.restorable) { restorable++; if (out[i] === "fixed") oracleFixed++; } });
}
fs.writeFileSync(`${OUT}/${split}.${variant}.${shard}.bin`, Buffer.concat(bufs));
fs.writeFileSync(`${OUT}/${split}.${variant}.${shard}.oracle.json`, JSON.stringify(byTpl));
console.log(JSON.stringify({ split, shard, variant, cases: cases.length, rows, pos, oracleFixed, restorable, s: (Date.now() - t0) / 1000 }));
