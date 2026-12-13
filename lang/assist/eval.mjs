// assist/eval.mjs — run a correction system over a case file and score it with the pre-registered rule (score.mjs).
// usage: node assist/eval.mjs <cases.jsonl> <system> [--weights f.bin] [--tau x] [--mode trace|direct] [--nogist] [--auto]
//   system: rules | model.   --auto = only SAFE corrections apply (what -aac does with nobody to ask); default applies
//   every chosen correction (what -dsc does).  Prints one JSON line (and --dump writes per-case outcomes).
import fs from "node:fs";
import { createRequire } from "node:module";
import { attribute } from "./score.mjs";
const require = createRequire(import.meta.url);
const DIST = process.env.M7_DIST ?? "/tmp/m7/dist";
const { check } = require(`${DIST}/src/host.js`);
const A = require(`${DIST}/src/assist.js`);
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const [file, system] = args;
const model = system === "model" ? A.loadModel(fs.readFileSync(opt("--weights", "/tmp/m7/m7.bin"))) : null;
if (system === "model" && !model) { console.error("weights did not load"); process.exit(2); }
const tau = opt("--tau") ? +opt("--tau") : undefined;
const mode = opt("--mode");
const useGist = !args.includes("--nogist");
const auto = args.includes("--auto");
const limit = +opt("--limit", 1e9), shard = +opt("--shard", 0), nshards = +opt("--nshards", 1);
const cases = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((_, i) => i % nshards === shard).slice(0, limit);

const wilson = (k, n) => { if (!n) return [0, 0]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [+((c - w) / d).toFixed(4), +((c + w) / d).toFixed(4)]; };
const tally = () => ({ restorable: 0, fixedR: 0, fixed: 0, wrong: 0, extra: 0, mistakes: 0 });
const T = { all: tally() }, byCat = {}, byTpl = {}, byKind = {};
const edits = { applied: 0, right: 0, direct: 0, directRight: 0, modelOnly: 0, modelOnlyRight: 0 };
const lat = [], latKind = {};
const dump = [];
for (const c of cases) {
  const chk = c.project ? (t) => check({ source: t, file: c.project.entry, roots: [c.project.dir] }).diagnostics : (t) => check({ source: t, file: "main.myc" }).diagnostics;
  const project = c.project ? [{ text: c.text }, ...c.project.others.map((t) => ({ text: t }))] : undefined;
  let state = c.text;
  const t0 = performance.now();
  const seen = new Set([state]);
  for (let pass = 0; pass < 8; pass++) {
    const diags = chk(state);
    if (!diags.length) break;
    const ch = A.chooseCorrections(state, diags, { model, useGist, mode, tau, check: chk, project: project ? [{ text: state }, ...project.slice(1)] : undefined })
      .filter((x) => x.cand && (!auto || x.risk === "safe"));
    if (!ch.length) break;
    ch.sort((a, b) => a.cand.start - b.cand.start);
    const took = [];
    let cursor = 0;
    for (const x of ch) { if (x.cand.start < cursor || (took.length && x.cand.start === took[took.length - 1].cand.start)) continue; took.push(x); cursor = x.cand.end; }
    // per-edit correctness (scoring only; not part of the system's time)
    const t1 = performance.now();
    const base = attribute(c, state);
    const nf = (a) => a.filter((v) => v === "fixed").length, nw = (a) => a.filter((v) => v === "wrong").length;
    for (const x of took) {
      const a = attribute(c, state.slice(0, x.cand.start) + x.cand.repl + state.slice(x.cand.end));
      const right = nf(a) > nf(base) && nw(a) <= nw(base) && a.extra <= base.extra;
      edits.applied++; edits.right += right;
      const direct = x.risk === "safe" && !x.cand.atDecl;
      if (direct) { edits.direct++; edits.directRight += right; }
      if (!x.cand.srcs.has("rules")) { edits.modelOnly++; edits.modelOnlyRight += right; }
    }
    const scoreMs = performance.now() - t1;
    let next = "", cur = 0;
    for (const x of took.sort((a, b) => a.cand.start - b.cand.start)) { next += state.slice(cur, x.cand.start) + x.cand.repl; cur = x.cand.end; }
    next += state.slice(cur);
    if (next === state || seen.has(next)) break;
    seen.add(next); state = next;
    t0 && (lat.scoreMs = (lat.scoreMs ?? 0) + scoreMs);
  }
  const ms = performance.now() - t0;
  lat.push(ms - (lat.scoreMs ?? 0));
  (latKind[c.kind ?? "file"] ??= []).push(ms - (lat.scoreMs ?? 0)); lat.scoreMs = 0;
  const out = attribute(c, state);
  const add = (t, m, o) => { t.mistakes++; if (m.restorable) { t.restorable++; if (o === "fixed") t.fixedR++; } if (o === "fixed") t.fixed++; if (o === "wrong") t.wrong++; };
  c.mistakes.forEach((m, i) => {
    add(T.all, m, out[i]);
    add((byCat[m.cat] ??= tally()), m, out[i]);
    add((byTpl[m.tpl] ??= tally()), m, out[i]);
    const kind = c.mistakes.some((x) => !x.restorable) ? "mixed" : c.mistakes.length > 1 ? "multi" : "single";
    add((byKind[kind] ??= tally()), m, out[i]);
  });
  T.all.extra += out.extra;
  if (args.includes("--dump")) dump.push({ id: c.id, out, extra: out.extra, final: state === c.orig ? "=orig" : state });
}
const fin = (t) => ({ ...t, useful: +(t.fixedR / Math.max(1, t.restorable)).toFixed(4), usefulCI: wilson(t.fixedR, t.restorable),
  precision: +(t.fixed / Math.max(1, t.fixed + t.wrong + (t.extra ?? 0))).toFixed(4), precisionCI: wilson(t.fixed, t.fixed + t.wrong + (t.extra ?? 0)) });
lat.sort((a, b) => a - b);
const res = { file, system, weights: system === "model" ? opt("--weights", "/tmp/m7/m7.bin") : null, mode: mode ?? model?.meta.mode, tau: tau ?? null, useGist, auto, cases: cases.length,
  all: fin(T.all), byKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, fin(v)])),
  byCat: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, fin(v)])), byTpl: Object.fromEntries(Object.entries(byTpl).map(([k, v]) => [k, fin(v)])),
  edits: { ...edits, directShare: +(edits.direct / Math.max(1, edits.applied)).toFixed(4), directPrecision: +(edits.directRight / Math.max(1, edits.direct)).toFixed(4), directCI: wilson(edits.directRight, edits.direct) },
  latencyByKind: Object.fromEntries(Object.entries(latKind).map(([k, v]) => { v.sort((a, b) => a - b); return [k, { n: v.length, p50: +v[Math.floor(v.length / 2)].toFixed(1), p95: +v[Math.floor(v.length * 0.95)].toFixed(1), max: +v[v.length - 1].toFixed(1) }]; })),
  latencyMs: { p50: +lat[Math.floor(lat.length / 2)].toFixed(1), p95: +lat[Math.floor(lat.length * 0.95)].toFixed(1), max: +lat[lat.length - 1].toFixed(1) } };
if (args.includes("--dump")) fs.writeFileSync(opt("--dump"), dump.map((d) => JSON.stringify(d)).join("\n"));
console.log(JSON.stringify(res));
