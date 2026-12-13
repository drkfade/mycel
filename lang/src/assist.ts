// M7 — the Mycel correction model ("the mini-model"). Pure TS, int8, no native deps, optional weights file.
//
// Owner design (10 Dec): the compiler and its rules stay the default. Under -aac/-aacs the SMALL model reads the whole
// file/project into a compact deterministic GIST (symbol table, name frequencies, hashed n-grams; a few KB), then for each
// diagnostic it scores every edit the EDIT GRAMMAR allows (span on the error line or the named symbol's declaration +
// replacement from: the checker's fix-its, the learned rewrite table shipped in the weights file, near-miss names from the
// gist). The best edit is re-checked by the compiler; the trace is fixed-slot (verdict -> why -> fix) and the "why" must
// quote a fact the compiler or the gist actually has. The safe/risky class stays deterministic (diag.ts classifyFix); the
// model can only make a correction LESS automatic. With no weights (or a corrupt file) everything falls back to the rules.
//
// Inference is integer-only (int8 weights, int32 accumulators, floor-shift requantisation) so the C99 reference in
// lang/assist/c/ gives bit-identical outputs.
import { DiagnosticJson, Risk, classifyFix, matchesFix } from "./diag";
import { KEYWORDS as LEX_KEYWORDS, TAUGHT_KEYWORDS } from "./lexer";
import * as fs from "fs";

// ---------------------------------------------------------------- tokens (same rule as lang/assist/score.mjs)
export interface Tok { t: string; s: number; e: number; line: number }
const TOK_RE = /#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/|f?"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`[^`]*`|[A-Za-z_][A-Za-z0-9_]*!?|\d[\d_]*(?:\.\d+)?|\.\.<|\.\.=|\.\.\.|===|!==|\*\*=|\/\/=|[=!<>+\-*\/%&|^?:.]=|=>|->|::|\?\?|\?\.|&&|\|\||\+\+|--|\/\/|\.\.|\S/g;
export function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  const re = new RegExp(TOK_RE.source, "g");
  let m: RegExpExecArray | null, line = 1, k = 0;
  while ((m = re.exec(text))) {
    while (k < m.index) { if (text.charCodeAt(k) === 10) line++; k++; }
    out.push({ t: m[0], s: m.index, e: m.index + m[0].length, line });
  }
  return out;
}
const isIdent = (t: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t);
const KEYWORDS = new Set("let var fn if else for in while return true false nil and or not when match class struct choice enum interface import from pub public async await try catch throw break continue self extend type spawn defer is".split(" "));

// ---------------------------------------------------------------- hashing (FNV-1a 32; the C side only sees indices)
export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

// ---------------------------------------------------------------- the gist (deterministic, bounded: ESP32 budget)
export const GIST_NAMES = 256, GIST_NG = 4096;
export interface GistName { n: number; calls: number; kind: string; line: number; file: number; member: boolean; wraps?: boolean; params?: number }
export interface Gist { names: Map<string, GistName>; ng: Uint8Array; lines: number; files: number; scanned: number }
/** words that introduce a declared name (the new `record`/`choice`/`contract` and the retired spellings) */
const DECL_WORDS = new Set(["let", "var", "fn", "class", "struct", "record", "choice", "enum", "interface", "contract", "type", "for", "extern"]);
const sat = (a: Uint8Array, i: number) => { if (a[i] < 255) a[i]++; };
/** FNV-1a continued over `s`: fnv(a + b) === fnvOn(fnvOn(0x811c9dc5, a), b), with no joined string */
const fnvOn = (h: number, s: string) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
const SEP = (h: number) => Math.imul(h ^ 1, 0x01000193) >>> 0;
/** = fnv(`${a}\u0001${b}\u0001${c}`) % GIST_NG, hashed in place: the gist runs it twice per token and the joined
 * strings were most of a 5k-line file's gist allocation (young-generation growth, +10 MB RSS) */
