// gbnf.mjs — a tiny GBNF (llama.cpp grammar format) reader + Earley recognizer, standard library only.
// Why it exists: the checks must prove `mycel.gbnf` accepts real Mycel and rejects bad Mycel WITHOUT llama.cpp or a
// model on this 16 GB Mac. Supported GBNF subset: `name ::= alt | alt`, "literals" (\n \t \r \\ \" \xHH \uHHHH),
// [char classes] and [^negated], ( groups ), `* + ?`, `#` comments, rules continued over lines until the next `name ::=`.
// Not supported (not used): `.`, `{m,n}`, `\U`. Recognition is character (code point) level, like a constrained decoder.

export function parseGBNF(text) {
  // -- tokenise into rules --
  const lines = text.split("\n");
  const ruleSrc = []; // [name, body]
  for (const raw of lines) {
    const line = stripComment(raw);
    const m = /^([A-Za-z][A-Za-z0-9-]*)\s*::=(.*)$/.exec(line);
    if (m) ruleSrc.push([m[1], m[2]]);
    else if (line.trim()) {
      if (!ruleSrc.length) throw new Error("grammar text before first rule: " + line);
      ruleSrc[ruleSrc.length - 1][1] += "\n" + line;
    }
  }
  const names = new Map();
  ruleSrc.forEach(([n], i) => { if (names.has(n)) throw new Error("duplicate rule " + n); names.set(n, i); });
  const prods = []; // {lhs, rhs:[sym]}; sym = number (nonterminal id) | {set} terminal
  const nts = ruleSrc.map(([n]) => n);
  let anon = 0;
  const newNt = (hint) => { nts.push(hint + "#" + anon++); return nts.length - 1; };

  for (const [name, body] of ruleSrc) {
    const p = new Body(body, names, prods, newNt);
    const alts = p.alternatives();
    p.skipWs(true);
    if (p.i < body.length) throw new Error(`rule ${name}: unexpected '${body.slice(p.i, p.i + 12)}'`);
    for (const rhs of alts) prods.push({ lhs: names.get(name), rhs });
  }
  if (!names.has("root")) throw new Error("grammar has no root rule");
  return finish({ nts, prods, root: names.get("root") });
}

function stripComment(line) {
  let inStr = false, inCls = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\") { i++; continue; }
    if (inStr) { if (c === '"') inStr = false; continue; }
    if (inCls) { if (c === "]") inCls = false; continue; }
    if (c === '"') inStr = true; else if (c === "[") inCls = true; else if (c === "#") return line.slice(0, i);
  }
  return line;
}

class Body {
  constructor(s, names, prods, newNt) { this.s = s; this.i = 0; this.names = names; this.prods = prods; this.newNt = newNt; }
  skipWs() { while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++; }
  // alternatives -> array of sequences (each an array of symbols)
  alternatives() {
    const alts = [this.sequence()];
    for (;;) { this.skipWs(); if (this.s[this.i] === "|") { this.i++; alts.push(this.sequence()); } else break; }
    return alts;
  }
  sequence() {
    const seq = [];
    for (;;) {
      this.skipWs();
      const c = this.s[this.i];
      if (c === undefined || c === "|" || c === ")") break;
      let atoms = this.atom();
      this.skipWs();
      const q = this.s[this.i];
      if (q === "*" || q === "+" || q === "?") {
        this.i++;
        const sym = atoms.length === 1 ? atoms[0] : this.group([atoms]);
        const nt = this.newNt("rep");
        if (q === "*") { this.prods.push({ lhs: nt, rhs: [nt, sym] }); this.prods.push({ lhs: nt, rhs: [] }); }
        else if (q === "+") { this.prods.push({ lhs: nt, rhs: [nt, sym] }); this.prods.push({ lhs: nt, rhs: [sym] }); }
        else { this.prods.push({ lhs: nt, rhs: [sym] }); this.prods.push({ lhs: nt, rhs: [] }); }
        atoms = [nt];
      }
      seq.push(...atoms);
    }
    return seq;
  }
  group(alts) { const nt = this.newNt("grp"); for (const a of alts) this.prods.push({ lhs: nt, rhs: a }); return nt; }
  atom() {
    const c = this.s[this.i];
    if (c === '"') return this.literal();
    if (c === "[") return [this.charClass()];
    if (c === "(") {
      this.i++;
      const alts = this.alternatives();
      this.skipWs();
      if (this.s[this.i] !== ")") throw new Error("missing ) near " + this.s.slice(this.i - 20, this.i + 5));
      this.i++;
      return [this.group(alts)];
    }
    const m = /^[A-Za-z][A-Za-z0-9-]*/.exec(this.s.slice(this.i));
    if (!m) throw new Error("bad grammar near: " + this.s.slice(this.i, this.i + 20));
    this.i += m[0].length;
    if (!this.names.has(m[0])) throw new Error("undefined rule " + m[0]);
    return [this.names.get(m[0])];
  }
  escape() { // after backslash
    const c = this.s[this.i++];
    if (c === "n") return 10; if (c === "t") return 9; if (c === "r") return 13;
    if (c === "x") { const h = this.s.slice(this.i, this.i + 2); this.i += 2; return parseInt(h, 16); }
    if (c === "u") { const h = this.s.slice(this.i, this.i + 4); this.i += 4; return parseInt(h, 16); }
    return c.codePointAt(0);
  }
  literal() {
    this.i++; const out = [];
    while (this.s[this.i] !== '"') {
      if (this.i >= this.s.length) throw new Error("unterminated literal");
      let cp;
      if (this.s[this.i] === "\\") { this.i++; cp = this.escape(); }
      else { cp = this.s.codePointAt(this.i); this.i += cp > 0xffff ? 2 : 1; }
      out.push({ set: { ranges: [[cp, cp]], neg: false } });
    }
    this.i++;
    return out;
  }
  charClass() {
    this.i++;
    let neg = false;
    if (this.s[this.i] === "^") { neg = true; this.i++; }
    const ranges = [];
    const next = () => {
      if (this.s[this.i] === "\\") { this.i++; return this.escape(); }
      const cp = this.s.codePointAt(this.i); this.i += cp > 0xffff ? 2 : 1; return cp;
    };
    while (this.s[this.i] !== "]") {
      if (this.i >= this.s.length) throw new Error("unterminated [");
      const lo = next();
      if (this.s[this.i] === "-" && this.s[this.i + 1] !== "]") { this.i++; ranges.push([lo, next()]); } else ranges.push([lo, lo]);
    }
    this.i++;
    return { set: { ranges, neg } };
  }
}

