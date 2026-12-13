// `mycel run app.myc -ac | -aac | -aacs`: apply the compiler's suggested corrections in memory, then run.
//   -ac   / --apply-correction                 only the FIRST suggested correction
//   -aac  / --apply-all-corrections            every suggested correction
//   -aacs / --apply-all-corrections-save       every one, run, then save the file
// Covers cross-language habits (`// note`, `x++`, `if let x {`) and "did you mean" near-miss names. Each correction is
// SAFE (spelling, one candidate) or RISKY (changes behaviour, ambiguous, deletes code); the table is `FIX_RISK` in diag.ts.
// RISKY ones ask first; with no terminal they are not applied (listed instead) unless -dsc says yes to everything.
import { DiagnosticJson, Risk, classifyFix, matchesFix } from "./diag";
import { looksExclusive, migrateRanges } from "./migrate";
import { Confirmer } from "./confirm";

export type Count = "first" | "all";
export interface Correction {
  kind: "fix" | "range";
  line: number;
  code: string;
  from: string;
  to: string;
  /** shown in brackets after the change: did you mean, comment syntax, ... */
  label: string;
  risk: Risk;
  /** every candidate when the near-miss is ambiguous; `to` is the first */
  alternatives: string[];
  range?: { start: number; end: number };
  /** stable across passes: which correction was declined */
  key: string;
}
export interface CorrectionResult {
  text: string;
  applied: Correction[];
  declined: Correction[];
  /** risky and nobody could answer (no terminal, no -dsc) */
  refused: Correction[];
}

const labelOf = (d: DiagnosticJson): string => {
  if (d.fix?.kind === "name") return "did you mean";
  if (d.code === "W0223") return "range migration";
  if (d.code === "E0001") return "comment syntax";
  if (d.code === "W0201" || d.code === "W0202") return "import syntax";
  return "habit from another language";
};

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * WHICH diagnostics to correct, and in what order, is the only judgment call, so it sits behind one interface (M6 amendment).
 * A candidate names a diagnostic by index (and, for a near-miss with several tied names, which alternative to prefer); it can
 * never carry an edit or a risk class. `abstain: true` = offer nothing. Today the chooser is the deterministic rules below;
 * lane M7 plugs a small local model in HERE. Whatever it returns, the edits come from the compiler's own fixes, the safe/risky
 * class comes from FIX_RISK, and the compiler re-checks after every pass: the chooser picks and orders, it never decides safety.
 */
export interface Candidate { diagnostic: number; alternative?: number }
export interface Choice { candidates: Candidate[]; abstain: boolean }
export type Chooser = (diagnostics: DiagnosticJson[], source: string) => Choice;

/** The deterministic chooser: every diagnostic that carries a correction, in the order a reader meets them. */
export const chooseCorrections: Chooser = (diagnostics, source) => {
  const lineStart = (d: DiagnosticJson) => d.fix ? d.fix.range.start : (d.line ?? 1) * 1e6;
  const candidates = diagnostics.map((d, diagnostic) => ({ d, diagnostic }))
    .filter(({ d }) => d.fix || (d.code === "W0223" && looksExclusive(source) && migrateRanges(source) !== source))
    // a retired word that still runs (`continue`, warning W0205) is a style note for `mycel fmt`, not a correction (M12)
    .filter(({ d }) => !(d.severity === "warning" && /^W02(0[3-9]|1[0-5]|17)$/.test(d.code) && d.fix?.risk !== "safe"))
    .sort((x, y) => lineStart(x.d) - lineStart(y.d))
    .map(({ diagnostic }) => ({ diagnostic }));
  return { candidates, abstain: candidates.length === 0 };
};

/** Turn the chooser's candidates into corrections. Deterministic and after the chooser: validates each against the real fix,
 *  attaches the risk class from the table, drops anything that does not match the source or repeats. */
