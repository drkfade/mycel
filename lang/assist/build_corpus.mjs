// assist/build_corpus.mjs — M7 corpus: clean in-repo seeds (+ renamed synthetic variants) with 0-3 injected mistakes.
// Splits are by PROGRAM FAMILY (shingle-Jaccard clusters of seeds) and by TEMPLATE (TEST_ONLY never leaves the split set).
// Writes data/{train,dev,natural,split}.jsonl and data/corpus_stats.json. Synthetic + in-repo text only.
import fs from "node:fs";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { toks } from "./score.mjs";
import { TEMPLATES, TEST_ONLY, analyse, sitesOf, applySites, rng } from "./mutate.mjs";
const require = createRequire(import.meta.url);
const DIST = process.env.M7_DIST ?? "/tmp/m7/dist";
const { check } = require(`${DIST}/src/host.js`);
const D = new URL("./data/", import.meta.url);
const seeds = JSON.parse(fs.readFileSync(new URL("seeds_clean.json", D)));

// ---- families: union-find over token 3-shingle Jaccard >= 0.5
const sh = seeds.map((s) => { const t = toks(s.text).map((x) => x.t); const set = new Set(); for (let i = 0; i + 2 < t.length; i++) set.add(t[i] + " " + t[i + 1] + " " + t[i + 2]); return set; });
const par = seeds.map((_, i) => i);
const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
const jac = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
for (let i = 0; i < seeds.length; i++) for (let j = i + 1; j < seeds.length; j++) if (jac(sh[i], sh[j]) >= 0.5) par[find(i)] = find(j);
const fam = seeds.map((s, i) => seeds[find(i)].id);
const h01 = (s) => parseInt(crypto.createHash("sha1").update("m7|" + s).digest("hex").slice(0, 8), 16) / 2 ** 32;
const splitOf = (f) => { const u = h01(f); return u < 0.7 ? "train" : u < 0.8 ? "dev" : "test"; };

// ---- synthetic variants: consistent renaming of user-declared names with domain words (checked clean afterwards)
const DOMAINS = [
  "price cart item total tax discount order basket amount coupon",
  "grade student score course lesson mark teacher average class_size exam",
  "speed distance time fuel route stop driver trip leg mileage",
  "temp reading sensor sample window peak level alarm limit device",
  "word line page chapter title author count text para index",
  "player level health coins enemy round bonus lives power map",
  "task queue job worker retry delay status result batch slot",
  "pixel width height color frame layer scale offset row col",
];
const RES = new Set(["print", "len", "sum", "min", "max", "range", "input", "main", "self", "abs", "sorted", "str", "int", "float", "Ok", "Err", "Some", "Error", "Set", "List", "Map", "map", "filter", "reduce", "append", "keys", "values", "items", "get", "set", "join", "split"]);
function rename(text, r) {
  const A = analyse(text);
  const names = [...A.declared.keys()].filter((n) => /^[a-z][a-zA-Z0-9_]*$/.test(n) && !RES.has(n) && n.length >= 2);
  if (!names.length) return null;
  const words = DOMAINS[Math.floor(r() * DOMAINS.length)].split(" ");
  const used = new Set(A.T.map((t) => t.t)), map = new Map();
  for (const n of names) {
    for (let k = 0; k < 6; k++) {
      const w = words[Math.floor(r() * words.length)] + (r() < 0.3 ? ["s", "Total", "Count", "List", "2", "Max"][Math.floor(r() * 6)] : "");
      if (!used.has(w) && ![...map.values()].includes(w)) { map.set(n, w); used.add(w); break; }
    }
  }
  if (!map.size) return null;
  let out = "", last = 0;
  for (let i = 0; i < A.T.length; i++) {
    const t = A.T[i];
    if (map.has(t.t) && A.T[i - 1]?.t !== "." && !(A.T[i + 1]?.t === ":" && ["(", ","].includes(A.T[i - 1]?.t) && !A.declared.has(t.t))) { out += text.slice(last, t.s) + map.get(t.t); last = t.e; }
    else if (/^f?"/.test(t.t) && t.t.includes("{")) { // rename inside f-string holes
      const inner = t.t.replace(/\{([^}]*)\}/g, (m, e) => "{" + e.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (w) => map.get(w) ?? w) + "}");
      out += text.slice(last, t.s) + inner; last = t.e;
    }
  }
  out += text.slice(last);
  const c = check({ source: out, file: "main.myc" });
  return c.diagnostics.length ? null : out;
}

// ---- per-mutation facts: does it ALONE raise a diagnostic near itself (restorable shape)?
const lineAt = (text, off) => text.slice(0, off).split("\n").length;
function single(text, tpl, s) {
  const mut = applySites(text, [s]);
  if (mut === null) return null;
  const c = check({ source: mut, file: "main.myc" });
  const L = lineAt(mut, s.start);
  const near = c.diagnostics.some((d) => {
    if (d.line && Math.abs(d.line - L) <= 1) return true;
    const sym = /`([A-Za-z_][A-Za-z0-9_]*)`/.exec(d.message)?.[1];
    if (sym) { const A = analyse(mut); const dd = A.declared.get(sym); if (dd && A.T[dd.at].line === L) return true; }
    return false;
  });
  return { diags: c.diagnostics.length, near, restorable: tpl.bounded !== false && near, codes: [...new Set(c.diagnostics.map((d) => d.code))] };
}

const LANG_T = (lang) => TEMPLATES.filter((t) => t.lang === lang);
const GENERIC = TEMPLATES.filter((t) => t.lang === "Any");
const LANGS = ["Python", "JavaScript", "TypeScript", "Java", "Go", "Rust", "Swift"];

