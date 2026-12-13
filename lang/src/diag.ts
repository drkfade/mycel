// Diagnostics: every error says what / where / why / how to fix, in a human form
// and a machine-readable JSON form (a small model acts on the JSON).
export class Source {
  private lineStarts: number[] = [0];
  constructor(public readonly name: string, public readonly text: string) {
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) this.lineStarts.push(i + 1);
  }
  /** 1-based line/col of an offset (col counts UTF-16 units). */
  pos(off: number): { line: number; col: number } {
    let lo = 0, hi = this.lineStarts.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.lineStarts[m] <= off) lo = m; else hi = m - 1; }
    return { line: lo + 1, col: off - this.lineStarts[lo] + 1 };
  }
  lineText(line: number): string {
    const s = this.lineStarts[line - 1] ?? 0;
    const e = this.lineStarts[line] !== undefined ? this.lineStarts[line] - 1 : this.text.length;
    return this.text.slice(s, e).replace(/\r$/, "");
  }
}

export interface Span { src: Source; start: number; end: number }

/** `kind: "name"` is a "did you mean" near-miss; `alternatives` are all candidates tied for closest (the pick comes first).
 *  `risk` overrides the shape rules in classifyFix for the rare site that knows better. */
export interface ExactFix { span: Span; replacement: string; kind?: "name"; alternatives?: string[]; risk?: Risk }
export const exactFix = (span: Span, replacement: string, risk?: Risk): ExactFix => (risk ? { span, replacement, risk } : { span, replacement });

export type Risk = "safe" | "risky";
/**
 * THE one place that says which corrections apply without asking (owner design, 10 Dec). SAFE = spelling only and one
 * candidate; RISKY = changes behaviour, is ambiguous, or deletes code. Keyed by the diagnostic code that carries the fix, plus
 * the shape of the edit; never by message text. A code that is not listed is RISKY until someone classes it.
 */
export const FIX_RISK: Record<string, Risk> = {
  E0001: "safe",  // `// note` -> `# note` (comment syntax)
  E0100: "safe",  // `===` -> `==`, `x++` -> `x += 1`, `in [..]` -> `in (..)`: spelling
  E0101: "safe",  // `def`/`function`/`let mut`/`elif`/`new` -> the Mycel word: spelling
  E0211: "safe",  // `string` -> `String` (one candidate; a name fix with 2+ is risky regardless of code)
  E0352: "safe",  // `True` -> `true`, `this` -> `self`
  W0201: "safe",  // `import a.{x}` -> `from a import x`
  W0202: "safe",  // `std.` prefix on a built-in module
  W0216: "safe",  // `null` -> `nil`
  W0220: "safe",  // retired spelling -> the new word
  W0222: "safe",  // `..=` -> `..`
  W0223: "risky", // `a..b` -> `a..b - 1`: keeps the old exclusive meaning by changing the numbers
};
/** Codes whose fix removes characters but only spelling (the `std.` prefix). Every other deletion removes code. */
const DELETE_OK = new Set(["W0202"]);

const digitsOf = (s: string) => s.replace(/[^0-9]/g, "");
export function classifyFix(code: string, fix: Pick<ExactFix, "kind" | "alternatives" | "risk" | "replacement"> & { original: string }): Risk {
  if (fix.risk) return fix.risk;
  // A name fix that adds, drops or changes a digit (`count1` -> `count`, `var3` -> `var1`) swaps one numbered variable
  // for another: `var1`/`var2` are deliberate names, not typos, so it must be asked, never applied silently (M10).
  if (fix.kind === "name") return (fix.alternatives?.length ?? 1) > 1 || digitsOf(fix.original) !== digitsOf(fix.replacement) ? "risky" : "safe";
  if (fix.replacement === "" && fix.original.trim() !== "" && !DELETE_OK.has(code)) return "risky";
  if (fix.original === "" && fix.replacement.trim() !== "") return "risky"; // a pure insertion guesses structure
  return FIX_RISK[code] ?? "risky";
}
/** The caller supplies the start of the token, even when the diagnostic underlines a wider expression. */
export function tokenFix(src: Source, start: number, original: string, replacement: string): ExactFix | undefined {
  return src.text.startsWith(original, start) ? exactFix({ src, start, end: start + original.length }, replacement) : undefined;
}

export interface Diagnostic {
  severity: "error" | "warning";
  code: string;
  message: string;
  span?: Span;
  why?: string;
  suggestion?: string;
  fix?: ExactFix;
  notes?: string[];
}

