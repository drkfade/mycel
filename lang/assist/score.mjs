// assist/score.mjs — the M7 scoring rule, fixed in the pre-registration (docs/rebuild/reports/M7_mycel_corrector.md §1).
// Token diff (whitespace ignored) of the system's final text against the clean original. A mistake is FIXED when its hunk
// is gone; WRONG when its hunk is still there with different tokens; a hunk that touches no mistake is a WRONG new edit.

/** Whitespace-free tokens with their source offsets. Strings and comments are one token each (a comment edit is an edit). */
export function toks(text) {
  const out = [];
  const re = /#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/|f?"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`[^`]*`|[A-Za-z_][A-Za-z0-9_]*!?|\d[\d_]*(?:\.\d+)?|\.\.<|\.\.=|\.\.\.|===|!==|\*\*=|\/\/=|[=!<>+\-*\/%&|^?:.]=|=>|->|::|\?\?|\?\.|&&|\|\||\+\+|--|\/\/|\.\.|\S/g;
  let m;
  while ((m = re.exec(text))) out.push({ t: m[0], s: m.index, e: m.index + m[0].length });
  return out;
}

/** Myers-free O(n*m) LCS is too slow for 5k-line files; diff on the changed middle only (prefix/suffix trimmed). */
export function hunks(a, b) {
  // a, b: arrays of strings. Returns [{a0,a1,b0,b1}] half-open ranges of differing runs.
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const A = a.slice(p, a.length - s), B = b.slice(p, b.length - s);
  if (!A.length && !B.length) return [];
  if (A.length * B.length > 4e6) {
    // too big for the quadratic table (two mistakes thousands of lines apart): patience diff. Elements that occur once
    // in each side and keep their order are anchors; diff the pieces between anchors.
    const once = (arr) => { const m = new Map(); arr.forEach((x, i) => m.set(x, m.has(x) ? -1 : i)); return m; };
    const ua = once(A), ub = once(B);
    const pairs = [...ua].filter(([x, i]) => i >= 0 && (ub.get(x) ?? -1) >= 0).map(([x, i]) => [i, ub.get(x)]).sort((u, v) => u[0] - v[0]);
    // longest increasing subsequence on the B index
    const tails = [], prev = new Array(pairs.length), idx = [];
    pairs.forEach(([, j], k) => { let lo = 0, hi = tails.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tails[mid]][1] < j) lo = mid + 1; else hi = mid; } prev[k] = lo ? tails[lo - 1] : -1; tails[lo] = k; });
    for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) idx.push(pairs[k]);
    idx.reverse();
    if (!idx.length) return [{ a0: p, a1: a.length - s, b0: p, b1: b.length - s }];
    const out = [];
    let ia = 0, ib = 0;
    for (const [i, j] of [...idx, [A.length, B.length]]) {
      for (const h of hunks(A.slice(ia, i), B.slice(ib, j))) out.push({ a0: h.a0 + p + ia, a1: h.a1 + p + ia, b0: h.b0 + p + ib, b1: h.b1 + p + ib });
      ia = i + 1; ib = j + 1;
    }
    return out;
  }
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0, cur = null;
  const open = () => { if (!cur) cur = { a0: p + i, b0: p + j }; };
  const close = () => { if (cur) { out.push({ ...cur, a1: p + i, b1: p + j }); cur = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { close(); i++; j++; }
    else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) { open(); j++; }
    else { open(); i++; }
  }
  close();
  return out;
}

/**
 * Score one case. `orig` = clean text, `mutated` = the case text, `final` = the system's output.
 * Returns per-mistake outcomes plus the count of new (unrelated) wrong hunks.
 * A mistake is located by its hunk in diff(orig, mutated): orig token range [a0,a1).
 */
