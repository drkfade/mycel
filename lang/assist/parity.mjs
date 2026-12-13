// assist/parity.mjs <cases.jsonl> <weights.bin> <outdir> [--limit n] — dump every candidate's feature indices (mod B) and the
// TS integer logits for the first -aac pass of each case, for the C99 reference (assist/c/m7.c) to recompute bit for bit.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const DIST = process.env.M7_DIST ?? "/tmp/m7/dist";
const { check } = require(`${DIST}/src/host.js`);
const A = require(`${DIST}/src/assist.js`);
const [file, wfile, outdir] = process.argv.slice(2);
const lim = process.argv.includes("--limit") ? +process.argv[process.argv.indexOf("--limit") + 1] : 1e9;
const m = A.loadModel(fs.readFileSync(wfile));
const cases = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)).slice(0, lim);
const recs = [], logits = [];
let maxF = 0;
for (const c of cases) {
  const chk = c.project ? (t) => check({ source: t, file: c.project.entry, roots: [c.project.dir] }).diagnostics : (t) => check({ source: t, file: "main.myc" }).diagnostics;
  const ds = chk(c.text), T = A.tokenize(c.text);
  const g = A.buildGist([{ text: c.text }, ...(c.project?.others ?? []).map((t) => ({ text: t }))]);
  const cap = Math.min(40, 16 + Math.floor(c.text.split("\n").length / 250));
  for (const d of ds) {
    const cands = A.candidatesFor(c.text, T, d, g, m, cap);
    for (const cd of cands) {
      const { feats } = A.featurize(c.text, T, d, cd, cands, g, m, ds);
      recs.push(feats); maxF = Math.max(maxF, feats.length);
      logits.push([...A.forward(m, feats)].join(" "));
    }
  }
}
const parts = [Buffer.alloc(4)];
parts[0].writeUInt32LE(recs.length);
for (const f of recs) { const b = Buffer.alloc(2 + 4 * f.length); b.writeUInt16LE(f.length, 0); f.forEach((x, i) => b.writeUInt32LE(x, 2 + 4 * i)); parts.push(b); }
fs.mkdirSync(outdir, { recursive: true });
fs.writeFileSync(`${outdir}/feats.bin`, Buffer.concat(parts));
fs.writeFileSync(`${outdir}/logits_ts.txt`, logits.join("\n") + "\n");
console.log(JSON.stringify({ cases: cases.length, candidates: recs.length, maxFeatures: maxF }));