function finish(g) {
  const n = g.nts.length;
  g.byLhs = Array.from({ length: n }, () => []);
  g.prods.forEach((p, i) => { p.id = i; g.byLhs[p.lhs].push(p); });
  // nullable set (fixpoint)
  const nullable = new Array(n).fill(false);
  for (let ch = true; ch;) {
    ch = false;
    for (const p of g.prods) if (!nullable[p.lhs] && p.rhs.every((s) => typeof s === "number" && nullable[s])) { nullable[p.lhs] = true; ch = true; }
  }
  g.nullable = nullable;
  return g;
}

const inSet = (set, cp) => { let hit = false; for (const [lo, hi] of set.ranges) if (cp >= lo && cp <= hi) { hit = true; break; } return hit !== set.neg; };

/**
 * Earley recognizer. Returns {ok:true} or {ok:false, at:<index of the first code point that no parse can accept>, expected:[...]}
 * `at` equals text.length when the input is a valid prefix but incomplete.
 */
export function recognize(g, text) {
  const cps = Array.from(text, (c) => c.codePointAt(0));
  const N = cps.length;
  // item = prod.id, dot, origin  -> packed into a number
  const D = 1 << 12; // max rhs length (dot) 4096
  const chart = []; // per position: {seen:Set, list:[], waiting: Map<nt, items[]>}
  const mk = () => ({ seen: new Set(), list: [], waiting: new Map(), done: new Map() });
  const key = (pid, dot, org) => (pid * D + dot) * (N + 1) + org;
  const add = (k, pid, dot, org) => {
    const S = chart[k], kk = key(pid, dot, org);
    if (S.seen.has(kk)) return;
    S.seen.add(kk); S.list.push([pid, dot, org]);
  };
  for (let i = 0; i <= N; i++) chart.push(mk());
  for (const p of g.byLhs[g.root]) add(0, p.id, 0, 0);
  for (let k = 0; k <= N; k++) {
    const S = chart[k];
    for (let idx = 0; idx < S.list.length; idx++) {
      const [pid, dot, org] = S.list[idx];
      const p = g.prods[pid];
      if (dot === p.rhs.length) { // complete
        const lhs = p.lhs;
        let d = S.done.get(lhs); if (!d) S.done.set(lhs, (d = new Set()));
        if (d.has(org)) continue; // identical completion already propagated
        d.add(org);
        const w = chart[org].waiting.get(lhs);
        if (w) for (let j = 0; j < w.length; j++) add(k, w[j][0], w[j][1] + 1, w[j][2]);
        continue;
      }
      const sym = p.rhs[dot];
      if (typeof sym === "number") { // predict
        let w = S.waiting.get(sym); if (!w) S.waiting.set(sym, (w = []));
        w.push([pid, dot, org]);
        for (const q of g.byLhs[sym]) add(k, q.id, 0, k);
        if (g.nullable[sym]) add(k, pid, dot + 1, org);
        else { // completions of sym that already finished at this position (origin k) are covered by `nullable`; later ones via waiting
          const d = S.done.get(sym);
          if (d) for (const o of d) if (o === k) add(k, pid, dot + 1, org);
        }
        // a completion of `sym` with origin == k that happened BEFORE this waiter registered is handled above (o === k)
      } else if (k < N && inSet(sym.set, cps[k])) { // scan
        add(k + 1, pid, dot + 1, org);
      }
    }
    if (k < N && chart[k + 1].list.length === 0) {
      const expected = new Set();
      for (const [pid, dot] of S.list) { const p = g.prods[pid]; const s = p.rhs[dot]; if (s && typeof s !== "number") expected.add(describe(s.set)); }
      return { ok: false, at: k, expected: [...expected].slice(0, 12) };
    }
  }
  const E = chart[N];
  for (const [pid, dot, org] of E.list) { const p = g.prods[pid]; if (p.lhs === g.root && org === 0 && dot === p.rhs.length) return { ok: true }; }
  const expected = new Set();
  for (const [pid, dot] of E.list) { const p = g.prods[pid]; const s = p.rhs[dot]; if (s && typeof s !== "number") expected.add(describe(s.set)); }
  return { ok: false, at: N, expected: [...expected].slice(0, 12) };
}

function describe(set) {
  const r = set.ranges.slice(0, 4).map(([a, b]) => (a === b ? JSON.stringify(String.fromCodePoint(a)) : `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`)).join("");
  return (set.neg ? "not " : "") + r;
}