export function scoreCase(orig, mutated, final) {
  const O = toks(orig).map((x) => x.t), M = toks(mutated).map((x) => x.t), F = toks(final).map((x) => x.t);
  const mh = hunks(O, M), fh = hunks(O, F);
  const touch = (x, y) => (x.a0 < y.a1 && y.a0 < x.a1) || (x.a0 === x.a1 && y.a0 <= x.a0 && x.a0 <= y.a1) || (y.a0 === y.a1 && x.a0 <= y.a0 && y.a0 <= x.a1);
  const mistakes = mh.map((h) => {
    const f = fh.filter((g) => touch(g, h));
    if (!f.length) return "fixed";
    const same = f.length === 1 && f[0].a0 === h.a0 && f[0].a1 === h.a1 && F.slice(f[0].b0, f[0].b1).join(" ") === M.slice(h.b0, h.b1).join(" ");
    return same ? "untouched" : "wrong";
  });
  const extra = fh.filter((g) => !mh.some((h) => touch(g, h))).length;
  return { mistakes, extra, nHunks: mh.length };
}

/**
 * Per-mistake outcome for a corpus case, array parallel to c.mistakes: "fixed" | "untouched" | "wrong"; `.extra` = wrong
 * edits that touch no mistake. Every injected mistake sits on its own clean-text line (`m.line`; the builders enforce it),
 * so the registered token-diff rule is applied per LINE: each line is its whitespace-free token string, the clean lines are
 * diffed against the case and against the final text. A mistake is fixed when its clean line is back (aligned, unchanged);
 * untouched when its line still reads as the case had it; wrong otherwise. A changed line that is no mistake's line, or an
 * inserted line, is an extra wrong edit. (Token-level LCS slid deleted lines onto the neighbour's last token: dev, 11 Dec.)
 */
/** Inside an uneven gap (an edited line next to a deleted one), pair each B line with one A line, in order, maximising
 *  token overlap; A lines left unpaired were deleted. Returns Map(aLine -> bLine), or null for gaps too big to pair. */
function pairGap(A, B, g) {
  const n = g.a1 - g.a0, m = g.b1 - g.b0;
  if (n * m > 2500) return null;
  const sim = (x, y) => { const a = new Set(x.split(" ")), b = y.split(" "); let k = 0; for (const t of b) if (a.has(t)) k++; return k / Math.max(1, Math.max(a.size, b.length)); };
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(-1e9));
  for (let i = 0; i <= n; i++) dp[i][0] = 0;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= Math.min(i, m); j++) dp[i][j] = Math.max(dp[i - 1][j], dp[i - 1][j - 1] + sim(A[g.a0 + i - 1], B[g.b0 + j - 1]));
  const map = new Map();
  for (let i = n, j = m; i > 0 && j > 0; i--) { if (dp[i][j] !== dp[i - 1][j]) { map.set(g.a0 + i - 1, g.b0 + j - 1); j--; } }
  return map;
}

export function attribute(c, final) {
  const L = (t) => t.split("\n").map((l) => toks(l).map((x) => x.t).join(" "));
  const O = L(c.orig), M = L(c.text), F = L(final);
  const gm = hunks(O, M), gf = hunks(O, F);
  const mine = new Set(c.mistakes.map((m) => m.line - 1));
  const at = (gaps, B, ln) => {
    const g = gaps.find((g) => ln >= g.a0 && ln < g.a1);
    if (!g) return undefined; // the clean line is matched
    if (g.b1 - g.b0 === g.a1 - g.a0) return B[g.b0 + ln - g.a0];
    if (g.b1 === g.b0) return null; // deleted
    const pair = pairGap(O, B, g);
    if (!pair) return "\u0000" + B.slice(g.b0, g.b1).join("\n"); // too big to pair: compared as a whole
    return pair.has(ln) ? B[pair.get(ln)] : null;
  };
  const res = c.mistakes.map((m) => {
    const f = at(gf, F, m.line - 1);
    if (f === undefined) return "fixed";
    return f === at(gm, M, m.line - 1) ? "untouched" : "wrong";
  });
  let extra = 0;
  for (const g of gf) {
    if (g.a0 === g.a1) { extra++; continue; }
    if (g.b1 - g.b0 === g.a1 - g.a0) { for (let k = g.a0; k < g.a1; k++) if (!mine.has(k)) extra++; }
    else if (![...mine].some((k) => k >= g.a0 && k < g.a1)) extra++;
  }
  res.extra = extra;
  return res;
}
