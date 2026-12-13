// assist/mine.mjs — learn the edit vocabulary (the rewrite table) from TRAIN cases only: each injected mistake's diff hunk
// becomes `lhs tokens -> rhs text`, identifiers/numbers on both sides become variables, string literals may be unquoted or
// turned into f-strings. A rule ships only with support in >= 2 families and >= 3 cases. User names never become rules.
import fs from "node:fs";
import { toks, hunks } from "./score.mjs";
const D = new URL("./data/", import.meta.url);
const KEY = new Set("let var fn if else for in while return true false nil and or not when match class struct choice enum interface import from pub public async await try catch throw break continue self extend type spawn defer is".split(" "));
function osa(a, b) { const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 0; j <= b.length; j++) dp[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1); } return dp[a.length][b.length]; }
const isId = (t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t);
const isStr = (t) => /^["'`]/.test(t) || /^f"/.test(t);
const unq = (t) => t.replace(/^f?["'`]|["'`]$/g, "");
export const toF = (t) => (t.startsWith("`") ? 'f"' + t.slice(1, -1).replace(/\$\{([^}]*)\}/g, "{$1}") + '"' : t.startsWith('"') && t.includes("\\(") ? 'f"' + t.slice(1, -1).replace(/\\\(([^)]*)\)/g, "{$1}") + '"' : null);

const lines = fs.readFileSync(new URL("train.jsonl", D), "utf8").trim().split("\n").map((l) => JSON.parse(l));
// vocabulary: tokens seen in >= 5 train families (keywords, builtins, other languages' words; not user names)
const famOf = new Map();
for (const c of lines) for (const t of new Set(toks(c.orig).map((x) => x.t))) { if (!isId(t) && !/^[A-Za-z_]+!$/.test(t)) continue; let s = famOf.get(t); if (!s) famOf.set(t, (s = new Set())); s.add(c.family); }
const vocab = new Set([...famOf].filter(([, s]) => s.size >= 5).map(([t]) => t));
// other languages' words: identifiers the MUTATED texts carry in >= 5 families that are not typos of a Mycel word
const mutFam = new Map();
for (const c of lines) for (const t of new Set(toks(c.text).map((x) => x.t))) { if (!isId(t) && !/^[A-Za-z_]+!$/.test(t)) continue; if (vocab.has(t)) continue; let s = mutFam.get(t); if (!s) mutFam.set(t, (s = new Set())); s.add(c.family); }
const typoOfVocab = (t) => { if (t.length < 4) return false; for (const v of vocab) if (v.length >= 4 && Math.abs(v.length - t.length) <= 2 && osa(v, t) <= 1) return true; return false; };
const foreign = new Set([...mutFam].filter(([t, s]) => s.size >= 5 && !typoOfVocab(t)).map(([t]) => t));
for (const k of KEY) vocab.add(k);

const rules = new Map();
for (const c of lines) {
  const O = toks(c.orig), M = toks(c.text);
  const lineOfM = (i) => c.text.slice(0, M[Math.min(i, M.length - 1)].s).split("\n").length;
  const okLines = new Set(c.mistakes.filter((m) => m.restorable).map((m) => m.line));
  // mistake lines are in ORIG coordinates; earlier edits on other lines never add/remove lines except drop-line templates
  // one mistake can leave two hunks on one line (`let p =` -> `p :=`): merge hunks <= 2 tokens apart on the same line
  const H = [];
  for (const h of hunks(O.map((x) => x.t), M.map((x) => x.t))) {
    const p = H[H.length - 1];
    if (p && h.a0 - p.a1 <= 2 && h.b0 - p.b1 <= 2 && O[p.a0] && O[h.a1 - 1 >= h.a0 ? h.a1 - 1 : h.a0] && c.orig.slice(O[p.a0].s, (O[h.a1 - 1] ?? O[h.a0]).e).indexOf("\n") < 0) { p.a1 = h.a1; p.b1 = h.b1; }
    else H.push({ ...h });
  }
  for (let h of H) {
    if (!O[h.a0] || !okLines.has(c.orig.slice(0, O[h.a0].s).split("\n").length)) continue;
    if (h.a0 === h.a1 || h.b0 === h.b1) { if (!h.a0 || !h.b0) continue; h = { a0: h.a0 - 1, a1: h.a1, b0: h.b0 - 1, b1: h.b1 }; }
    if (h.b1 - h.b0 > 8 || h.a1 - h.a0 > 10) continue;
    const L = M.slice(h.b0, h.b1).map((x) => x.t);
    let rhs = c.orig.slice(O[h.a0].s, O[h.a1 - 1].e);
    if (rhs.includes("\n")) continue;
    const rt = new Set(toks(rhs).map((x) => x.t));
    const vars = new Map();
    let ok = true;
    const lhs = L.map((t) => {
      if (isStr(t) && L.length === 1) {
        if (rt.has(unq(t)) && rhs === unq(t)) { vars.set(t, "$S1u"); return "$S1"; }
        if (toF(t) && rhs === toF(t)) { vars.set(t, "$S1f"); return "$S1"; }
        ok = false; return t;
      }
      if ((isId(t) && !KEY.has(t)) || /^\d/.test(t)) {
        if (rt.has(t)) { if (!vars.has(t)) vars.set(t, `$${vars.size + 1}`); return vars.get(t); }
        if (!vocab.has(t) && !foreign.has(t)) ok = false;
      }
      if (isStr(t)) ok = false;
      return t;
    });
    if (lhs.every((t) => t.startsWith("$") && !t.startsWith("$S"))) continue; // matches any name: too generic to be a rule
    if (!ok || L.some((t) => t.startsWith("#") || t.startsWith("//"))) continue;
    for (const [t, v] of vars) {
      if (v.startsWith("$S")) rhs = v;
      else rhs = rhs.replace(new RegExp(`(?<![A-Za-z0-9_])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`, "g"), v);
    }
    // rhs may not introduce user names
    if (!rhs.startsWith("$S") && toks(rhs).some((x) => isId(x.t) && !vocab.has(x.t) && !KEY.has(x.t))) continue;
    // a single-name typo is the name generator's job, not a rule (rules must generalise past one misspelling)
    if (lhs.length === 1 && isId(lhs[0]) && isId(rhs) && osa(lhs[0], rhs) <= 2 && osa(lhs[0], rhs) * 2 < Math.max(lhs[0].length, rhs.length)) continue;
    if (/\$S/.test(rhs) && lhs.length !== 1) continue;
    const k = lhs.join(" ") + " => " + rhs;
    let r = rules.get(k);
    if (!r) rules.set(k, (r = { lhs, rhs, n: 0, fams: new Set() }));
    r.n++; r.fams.add(c.family);
  }
}
const keep = [...rules.values()].filter((r) => r.fams.size >= 2 && r.n >= 3).sort((a, b) => b.n - a.n).map((r, id) => ({ id, lhs: r.lhs, rhs: r.rhs, n: r.n }));
for (const r of keep) for (const t of r.lhs) if (isId(t)) vocab.add(t);
fs.writeFileSync(new URL("rules.json", D), JSON.stringify({ rules: keep, vocab: [...vocab].sort() }));
console.log(`rules ${keep.length} (of ${rules.size} mined), vocab ${vocab.size}`);
for (const r of keep.slice(0, 60)) console.log(String(r.n).padStart(5), r.lhs.join(" "), "=>", r.rhs);