export interface DiagnosticJson {
  severity: "error" | "warning"; code: string; message: string;
  file?: string; line?: number; col?: number; endLine?: number; endCol?: number;
  why?: string; suggestion?: string; notes?: string[];
  fix?: { file: string; range: { start: number; end: number }; replacement: string; original: string; risk: Risk; kind?: "name"; alternatives?: string[] };
}

export function matchesFix(text: string, fix: NonNullable<DiagnosticJson["fix"]>): boolean {
  const { start, end } = fix.range;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end >= start && end <= text.length
    && text.slice(start, end) === fix.original && fix.original !== fix.replacement;
}

export function toJson(d: Diagnostic): DiagnosticJson {
  const o: DiagnosticJson = { severity: d.severity, code: d.code, message: d.message };
  if (d.span) {
    const a = d.span.src.pos(d.span.start), b = d.span.src.pos(Math.max(d.span.start, d.span.end));
    Object.assign(o, { file: d.span.src.name, line: a.line, col: a.col, endLine: b.line, endCol: b.col });
  }
  if (d.why) o.why = d.why;
  if (d.suggestion) o.suggestion = d.suggestion;
  if (d.fix) {
    const { span: { src, start, end }, replacement } = d.fix;
    const original = src.text.slice(start, end);
    o.fix = { file: src.name, range: { start, end }, replacement, original, risk: classifyFix(d.code, { ...d.fix, original }) };
    if (d.fix.kind === "name") o.fix.kind = "name";
    if (d.fix.alternatives && d.fix.alternatives.length > 1) o.fix.alternatives = d.fix.alternatives;
  }
  if (d.notes?.length) o.notes = d.notes;
  return o;
}

export function formatDiagnostic(d: Diagnostic): string {
  const out: string[] = [];
  out.push(`${d.severity} [${d.code}]: ${d.message}`);
  if (d.span) {
    const { src } = d.span;
    const a = src.pos(d.span.start), b = src.pos(Math.max(d.span.start, d.span.end));
    out.push(`  --> ${src.name}:${a.line}:${a.col}`);
    const gutter = String(a.line).length;
    const text = src.lineText(a.line);
    const endCol = b.line === a.line ? Math.max(b.col, a.col + 1) : text.length + 1;
    out.push(`${" ".repeat(gutter)} |`);
    out.push(`${a.line} | ${text}`);
    out.push(`${" ".repeat(gutter)} | ${" ".repeat(a.col - 1)}${"^".repeat(Math.max(1, endCol - a.col))}`);
  }
  if (d.why) out.push(`  why: ${d.why}`);
  for (const n of d.notes ?? []) out.push(`  note: ${n}`);
  if (d.suggestion) out.push(`  fix: ${d.suggestion}`);
  return out.join("\n");
}

/** Thrown by the lexer/parser/checker when compilation cannot continue. */
export class CompileError extends Error {
  constructor(public readonly diagnostics: Diagnostic[]) {
    super(diagnostics.map(formatDiagnostic).join("\n\n"));
    this.name = "CompileError";
    this.stack = this.message;
  }
}

/** Optimal-string-alignment distance: a swapped pair of letters ("cuont") counts as one edit. */
export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
  }
  return dp[a.length][b.length];
}

/** Every candidate tied for closest (same edit distance as `closest`'s pick), for "is this ambiguous?". */
export function closestAll(name: string, cands: Iterable<string>): string[] {
  const list = [...new Set(cands)];
  const best = closest(name, list);
  if (best === undefined) return [];
  const d = levenshtein(name, best);
  return [best, ...list.filter((c) => c !== best && levenshtein(name, c) === d).sort()];
}

/** Closest candidate within a sensible edit distance, for "did you mean". */
export function closest(name: string, cands: Iterable<string>): string | undefined {
  let best: string | undefined, bd = Infinity;
  const ext = (c: string) => c.length === name.length + 1 && c.startsWith(name);
  // on a tie, prefer the candidate that extends the name (`b` -> `bb` over `a`)
  for (const c of cands) { const d = levenshtein(name, c); if (d < bd || (d === bd && best !== undefined && ext(c) && !ext(best))) { bd = d; best = c; } }
  // bd < name.length: a one-letter name is never "close" to another one-letter name (`j` is not a typo of `i`)
  // ...but a one-letter name IS close to the same letter typed twice or extended (`b` -> `bb`), as Python suggests
  const extends1 = best !== undefined && ext(best);
  return best !== undefined && bd <= Math.max(1, Math.floor(name.length / 3)) && (bd < name.length || extends1) ? best : undefined;
}