const ngKey = (a: string, b: string, c = "") => (fnvOn(SEP(fnvOn(SEP(fnvOn(0x811c9dc5, a)), b)), c) >>> 0) % GIST_NG;
const shapeOf = (t: string) => (/^\d/.test(t) ? (t.includes(".") ? "<F>" : "<N>") : /^f?["'`]/.test(t) ? (t.startsWith("f") ? "<FS>" : "<S>") : t.startsWith("#") || t.startsWith("//") ? "<C>" : t);

/** Build the gist from every file of the project (the current one first). Bounded: <= GIST_NAMES names, GIST_NG counters. */
/** newline count + 1, without the throwaway array `split` builds (a 5k-line file is 5k strings) */
const lineCount = (t: string) => { let n = 1; for (let i = t.indexOf("\n"); i >= 0; i = t.indexOf("\n", i + 1)) n++; return n; };
/** line `n` (1-based) of `t`, or "" */
const lineOf = (t: string, n: number) => { let s = 0; for (let k = 1; k < n; k++) { s = t.indexOf("\n", s) + 1; if (s === 0) return ""; } const e = t.indexOf("\n", s); return t.slice(s, e < 0 ? undefined : e); };
/** `toks`: the caller's tokens for that text, reused so a long file is tokenized once (peak RSS, owner 19:15 bar) */
export function buildGist(files: { text: string; toks?: Tok[] }[], opts: { window?: { file: number; from: number; to: number } } = {}): Gist {
  const counts = new Map<string, GistName>();
  const ng = new Uint8Array(GIST_NG);
  let lines = 0, scanned = 0;
  files.forEach((f, fi) => {
    let T = f.toks ?? tokenize(f.text);
    if (opts.window) { if (fi !== opts.window.file) return; T = T.filter((t) => t.line >= opts.window!.from && t.line <= opts.window!.to); }
    lines += lineCount(f.text); scanned += T.length;
    for (let i = 0; i < T.length; i++) {
      const t = T[i].t, p = T[i - 1]?.t ?? "", q = T[i + 1]?.t ?? "";
      if (isIdent(t) && !KEYWORDS.has(t)) {
        let g = counts.get(t);
        if (!g) { g = { n: 0, calls: 0, kind: "use", line: 0, file: fi, member: false }; counts.set(t, g); }
        g.n++;
        if (q === "(" && p !== ".") g.calls++;
        if (p === ".") g.member = true;
        if (DECL_WORDS.has(p) && g.kind === "use") { g.kind = p; g.line = T[i].line; g.file = fi; }
        else if ((p === "(" || p === ",") && q === ":" && g.kind === "use") { g.kind = "param"; g.line = T[i].line; g.file = fi; }
        // Python-style `total = 0` at the start of a line creates the variable
        else if (q === "=" && g.kind === "use" && (i === 0 || T[i - 1].line !== T[i].line)) { g.kind = "assign"; g.line = T[i].line; g.file = fi; }
        // what a function does, in one bit: does its body print? (a project's `show(...)` helper wraps print)
        if (p === "fn" && g.params === undefined && q === "(") {
          // arity, a compiler fact the gist keeps for functions: top-level commas inside the parameter list
          let depth = 0, n = 0, any = false;
          for (let j = i + 1; j < Math.min(T.length, i + 60); j++) { const x = T[j].t; if (x === "(" || x === "[" || x === "<") depth++; else if (x === ")" || x === "]" || x === ">") { depth--; if (depth === 0) break; } else if (depth === 1) { if (x === ",") n++; else any = true; } }
          g.params = any ? n + 1 : 0;
        }
        if (p === "fn" && !g.wraps) {
          let depth = 0, seen = false;
          for (let j = i + 1; j < Math.min(T.length, i + 80); j++) {
            if (T[j].t === "{") { depth++; seen = true; } else if (T[j].t === "}") { depth--; if (seen && depth <= 0) break; }
            else if (seen && depth > 0 && T[j].t === "print" && T[j + 1]?.t === "(") { g.wraps = true; break; }
          }
        }
      }
      const a = shapeOf(p), b = shapeOf(t), c = shapeOf(q);
      sat(ng, ngKey(a, b)); sat(ng, ngKey(a, b, c));
    }
  });
  // keep the most used names (declared ones first): the table is a fixed-size symbol table
  const keep = [...counts.entries()].sort((x, y) => (y[1].kind !== "use" ? 1 : 0) - (x[1].kind !== "use" ? 1 : 0) || y[1].n - x[1].n || (x[0] < y[0] ? -1 : 1)).slice(0, GIST_NAMES);
  return { names: new Map(keep), ng, lines, files: files.length, scanned };
}
/** Serialized size of the gist in bytes (what an ESP32 would hold): names as len+bytes+n+kind+line, plus the counters. */
export function gistBytes(g: Gist): number { let b = GIST_NG; for (const [k] of g.names) b += 1 + Math.min(k.length, 32) + 2 + 2 + 1 + 2; return b + 8; }

// ---------------------------------------------------------------- the model file
export interface Rule { id: number; lhs: string[]; rhs: string; n: number }
export interface ModelFile {
  B: number; D: number; H: number; O: number;
  /** requant: h0 = clamp(floor(relu(acc0 + b0) * M0 / 2^S0)), h1 likewise */
  M0: number; S0: number; M1: number; S1: number;
  E: Int8Array; b0: Int32Array; W1: Int8Array; b1: Int32Array; W2: Int8Array; b2: Int32Array;
  rules: Rule[]; vocab: Set<string>; meta: { tau: number; tauTrace: number; mode: string; useGist: boolean; scale2: number; version: string };
}
const MAGIC = 0x5743374d; // "M7CW"
export function fnvBytes(b: Uint8Array): number { let h = 0x811c9dc5; for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }

/** Parse a weights file. Any defect (size, magic, checksum, shape) returns null: the caller then uses the rules only. */
export function loadModel(buf: Uint8Array | undefined | null): ModelFile | null {
  try {
    if (!buf || buf.length < 64) return null;
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (dv.getUint32(0, true) !== MAGIC || dv.getUint32(4, true) !== 1) return null;
    const body = buf.subarray(0, buf.length - 4);
    if (fnvBytes(body) !== dv.getUint32(buf.length - 4, true)) return null;
    const [B, D, H, O] = [8, 12, 16, 20].map((o) => dv.getUint32(o, true));
    const [M0, S0, M1, S1] = [24, 28, 32, 36].map((o) => dv.getInt32(o, true));
    const jlen = dv.getUint32(40, true);
    let off = 44;
    const meta = JSON.parse(new TextDecoder().decode(buf.subarray(off, off + jlen))); off += jlen;
    off = (off + 3) & ~3;
    // views, not copies: the int8 tables stay in the file buffer (a copy doubled the model's RSS; nothing writes to them)
    const i8 = (n: number) => { const a = new Int8Array(buf.buffer, buf.byteOffset + off, n); off += n; off = (off + 3) & ~3; return a; };
    const i32 = (n: number) => { const a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = dv.getInt32(off + 4 * i, true); off += 4 * n; return a; };
    const E = i8(B * D), b0 = i32(D), W1 = i8(H * D), b1 = i32(H), W2 = i8(O * H), b2 = i32(O);
    if (off !== buf.length - 4 || O !== 4 || !Array.isArray(meta.rules)) return null;
    return { B, D, H, O, M0, S0, M1, S1, E, b0, W1, b1, W2, b2, rules: meta.rules, vocab: new Set(meta.vocab), meta: meta.meta };
  } catch { return null; }
}

const floorShift = (x: number, s: number) => Math.floor(x / 2 ** s);
const clamp8 = (x: number) => (x > 127 ? 127 : x < -127 ? -127 : x);
/** Integer forward pass. Returns the 4 int32 logits: [direct, ok, no, unsure]. Mirrors assist/c/m7.c exactly. */
export function forward(m: ModelFile, feats: Uint32Array, dropMask?: Uint8Array): Int32Array {
  const acc0 = new Int32Array(m.D);
  for (let k = 0; k < feats.length; k++) { if (dropMask && dropMask[k]) continue; const row = feats[k] * m.D; for (let d = 0; d < m.D; d++) acc0[d] += m.E[row + d]; }
  const h0 = new Int32Array(m.D);
  for (let d = 0; d < m.D; d++) { const v = acc0[d] + m.b0[d]; h0[d] = v > 0 ? clamp8(floorShift(v * m.M0, m.S0)) : 0; }
  const h1 = new Int32Array(m.H);
  for (let j = 0; j < m.H; j++) { let a = m.b1[j]; const r = j * m.D; for (let d = 0; d < m.D; d++) a += m.W1[r + d] * h0[d]; h1[j] = a > 0 ? clamp8(floorShift(a * m.M1, m.S1)) : 0; }
  const out = new Int32Array(m.O);
  for (let o = 0; o < m.O; o++) { let a = m.b2[o]; const r = o * m.H; for (let j = 0; j < m.H; j++) a += m.W2[r + j] * h1[j]; out[o] = a; }
  return out;
}

// ---------------------------------------------------------------- the edit grammar: candidates for one diagnostic
export interface Cand {
  start: number; end: number; repl: string; from: string;
  srcs: Set<string>; ruleId?: number; name?: string; nameDist?: number; rulesPick?: boolean; rulesAlts?: number; rulesRisk?: Risk;
  atDecl?: boolean; feats?: Uint32Array; groups?: Uint8Array; facts?: string[];
}
export interface DiagLite { code: string; message: string; line?: number; col?: number; endLine?: number; endCol?: number; severity?: string; fix?: DiagnosticJson["fix"] }

/** OSA distance, bounded */
function osa(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 9;
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
  }
  return dp[a.length][b.length];
}
/** `x ${y}` (JS) or "x \\(y)" (Swift) -> f"x {y}"; null when the string has no interpolation to convert. */
export const toFString = (t: string): string | null => (t.startsWith("`") ? 'f"' + t.slice(1, -1).replace(/\$\{([^}]*)\}/g, "{$1}") + '"' : t.startsWith('"') && t.includes("\\(") ? 'f"' + t.slice(1, -1).replace(/\\\(([^)]*)\)/g, "{$1}") + '"' : null);
const MYCEL_WORDS = [...new Set([...LEX_KEYWORDS, ...TAUGHT_KEYWORDS])].sort();
const BUILTINS = ["print", "len", "sum", "min", "max", "abs", "sorted", "input", "range", "round", "str", "Ok", "Err", "Set", "Error"];
const symbolOf = (msg: string) => /`([A-Za-z_][A-Za-z0-9_]*)`/.exec(msg)?.[1];