function makeCase(id, base, pool, r, k, extra = {}) {
  const A = analyse(base.text);
  const chosen = [];
  const usedLines = new Set();
  // balance: typo / dropped-line templates apply almost everywhere, so a language's own habits are drawn first 60% of
  // the time, and at most one typo and one no-fix mistake go into a case
  const shuffle = (a) => a.map((x) => [r(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const own = pool.filter((t) => t.lang !== "Any"), gen = pool.filter((t) => t.lang === "Any");
  const order = r() < 0.6 ? [...shuffle(own), ...shuffle(gen)] : shuffle(pool);
  let typo = 0, nofix = 0;
  for (const tpl of order) {
    if (chosen.length >= k) break;
    if ((tpl.cat === "typo" && typo) || ((tpl.cat === "nofix" || tpl.cat === "match") && nofix)) continue;
    const sites = sitesOf(tpl, base.text, r, A).filter((s) => !usedLines.has(lineAt(base.text, s.start)));
    if (!sites.length) continue;
    const s = sites[Math.floor(r() * sites.length)];
    const f = single(base.text, tpl, s);
    if (!f) continue;
    if (tpl.cat === "typo") typo++; if (tpl.cat === "nofix" || tpl.cat === "match") nofix++;
    chosen.push({ tpl: tpl.id, cat: tpl.cat, lang: tpl.lang, site: s, line: lineAt(base.text, s.start), ...f });
    usedLines.add(lineAt(base.text, s.start));
  }
  if (!chosen.length) return null;
  const text = applySites(base.text, chosen.map((c) => c.site));
  if (text === null || text === base.text) return null;
  const c = check({ source: text, file: "main.myc" });
  return { id, seed: base.id, family: base.family, orig: base.text, text, mistakes: chosen.map(({ site, ...m }) => m), diags0: c.diagnostics.length, ...extra };
}

const out = { train: [], dev: [], natural: [], split: [] };
const stats = { seeds: seeds.length, families: new Set(fam).size, variants: 0, splitSeeds: { train: 0, dev: 0, test: 0 } };
for (let i = 0; i < seeds.length; i++) {
  const s = { ...seeds[i], family: fam[i] };
  const sp = splitOf(s.family);
  stats.splitSeeds[sp]++;
  const r = rng(i * 7919 + 17);
  const variants = [s];
  for (let v = 0; v < (sp === "test" ? 2 : 4); v++) { const t = rename(s.text, r); if (t && !variants.some((x) => x.text === t)) variants.push({ ...s, id: `${s.id}~r${v}`, text: t, renamed: true }); }
  stats.variants += variants.length - 1;
  const allowed = (t) => !TEST_ONLY.has(t.id);
  if (sp === "test") {
    // natural: the human-written seed itself, one source language at a time (+ the generic mistakes), seen templates only
    for (const lang of LANGS) {
      const k = 1 + Math.floor(r() * 3);
      const c = makeCase(`nat:${s.id}:${lang}`, s, [...LANG_T(lang), ...GENERIC].filter(allowed), r, k, { lang });
      if (c) out.natural.push(c);
    }
    // split: renamed variants of test families; each case carries at least one TEST-ONLY template when one applies
    for (const v of variants) for (let j = 0; j < 5; j++) {
      const k = 1 + Math.floor(r() * 3);
      const to = TEMPLATES.filter((t) => TEST_ONLY.has(t.id));
      const pool = j % 2 === 0 ? to : TEMPLATES;
      const c = makeCase(`split:${v.id}:${j}`, v, pool, r, k);
      if (c) out.split.push(c);
    }
  } else {
    for (const v of variants) {
      for (const lang of LANGS) {
        const k = 1 + Math.floor(r() * 3);
        const c = makeCase(`${sp}:${v.id}:${lang}`, v, [...LANG_T(lang), ...GENERIC].filter(allowed), r, k, { lang });
        if (c) out[sp].push(c);
      }
    }
  }
}
// ---- leakage check: no test case's clean text may be a near-duplicate (Jaccard >= 0.8) of any train/dev clean text
const shOf = (t) => { const a = toks(t).map((x) => x.t); const set = new Set(); for (let i = 0; i + 2 < a.length; i++) set.add(a[i] + " " + a[i + 1] + " " + a[i + 2]); return set; };
const trainSh = [...new Set([...out.train, ...out.dev].map((c) => c.orig))].map(shOf);
let leaks = 0, maxJ = 0;
for (const o of new Set([...out.natural, ...out.split].map((c) => c.orig))) {
  const a = shOf(o);
  for (const b of trainSh) { const j = jac(a, b); if (j > maxJ) maxJ = j; if (j >= 0.8) { leaks++; break; } }
}
stats.leakage = { testTexts: new Set([...out.natural, ...out.split].map((c) => c.orig)).size, nearDupOfTrain: leaks, maxJaccard: +maxJ.toFixed(3) };
for (const k of Object.keys(out)) {
  fs.writeFileSync(new URL(`${k}.jsonl`, D), out[k].map((c) => JSON.stringify(c)).join("\n") + "\n");
  const m = out[k].flatMap((c) => c.mistakes);
  stats[k] = { cases: out[k].length, mistakes: m.length, restorable: m.filter((x) => x.restorable).length, testOnly: m.filter((x) => TEST_ONLY.has(x.tpl)).length };
}
const tplLeak = out.train.concat(out.dev).flatMap((c) => c.mistakes).filter((m) => TEST_ONLY.has(m.tpl)).length;
stats.testOnlyInTrain = tplLeak;
fs.writeFileSync(new URL("corpus_stats.json", D), JSON.stringify(stats, null, 1));
console.log(JSON.stringify(stats, null, 1));