export function collect(text: string, file: string, diagnostics: DiagnosticJson[], choose: Chooser = chooseCorrections): Correction[] {
  const choice = choose(diagnostics, text);
  if (choice.abstain) return [];
  const out: Correction[] = [];
  const seenIdx = new Set<number>();
  const lineOf = (off: number) => text.slice(0, off).split("\n").length;
  for (const cand of choice.candidates) {
    const d = diagnostics[cand.diagnostic];
    if (!d || seenIdx.has(cand.diagnostic)) continue;
    seenIdx.add(cand.diagnostic);
    if (d.fix && d.fix.file === file && matchesFix(text, d.fix)) {
      const f = d.fix;
      let alts = f.alternatives ?? [f.replacement];
      // a preferred alternative only reorders; it must be one the compiler offered
      if (cand.alternative !== undefined && alts[cand.alternative] !== undefined) alts = [alts[cand.alternative], ...alts.filter((_, k) => k !== cand.alternative)];
      out.push({ kind: "fix", line: lineOf(f.range.start), code: d.code, from: f.original, to: alts[0], label: labelOf(d), risk: f.risk ?? classifyFix(d.code, f),
        alternatives: alts, range: f.range, key: `${d.code}|${f.original}|${[...alts].sort().join("/")}` });
    } else if (d.code === "W0223" && !d.fix) {
      if (!looksExclusive(text)) continue;
      const moved = migrateRanges(text);
      if (moved === text) continue;
      const a = text.split("\n"), b = moved.split("\n");
      // the marker line is added on top (or under a shebang); compare what is left
      const rest = b.filter((l, i) => !(l.startsWith("# mycel: ranges=inclusive") && !a.includes(l) && i <= 1));
      const i = a.findIndex((l, k) => l !== rest[k]);
      if (i < 0) continue;
      out.push({ kind: "range", line: i + 1, code: "W0223", from: oneLine(a[i]), to: oneLine(rest[i]), label: labelOf(d), risk: classifyFix("W0223", { replacement: "x", original: "y" }),
        alternatives: [oneLine(rest[i])], key: `W0223|${oneLine(a[i])}` });
    }
  }
  return out;
}

const describe = (c: Correction, to = c.to) => `line ${c.line}: ${oneLine(c.from)} -> ${oneLine(to)} (${c.label})`;

/** Splice non-overlapping edits (a shared boundary is fine; two inserts at one point are not). */
function splice(text: string, edits: { start: number; end: number; replacement: string }[]): string {
  const sorted = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
  const parts: string[] = [];
  let cursor = 0, lastStart = -1;
  for (const e of sorted) {
    if (e.start < cursor || e.start === lastStart) continue;
    parts.push(text.slice(cursor, e.start), e.replacement);
    cursor = e.end; lastStart = e.start;
  }
  return parts.join("") + text.slice(cursor);
}

/**
 * Apply corrections to `text` in memory. `check` re-checks a candidate text (parser errors can reveal the next exact edit
 * only after the first is applied). Each applied change is reported through `say`, one line each, as it is accepted.
 */
export async function applyCorrections(opts: {
  text: string; file: string; count: Count; confirm: Confirmer; say: (line: string) => void;
  check: (text: string) => DiagnosticJson[];
  /** who picks and orders the candidates; default is the deterministic rules */
  choose?: Chooser;
}): Promise<CorrectionResult> {
  const { count, confirm, say } = opts;
  let text = opts.text;
  const applied: Correction[] = [], declined: Correction[] = [], refused: Correction[] = [];
  const settled = new Set<string>(); // declined or refused keys: asked once, not again
  const seen = new Set([text]);
  for (let pass = 0; pass < 100; pass++) {
    const all = collect(text, opts.file, opts.check(text), opts.choose).filter((c) => !settled.has(c.key));
    // "first" = the chooser's top-ranked correction; "all" = everything it offered, applied top to bottom so edits splice cleanly
    const pos = (c: Correction) => c.range?.start ?? (c.line * 1e6);
    const todo = count === "first" ? all.slice(0, 1) : [...all].sort((x, y) => pos(x) - pos(y));
    if (!todo.length) break;
    const edits: { start: number; end: number; replacement: string }[] = [];
    let range = false;
    let cursor = 0, lastStart = -1;
    for (const c of todo) {
      // overlapping edits wait for the next pass (the re-check may change them); nothing is said about them yet
      if (c.range && (c.range.start < cursor || c.range.start === lastStart)) continue;
      let to = c.to;
      if (c.risk === "risky") {
        if (c.alternatives.length > 1) {
          const p = await confirm.pick(`${describe(c)}\n  "${oneLine(c.from)}" has ${c.alternatives.length} close matches; which did you mean?`, c.alternatives.map(oneLine));
          if (p === "unavailable") { refused.push(c); settled.add(c.key); continue; }
          if (p === "skip") { declined.push(c); settled.add(c.key); continue; }
          to = c.alternatives[p];
        } else {
          const a = await confirm.yesNo(`Apply "${describe(c)}"?`);
          if (a === "unavailable") { refused.push(c); settled.add(c.key); continue; }
          if (a === "no") { declined.push(c); settled.add(c.key); continue; }
        }
      }
      const done = { ...c, to };
      applied.push(done);
      say(describe(done));
      if (c.kind === "range") range = true; else { edits.push({ ...c.range!, replacement: to }); cursor = c.range!.end; lastStart = c.range!.start; }
    }
    let next = splice(text, edits);
    if (range) next = migrateRanges(next);
    if (next === text || seen.has(next)) break;
    seen.add(next);
    text = next;
    if (count === "first") break;
  }
  return { text, applied, declined, refused };
}