export function candidatesFor(text: string, T: Tok[], d: DiagLite, gist: Gist, model: ModelFile | null, cap: number): Cand[] {
  const out = new Map<string, Cand>();
  const add = (c: Omit<Cand, "srcs" | "from">, src: string) => {
    const from = text.slice(c.start, c.end);
    if (from === c.repl) return;
    const k = `${c.start}:${c.end}:${c.repl}`;
    const prev = out.get(k);
    if (prev) { prev.srcs.add(src); Object.assign(prev, Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined))); return; }
    out.set(k, { ...c, from, srcs: new Set([src]) });
  };
  // (1) the checker's own fix-its
  if (d.fix && matchesFix(text, d.fix)) {
    const alts = d.fix.alternatives ?? [d.fix.replacement];
    alts.forEach((a, i) => add({ start: d.fix!.range.start, end: d.fix!.range.end, repl: a, rulesPick: i === 0, rulesAlts: alts.length, rulesRisk: d.fix!.risk, name: d.fix!.kind === "name" ? a : undefined }, "rules"));
  }
  if (!d.line) return [...out.values()];
  const lineToks = T.filter((t) => t.line === d.line);
  const sym = symbolOf(d.message);
  const decl = sym ? gist.names.get(sym) : undefined;
  const declToks = decl && decl.kind !== "use" && decl.file === 0 && decl.line !== d.line ? T.filter((t) => t.line === decl.line) : [];
  // (2) the learned rewrite table (lhs token pattern -> rhs text), on the error line and at the named symbol's declaration
  if (model) for (const [toks, atDecl] of [[lineToks, false], [declToks, true]] as [Tok[], boolean][]) {
    for (const r of model.rules) {
      for (let i = 0; i + r.lhs.length <= toks.length; i++) {
        const bind = new Map<string, string>();
        let ok = true;
        for (let j = 0; j < r.lhs.length && ok; j++) {
          const p = r.lhs[j], t = toks[i + j].t;
          if (p.startsWith("$S")) { if (!/^(f?"|'|`)/.test(t)) ok = false; else bind.set(p, t); }
          else if (p.startsWith("$")) { if (!(isIdent(t) || /^\d/.test(t)) || KEYWORDS.has(t)) ok = false; else if (bind.has(p)) ok = bind.get(p) === t; else bind.set(p, t); }
          else ok = p === t;
        }
        if (!ok) continue;
        let repl: string | null = r.rhs;
        if (repl.startsWith("$S")) { const sv = bind.get(repl.slice(0, 3)) ?? ""; repl = repl.endsWith("u") ? sv.replace(/^f?["'`]|["'`]$/g, "") : toFString(sv); }
        else repl = repl.replace(/\$\d/g, (v) => bind.get(v) ?? v);
        if (repl === null || /\$\d/.test(repl)) continue;
        add({ start: toks[i].s, end: toks[i + r.lhs.length - 1].e, repl, ruleId: r.id, atDecl }, atDecl ? "decl" : "rule");
      }
    }
  }
  // (2b) the same habit fixed the way THIS project writes it: a rewrite to a builtin call (`console.log(` -> `print(`) may
  // instead go to one of the project's own most-called functions (its `show(...)` helper)
  const callees = [...gist.names].filter(([n, g]) => g.calls >= 2 && !BUILTINS.includes(n) && (g.kind === "fn" || !MYCEL_WORDS.includes(n))).sort((a, b) => b[1].calls - a[1].calls || (a[0] < b[0] ? -1 : 1)).slice(0, 3);
  for (const c of [...out.values()]) {
    if (c.ruleId === undefined || !BUILTINS.includes(c.repl)) continue;
    const nx = T.find((t) => t.s >= c.end);
    if (nx?.t !== "(") continue;
    for (const [n] of callees) add({ start: c.start, end: c.end, repl: n, ruleId: c.ruleId, name: n, nameDist: 9 }, "callee");
  }
  // (3) near-miss names from the gist (and the builtins) for identifiers inside the diagnostic's span
  const c0 = d.col ?? 1, c1 = d.endLine === d.line ? (d.endCol ?? c0 + 1) : 1e9;
  const lineStart = text.lastIndexOf("\n", (lineToks[0]?.s ?? 1) - 1) + 1;
  // the span, plus the word just before it ("unexpected `fn`" is often a misspelt word in front of it)
  const firstIn = lineToks.findIndex((t) => t.s - lineStart + 1 + t.t.length >= c0);
  for (const [k, t] of lineToks.entries()) {
    const col = t.s - lineStart + 1;
    if (!isIdent(t.t) || KEYWORDS.has(t.t) || ((col + t.t.length < c0 || col > c1) && k !== firstIn - 1)) continue;
    const member = T[T.indexOf(t) - 1]?.t === ".";
    const pool: [string, number][] = [];
    for (const [n, g] of gist.names) if (n !== t.t && g.member === member || (n !== t.t && member && g.member)) pool.push([n, g.n]);
    if (!member) for (const b of BUILTINS) if (b !== t.t && !gist.names.has(b)) pool.push([b, 0]);
    // a misspelt keyword (`extren fn`) is a near miss too: the words the lexer itself knows
    if (!member) for (const b of MYCEL_WORDS) if (b !== t.t && b.length >= 3) pool.push([b, 0]);
    const scored = pool.map(([n, f]) => [n, osa(t.t.toLowerCase(), n.toLowerCase()) + (t.t.toLowerCase() === n.toLowerCase() ? 0 : 0), f] as [string, number, number])
      .filter(([n, dd]) => dd <= Math.max(1, Math.min(2, Math.floor(t.t.length / 3))) || n.toLowerCase() === t.t.toLowerCase());
    scored.sort((a, b) => a[1] - b[1] || b[2] - a[2]);
    for (const [n, dd] of scored.slice(0, 6)) add({ start: t.s, end: t.e, repl: n, name: n, nameDist: t.t.toLowerCase() === n.toLowerCase() ? 0 : dd }, "name");
  }
  // (4) the misspelling may be in the DECLARATION (`struct Sine` while every use says `Size`): when the unknown name is used
  // more than once and a near name is declared exactly once in this file, offer renaming that declaration instead
  if (sym && T.some((t) => t.t === sym)) {
    for (const c of [...out.values()]) {
      if (!c.name || c.atDecl) continue;
      const g = gist.names.get(c.name);
      if (!g || g.kind === "use" || g.file !== 0 || T.filter((t) => t.t === c.name).length !== 1) continue;
      const dt = T.find((t) => t.line === g.line && t.t === c.name);
      if (dt) add({ start: dt.s, end: dt.e, repl: sym, name: sym, nameDist: c.nameDist, atDecl: true }, "rename");
    }
  }
  const all = [...out.values()];
  // bounded, per source: every checker fix-it, then the best rewrites (rule support) and the closest names (distance,
  // project frequency) share the cap, so one source can never crowd the other out
  const ord = (a: Cand, b: Cand) => a.start - b.start || (a.repl < b.repl ? -1 : 1);
  const fixits = all.filter((c) => c.srcs.has("rules"));
  const rw = all.filter((c) => !c.srcs.has("rules") && c.ruleId !== undefined).sort((a, b) => (model!.rules[b.ruleId!]?.n ?? 0) - (model!.rules[a.ruleId!]?.n ?? 0) || ord(a, b));
  const nm = all.filter((c) => !c.srcs.has("rules") && c.ruleId === undefined).sort((a, b) => (a.nameDist ?? 3) - (b.nameDist ?? 3) || (gist.names.get(b.name!)?.n ?? 0) - (gist.names.get(a.name!)?.n ?? 0) || ord(a, b));
  const room = Math.max(0, cap - fixits.length), half = Math.ceil(room / 2);
  const nTake = Math.min(nm.length, Math.max(half, room - rw.length));
  return [...fixits, ...nm.slice(0, nTake), ...rw.slice(0, room - nTake)];
}

// ---------------------------------------------------------------- features
const bucket = (n: number) => (n <= 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 7 ? 3 : n <= 15 ? 4 : 5);
/** Feature group ids (for the trace's "why"): 0 = diagnostic/edit facts, 1 = gist facts. */
export function featurize(text: string, T: Tok[], d: DiagLite, c: Cand, all: Cand[], gist: Gist, model: ModelFile, diags: DiagLite[] = [d]): { feats: Uint32Array; groups: Uint8Array; facts: string[] } {
  const abs = (t: string | undefined) => (t === undefined ? "<EOL>" : model.vocab.has(t) || KEYWORDS.has(t) ? t : /^\d/.test(t) ? (t.includes(".") ? "<F>" : "<N>") : /^f"/.test(t) ? "<FS>" : /^["']/.test(t) ? "<S>" : t.startsWith("`") ? "<BT>" : isIdent(t) ? "<ID>" : t);
  const f: string[] = [], g: number[] = [];
  const F = (s: string, grp = 0) => { f.push(s); g.push(grp); };
  const code = d.code;
  const rt = tokenize(c.repl).map((x) => x.t), ft = tokenize(c.from).map((x) => x.t);
  const ra = rt.map(abs).join(" "), fa = ft.map(abs).join(" ");
  const iS = T.findIndex((t) => t.s >= c.start), iE = T.findIndex((t) => t.s >= c.end);
  const p1 = abs(T[(iS < 0 ? T.length : iS) - 1]?.t), p2 = abs(T[(iS < 0 ? T.length : iS) - 2]?.t);
  const n1 = abs(T[iE < 0 ? T.length : iE]?.t), n2 = abs(T[(iE < 0 ? T.length : iE) + 1]?.t);
  const lineHead = abs(T.find((t) => t.line === (T[iS]?.line ?? d.line))?.t);
  F("bias"); F(`c=${code}`);
  for (const s of c.srcs) { F(`s=${s}`); F(`c=${code}|s=${s}`); }
  F(`srcs=${[...c.srcs].sort().join("+")}`);
  if (c.ruleId !== undefined) { F(`r=${c.ruleId}`); F(`c=${code}|r=${c.ruleId}`); F(`r=${c.ruleId}|n1=${n1}`); F(`r=${c.ruleId}|p1=${p1}`); F(`r=${c.ruleId}|n2=${n2}`); }
  F(`from=${fa}`); F(`to=${ra}`); F(`from=${fa}|to=${ra}`); F(`c=${code}|to=${ra}`);
  F(`p1=${p1}|to=${ra}`); F(`to=${ra}|n1=${n1}`); F(`p2=${p2}|p1=${p1}|to=${ra}`); F(`to=${ra}|n1=${n1}|n2=${n2}`); F(`head=${lineHead}|to=${ra}`);
  F(`dtok=${bucket(Math.abs(rt.length - ft.length))}|${rt.length > ft.length ? "+" : rt.length < ft.length ? "-" : "="}`);
  if (c.atDecl) F("atDecl"); else F("atLine");
  if (c.rulesPick) F("rulesPick"); if (c.rulesAlts) F(`rulesAlts=${Math.min(c.rulesAlts, 4)}`); if (c.rulesRisk) F(`rulesRisk=${c.rulesRisk}`);
  if (c.srcs.has("rules") && all.length > 1) F("rulesHasRivals");
  F(`ncand=${bucket(all.length)}`);
  // which of the rival replacements for this same span does the project itself use more? (`number` -> Int or Float)
  {
    const ident = (r: string) => tokenize(r).map((x) => x.t).find(isIdent);
    const cnt = (r: string) => { const w = ident(r); return w ? gist.names.get(w)?.n ?? 0 : 0; };
    const riv = all.filter((x) => x !== c && x.start === c.start && x.end === c.end);
    if (riv.length) { const mine = cnt(c.repl), best = Math.max(...riv.map((x) => cnt(x.repl))); const v = mine > best ? "yes" : mine === best ? "tie" : "no"; F(`rmost=${v}`, 1); F(`rmost=${v}|c=${code}`, 1); }
    else F("rmost=alone", 1);
  }
  const em = /expected ([^,]+), found (.+)$/.exec(d.message);
  if (em) { F(`exp=${em[1]}|to=${ra}`); F(`fnd=${em[2]}|to=${ra}`); F(`exp=${em[1]}|fnd=${em[2]}`); }
  const sym = symbolOf(d.message);
  if (sym) F(`symInFrom=${ft.includes(sym)}`);
  // a misspelling is usually written once; a name whose declaration is missing is used again and again, and several
  // diagnostics then cite it (compiler + gist facts that tell a typo from a deleted line)
  if (sym) { const k = diags.filter((x) => symbolOf(x.message) === sym).length; F(`sameSym=${bucket(k)}`); F(`sameSym=${bucket(k)}|s=${c.name ? "name" : "other"}`); }
  if (ft.length === 1 && isIdent(ft[0])) { const fnN = T.filter((t) => t.t === ft[0]).length; F(`fromN=${bucket(fnN)}`); F(`fromN=${bucket(fnN)}|s=${c.name ? "name" : "other"}|c=${code}`); }
  const facts = [`${code} ${sym ? "`" + sym + "`" : em ? `expected ${em[1]} found ${em[2]}` : "`" + (ft.join("") || "(insert)") + "`"}`];
  if (c.name) {
    const gn = gist.names.get(c.name);
    F(`nd=${c.nameDist}`); F(`c=${code}|nd=${c.nameDist}`);
    F(`nlen=${bucket(Math.abs(c.name.length - c.from.length))}`);
    F(`nfirst=${c.name[0] === c.from[0]}`); F(`ncase=${c.name.toLowerCase() === c.from.toLowerCase()}`);
    F(`npre=${c.name.startsWith(c.from) || c.from.startsWith(c.name)}`);
    F(`gfreq=${bucket(gn?.n ?? 0)}`, 1); F(`gkind=${gn?.kind ?? "none"}`, 1); F(`gkind=${gn?.kind ?? "none"}|nd=${c.nameDist}`, 1);
    F(`gfreq=${bucket(gn?.n ?? 0)}|nd=${c.nameDist}`, 1);
    // is this the most used of the close names? (the project's own habit decides "total" vs "totals")
    const rivals = all.filter((x) => x.name && x !== c && x.start === c.start);
    const mine = gn?.n ?? 0, best = Math.max(0, ...rivals.map((x) => gist.names.get(x.name!)?.n ?? 0));
    F(`gmost=${mine > best ? "yes" : mine === best ? "tie" : "no"}`, 1); F(`gmost=${mine > best ? "yes" : mine === best ? "tie" : "no"}|nd=${c.nameDist}`, 1);
    const minD = Math.min(...rivals.map((x) => x.nameDist ?? 9), 9);
    F(`nclosest=${(c.nameDist ?? 9) < minD ? "yes" : (c.nameDist ?? 9) === minD ? "tie" : "no"}`);
    if (gn) facts.push(`gist \`${c.name}\` ${gn.kind} x${gn.n}`);
  }
  // what similar lines do: n-gram hits of the edited window in the gist
  const pr = T[(iS < 0 ? T.length : iS) - 1]?.t ?? "", nx = T[iE < 0 ? T.length : iE]?.t ?? "";
  const rr = rt.length ? rt : [""];
  const hL = gist.ng[ngKey(shapeOf(pr), shapeOf(rr[0]))], hR = gist.ng[ngKey(shapeOf(rr[rr.length - 1]), shapeOf(nx))];
  const h3 = gist.ng[ngKey(shapeOf(pr), shapeOf(rr[0]), shapeOf(rr[1] ?? nx))];
  F(`ngL=${bucket(hL)}`, 1); F(`ngR=${bucket(hR)}`, 1); F(`ng3=${bucket(h3)}`, 1); F(`ngLR=${bucket(Math.min(hL, hR))}|s=${c.name ? "name" : "other"}`, 1);
  if (hL || hR) facts.push(`gist \`${shapeOf(pr)} ${shapeOf(rr[0])}\` x${hL} \`${shapeOf(rr[rr.length - 1])} ${shapeOf(nx)}\` x${hR}`);
  for (const t of rt) if (isIdent(t)) { const gn = gist.names.get(t); F(`rhsName=${bucket(gn?.n ?? 0)}`, 1); F(`rhsCalls=${bucket(gn?.calls ?? 0)}|s=${c.srcs.has("callee") ? "callee" : "other"}`, 1); }
  if (c.srcs.has("callee") || (c.ruleId !== undefined && BUILTINS.includes(c.repl))) {
    // how many arguments does this call pass, and does the helper take that many?
    const k0 = iE < 0 ? T.length : iE;
    let nargs = 0;
    if (T[k0]?.t === "(") { let depth = 0, any = false; for (let j = k0; j < Math.min(T.length, k0 + 200); j++) { const x = T[j].t; if (x === "(" || x === "[" || x === "{") depth++; else if (x === ")" || x === "]" || x === "}") { depth--; if (depth === 0) break; } else if (depth === 1) { if (x === ",") nargs++; else any = true; } } nargs = any ? nargs + 1 : 0; }
    F(`nargs=${Math.min(nargs, 3)}|s=${c.srcs.has("callee") ? "callee" : "rule"}`);
    if (c.srcs.has("callee")) { const gp = gist.names.get(c.repl)?.params; F(`arity=${gp === undefined ? "unknown" : gp === nargs ? "fits" : "differs"}`, 1); }
    // how this project writes it: is the builtin itself used here, and how much is the most-called helper?
    const rule = model.rules[c.ruleId!];
    const b = rule && BUILTINS.includes(rule.rhs) ? rule.rhs : "print";
    F(`builtinUse=${bucket(gist.names.get(b)?.calls ?? 0)}|s=${c.srcs.has("callee") ? "callee" : "rule"}`, 1);
    if (c.srcs.has("callee")) { const gn = gist.names.get(c.repl); F(`calleeWraps=${!!gn?.wraps}`, 1); F(`calleeWraps=${!!gn?.wraps}|calls=${bucket(gn?.calls ?? 0)}`, 1); facts.push(`gist \`${c.repl}\` ${gn?.kind ?? "use"} x${gn?.n ?? 0}`); }
  }
  const feats = new Uint32Array(f.length);
  for (let i = 0; i < f.length; i++) feats[i] = fnv(f[i]) % model.B;
  return { feats, groups: Uint8Array.from(g), facts };
}

// ---------------------------------------------------------------- the trace (fixed slots, grammar-checked, facts verified)
export const TRACE_GBNF = `root    ::= "good? " verdict " -> why? " why " -> fix: " fix
verdict ::= "ok" | "no" | "unsure"
why     ::= code " " fact ("; " fact)?
code    ::= [EW] [0-9] [0-9] [0-9] [0-9]
fact    ::= [^;\\n]{1,80}
fix     ::= "c" [0-9]+ | "abstain"`;
// facts may hold `->`, `>=` or the gist's `<N>`-style shapes; the fixed " -> fix: " tail still anchors the parse
const TRACE_RE = /^good\? (ok|no|unsure) -> why\? ([EW]\d{4}) ([^;\n]{1,80}?)(?:; ([^;\n]{1,80}?))? -> fix: (c\d+|abstain)$/;
export interface Trace { verdict: "ok" | "no" | "unsure"; why: string; fix: string; text: string; valid: boolean }
/** The validator: the trace must parse under the grammar, and every quoted fact must be one the compiler or gist has. */
export function validateTrace(text: string, d: DiagLite, gist: Gist, T: Tok[], src?: string): boolean {
  const lineText = src !== undefined && d.line ? lineOf(src, d.line) : "";
  const m = TRACE_RE.exec(text);
  if (!m || m[2] !== d.code) return false;
  for (const fact of [m[3], m[4]].filter(Boolean) as string[]) {
    const g = /^gist `([A-Za-z_][A-Za-z0-9_]*)` (\w+) x(\d+)$/.exec(fact);
    if (g) { const n = gist.names.get(g[1]); if (!n || n.kind !== g[2] || n.n !== +g[3]) return false; continue; }
    const ng = /^gist `(\S*) (\S*)` x(\d+) `(\S*) (\S*)` x(\d+)$/.exec(fact);
    if (ng) { if (gist.ng[ngKey(ng[1], ng[2])] !== +ng[3] || gist.ng[ngKey(ng[4], ng[5])] !== +ng[6]) return false; continue; }
    const sym = /^`([^`]*)`$/.exec(fact);
    if (sym) { if (!d.message.includes("`" + sym[1] + "`") && !(lineText && lineText.includes(sym[1])) && !T.some((t) => t.line === d.line && sym[1].includes(t.t))) return false; continue; }
    const ef = /^expected (.+) found (.+)$/.exec(fact);
    if (ef) { if (!d.message.includes(`expected ${ef[1]}, found ${ef[2]}`)) return false; continue; }
    return false;
  }
  return true;
}

// ---------------------------------------------------------------- the chooser
export interface Choice {
  diag: DiagLite; cand: Cand | null; risk: Risk; model: boolean; trace: Trace; score: number;
  /** the edit stays on the error line, the compiler re-check passed with no new diagnostics near it */
  rechecked: boolean;
}
export interface AssistOptions {
  model: ModelFile | null;
  /** every project file (the current one first); with useGist=false only a local window is summarised */
  project?: { text: string }[];
  useGist?: boolean;
  /** "trace": accept on the verdict head; "direct": accept on the direct score */
  mode?: "trace" | "direct";
  check: (text: string) => DiagLite[];
  tau?: number;
}
// A new diagnostic only counts against an edit when it is on the edit's own line: fixing a parse error lets the parser go
// on and report OTHER mistakes (hidden until now) on nearby lines, which is progress, not damage (dev: multi-mistake cases
// fell to 47% useful with a +-2 line rule).
const NEAR = 0;
function recheckOk(before: DiagLite[], after: DiagLite[], d: DiagLite, editLine: number, lineDelta: number): boolean {
  const key = (x: DiagLite, shift: number) => `${x.code}|${(x.line ?? 0) + shift}|${x.message.replace(/`[^`]*`/g, "")}`;
  const had = new Set(before.map((x) => key(x, (x.line ?? 0) > editLine ? lineDelta : 0)));
  const target = key(d, (d.line ?? 0) > editLine ? lineDelta : 0);
  if (after.some((x) => key(x, 0) === target && x.code === d.code && Math.abs((x.line ?? 0) - (d.line ?? 0)) <= 0)) return false;
  for (const x of after) if (!had.has(key(x, 0)) && Math.abs((x.line ?? 0) - editLine) <= NEAR) return false;
  const errs = (a: DiagLite[]) => a.filter((x) => x.severity !== "warning").length;
  return true;
}
const splice = (text: string, c: { start: number; end: number; repl: string }) => text.slice(0, c.start) + c.repl + text.slice(c.end);
const sigmoidInt = (x: number, scale: number) => 1 / (1 + Math.exp(-x / scale));

/**
 * Choose at most one correction per diagnostic (or abstain). Candidates come from the edit grammar; the model scores them;
 * the top ones are re-checked by the compiler. Returns choices in source order. Deterministic for a given input.
 */
export function chooseCorrections(text: string, diags: DiagLite[], o: AssistOptions): Choice[] {
  const m = o.model;
  const T = tokenize(text);
  const lines = lineCount(text);
  const cap = Math.min(40, 16 + Math.floor(lines / 250));
  const fullGist = m && o.useGist !== false ? buildGist((o.project ?? [{ text }]).map((f, i) => (i === 0 && f.text === text ? { text, toks: T } : f))) : null;
  const out: Choice[] = [];
  for (const d of diags) {
    const gist = fullGist ?? buildGist([{ text }], { window: { file: 0, from: (d.line ?? 1) - 15, to: (d.line ?? 1) + 15 } });
    const cands = candidatesFor(text, T, d, gist, m, cap);
    const abstain = (why: string, risk: Risk = "risky"): Choice => ({ diag: d, cand: null, risk, model: !!m, score: 0, rechecked: false,
      trace: { verdict: "no", why, fix: "abstain", text: `good? no -> why? ${d.code} ${why} -> fix: abstain`, valid: true } });
    if (!m) { // rules only: exactly today's first fix-it
      const r = cands.find((c) => c.rulesPick);
      if (!r) continue;
      out.push({ diag: d, cand: r, risk: r.rulesRisk ?? "risky", model: false, score: 1, rechecked: false, trace: { verdict: "ok", why: "", fix: "c0", text: "", valid: true } });
      continue;
    }
    if (!cands.length) { out.push(abstain(`\`${symbolOf(d.message) ?? d.code}\``)); continue; }
    const scale = m.meta.scale2;
    const scored = cands.map((c, i) => {
      const { feats, groups, facts } = featurize(text, T, d, c, cands, gist, m, diags);
      c.feats = feats; c.groups = groups; c.facts = facts;
      const lg = forward(m, feats);
      const direct = sigmoidInt(lg[0], scale);
      const mx = Math.max(lg[1], lg[2], lg[3]);
      const z = [lg[1], lg[2], lg[3]].map((v) => Math.exp((v - mx) / scale));
      const pOk = z[0] / (z[0] + z[1] + z[2]);
      return { c, i, lg, direct, pOk, verdict: (["ok", "no", "unsure"] as const)[[lg[1], lg[2], lg[3]].indexOf(mx)] };
    });
    const mode = o.mode ?? (m.meta.mode as "trace" | "direct");
    const key = (s: typeof scored[0]) => (mode === "trace" ? s.pOk : s.direct);
    scored.sort((a, b) => key(b) - key(a) || a.i - b.i);
    const tau = o.tau ?? (mode === "trace" ? m.meta.tauTrace : m.meta.tau);
    let chosen: Choice | null = null;
    let tried = 0;
    const before = diags; // the caller just checked this exact text
    for (const s of scored) {
      if (key(s) < tau || tried >= 3) break;
      if (mode === "trace" && s.verdict !== "ok") continue;
      tried++;
      const next = splice(text, s.c);
      const editLine = lineCount(text.slice(0, s.c.start));
      const delta = lineCount(next) - lines;
      if (!recheckOk(before, o.check(next), d, editLine, delta)) continue;
      // why: the fact group that moved the score most (ablate each group; integer forward, so the same in C)
      let gi = 0;
      if (s.c.facts!.length > 1) {
        const drop = (grp: number) => forward(m, s.c.feats!, Uint8Array.from(s.c.groups!, (x) => (x === grp ? 1 : 0)));
        const base = mode === "trace" ? s.lg[1] : s.lg[0];
        const d1 = base - (mode === "trace" ? drop(1)[1] : drop(1)[0]);
        if (d1 > 0) gi = 1;
      }
      const why = gi === 1 ? `${s.c.facts![0].slice(6)}; ${s.c.facts![1]}` : s.c.facts![0].slice(6);
      const text_ = `good? ${s.verdict === "ok" || mode === "direct" ? "ok" : s.verdict} -> why? ${d.code} ${why} -> fix: c${s.i}`;
      const valid = validateTrace(text_, d, gist, T, text);
      if (!valid) { chosen = abstain(`\`${symbolOf(d.message) ?? d.code}\``); break; } // an invented fact = abstain
      // deterministic risk: the table decides; the model can only demote (second close candidate that also passes -> risky)
      let risk: Risk = s.c.srcs.has("rules") && s.c.rulesRisk ? s.c.rulesRisk : classifyFix(d.code, { replacement: s.c.repl, original: s.c.from, kind: s.c.name ? "name" : undefined, alternatives: undefined });
      if (s.c.atDecl) risk = "risky"; // outside the error line
      if (/\n/.test(s.c.from) || /\n/.test(s.c.repl)) risk = "risky";
      const second = scored.find((x) => x !== s && key(x) >= tau && x.c.start <= s.c.end && s.c.start <= x.c.end);
      if (second && key(s) - key(second) < 0.2) risk = "risky";
      if (mode === "trace" && s.pOk < 0.9) risk = "risky";
      chosen = { diag: d, cand: s.c, risk, model: true, score: key(s), rechecked: true, trace: { verdict: "ok", why, fix: `c${s.i}`, text: text_, valid } };
      break;
    }
    out.push(chosen ?? abstain(`\`${symbolOf(d.message) ?? d.code}\``));
  }
  return out;
}

/** The -aac loop over one file: check, choose, apply non-overlapping chosen edits, re-check; at most 8 passes. */
export function correctText(text: string, o: AssistOptions & { acceptRisky?: boolean }): { text: string; applied: Choice[]; passes: number } {
  const applied: Choice[] = [];
  const seen = new Set([text]);
  let passes = 0;
  for (; passes < 8; passes++) {
    const diags = o.check(text);
    if (!diags.length) break;
    const project = o.project ? [{ text }, ...o.project.slice(1)] : undefined;
    const ch = chooseCorrections(text, diags, { ...o, project }).filter((c) => c.cand && (o.acceptRisky !== false || c.risk === "safe"));
    if (!ch.length) break;
    ch.sort((a, b) => a.cand!.start - b.cand!.start);
    let next = "", cursor = 0;
    const took: Choice[] = [];
    for (const c of ch) { if (c.cand!.start < cursor || (took.length && c.cand!.start === took[took.length - 1].cand!.start)) continue; next += text.slice(cursor, c.cand!.start) + c.cand!.repl; cursor = c.cand!.end; took.push(c); }
    next += text.slice(cursor);
    if (next === text || seen.has(next)) break;
    seen.add(next); applied.push(...took); text = next;
  }
  return { text, applied, passes };
}

// ---------------------------------------------------------------- writer (tests, tools) and the M6 adapter
/** Serialise a model in the exact layout loadModel / assist/c/m7.c read (little-endian, 4-byte aligned, FNV-1a trailer). */
export function packModel(m: Omit<ModelFile, "vocab"> & { vocab: Iterable<string> }): Uint8Array {
  const js = new TextEncoder().encode(JSON.stringify({ rules: m.rules, vocab: [...m.vocab], meta: m.meta }));
  const parts: number[] = [];
  const u32 = (v: number) => { parts.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); };
  const pad = () => { while (parts.length % 4) parts.push(0); };
  [MAGIC, 1, m.B, m.D, m.H, m.O, m.M0, m.S0, m.M1, m.S1, js.length].forEach(u32);
  parts.push(...js); pad();
  const i8 = (a: Int8Array) => { for (const v of a) parts.push(v & 255); pad(); };
  const i32 = (a: Int32Array) => { for (const v of a) u32(v); };
  i8(m.E); i32(m.b0); i8(m.W1); i32(m.b1); i8(m.W2); i32(m.b2);
  const body = Uint8Array.from(parts);
  const h = fnvBytes(body);
  const out = new Uint8Array(body.length + 4);
  out.set(body); out.set([h & 255, (h >>> 8) & 255, (h >>> 16) & 255, (h >>> 24) & 255], body.length);
  return out;
}

/** Where `ply` installs the optional weights (never bundled until the owner OKs it): $MYCEL_CORRECTOR or ~/.mycel/models. */
export function weightsPath(env: Record<string, string | undefined> = process.env): string {
  return env.MYCEL_CORRECTOR || `${env.HOME ?? env.USERPROFILE ?? "."}/.mycel/models/m7-corrector.bin`;
}
/** Load the installed weights; absent or corrupt -> null (the caller keeps today's rules, unchanged). */
export function loadInstalledModel(readFile: (p: string) => Uint8Array = (p) => fs.readFileSync(p)): ModelFile | null {
  try { return loadModel(readFile(weightsPath())); } catch { return null; }
}

/**
 * Adapter for M6's `Chooser` (lang/src/corrections.ts): the model picks WHICH compiler fix-its to apply (and which tied
 * alternative), or abstains. Model-written edits cannot be expressed through that interface yet (it carries indices only);
 * they come from chooseCorrections() above. With no model the given rules chooser runs unchanged (same output as today).
 */
export function modelChooser(model: ModelFile | null, rules: (d: DiagnosticJson[], s: string) => { candidates: { diagnostic: number; alternative?: number }[]; abstain: boolean },
  check: (text: string) => DiagLite[], project?: { text: string }[]) {
  return (diagnostics: DiagnosticJson[], source: string) => {
    if (!model) return rules(diagnostics, source);
    const picks = chooseCorrections(source, diagnostics, { model, check, project });
    const candidates: { diagnostic: number; alternative?: number }[] = [];
    picks.forEach((p, i) => {
      if (!p.cand || !p.cand.srcs.has("rules")) return;
      const d = diagnostics[i];
      const alts = d.fix?.alternatives ?? [d.fix?.replacement];
      const k = alts.indexOf(p.cand.repl);
      if (k >= 0) candidates.push(k > 0 ? { diagnostic: i, alternative: k } : { diagnostic: i });
    });
    return { candidates, abstain: candidates.length === 0 };
  };
}
