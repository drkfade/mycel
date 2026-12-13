import { Source } from "./diag";
import { isOldSlashComment, lex } from "./lexer";
import { hasInclusiveRangeMarker, parse } from "./parser";

/**
 * Rewrites old syntax forms (`// comment` and block comments → `# comment`, `"${expr}"` → `f"{expr}"`, `import std.x` → `import x`, `import a.{x, y}` → `from a import x, y`)
 * via `mycel fmt --fix` / `mycel migrate`.
 */
export function migrateSource(text: string, opts: { commentsOnly?: boolean } = {}): string {
  let i = 0;
  const n = text.length;
  let out = "";

  // Convert the string starting at the quote at `s`; returns [converted, indexAfter].
  const str = (s: number): [string, number] => {
    const triple = text.startsWith('"""', s);
    const q = triple ? '"""' : '"';
    let j = s + q.length;
    let interp = false;
    const segs: { lit?: string; code?: string }[] = [];
    let lit = "";
    while (j < n) {
      if (text[j] === "\\") { lit += text[j] + (text[j + 1] ?? ""); j += 2; continue; }
      if (text.startsWith(q, j)) { j += q.length; break; }
      if (text[j] === "$" && text[j + 1] === "{") {
        interp = true;
        let d = 0, k = j + 2, code = "";
        while (k < n) {
          const c = text[k];
          if (c === '"') { const [conv, nk] = str(k); code += conv; k = nk; continue; }
          if (c === "{") d++;
          else if (c === "}") { if (d === 0) break; d--; }
          code += c; k++;
        }
        segs.push({ lit }); lit = "";
        segs.push({ code: hasTopLevelColon(code) ? `(${code})` : code });
        j = k + 1; continue;
      }
      lit += text[j++];
    }
    segs.push({ lit });
    if (!interp) return [q + lit + q, j];
    const body = segs.map((g) => g.code !== undefined ? `{${g.code}}` : g.lit!.replace(/\{/g, "{{").replace(/\}/g, "}}")).join("");
    return ["f" + q + body + q, j];
  };
  const srcObj = new Source("migrate", text);
  // `//` was only a comment before; it is floor division now. Division needs a value on its left and an expression on its right,
  // and (to keep `foo() // note` a comment) a line that uses the value: an assignment, return, if/while, or an open bracket.
  const isComment = (j: number): boolean => {
    if (isOldSlashComment(srcObj, j)) return true;
    if (text.startsWith("//=", j)) return false; // `x //= 2` can only be the compound operator
    const ls = text.lastIndexOf("\n", j - 1) + 1, prefix = text.slice(ls, j);
    let d = 0; for (const ch of prefix) { if ("([{".includes(ch)) d++; else if (")]}".includes(ch)) d--; }
    return !(d > 0 || /[^=!<>+\-*\/%]=(?!=)|\b(return|if|while)\b/.test(prefix));
  };
  const pass1 = (() => {
    while (i < n) {
      const c = text[i];
      if (c === "/" && text[i + 1] === "/") {
        if (isComment(i)) { const e = text.indexOf("\n", i); const end = e < 0 ? n : e; out += (text[i + 2] === "/" ? "##" + text.slice(i + 3, end) : "#" + text.slice(i + 2, end)); i = end; continue; }
        out += text.startsWith("//=", i) ? "//=" : "//"; i += text.startsWith("//=", i) ? 3 : 2; continue;
      }
      if (c === "/" && text[i + 1] === "*") {
        const e = text.indexOf("*/", i + 2); const end = e < 0 ? n : e + 2;
        const ls = text.lastIndexOf("\n", i - 1) + 1, ind = text.slice(ls, i).trim() === "" ? text.slice(ls, i) : "";
        const lines = text.slice(i + 2, e < 0 ? n : e).split("\n").map((l) => l.replace(/^\s*\*+ ?/, "").trim());
        while (lines.length && !lines[0]) lines.shift(); while (lines.length && !lines[lines.length - 1]) lines.pop();
        out += lines.map((l, k) => (k ? ind : "") + (l ? "# " + l : "#")).join("\n"); i = end; continue;
      }
      if (c === "#") { const e = text.indexOf("\n", i); const end = e < 0 ? n : e; out += text.slice(i, end); i = end; continue; }
      if (c === "'") { const m = /^'(?:\\u\{[0-9a-fA-F]+\}|\\.|[^'\\])'/su.exec(text.slice(i, i + 14)); if (m) { out += m[0]; i += m[0].length; continue; } }
      if (c === '"') { const [conv, ni] = str(i); out += opts.commentsOnly ? text.slice(i, ni) : conv; i = ni; continue; }
      out += c; i++;
    }
    return out;
  })();
  // Pass 2: line-level import normalization (preserve lines inside multiline strings/comments by checking leading syntax)
  if (opts.commentsOnly) return pass1;
  const pass2 = pass1.split("\n").map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("#")) return line;
    // `import std.foo.{a, b}` -> `from foo import a, b`
    let m = /^([ \t]*)import\s+([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\.\{([^}]+)\}(\s+--[A-Za-z_]+)?(\s*#.*)?$/.exec(line);
    if (m) {
      const mod = m[2].startsWith("std.") ? m[2].slice(4) : m[2];
      const names = m[3].trim().replace(/\s+/g, " ");
      return `${m[1]}from ${mod} import ${names}${m[4] ?? ""}${m[5] ?? ""}`;
    }
    // `import std.foo [as bar]` -> `import foo [as bar]`
    m = /^([ \t]*)import\s+std\.([A-Za-z_][A-Za-z0-9_]*)(\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?(\s*#.*)?$/.exec(line);
    if (m) return `${m[1]}import ${m[2]}${m[3] ?? ""}${m[4] ?? ""}`;
    // `from std.foo import a, b` -> `from foo import a, b`
    m = /^([ \t]*)from\s+std\.([A-Za-z_][A-Za-z0-9_]*)\s+import\s+(.+)$/.exec(line);
    if (m) return `${m[1]}from ${m[2]} import ${m[3]}`;
    return line;
  }).join("\n");
  // Pass 2b: M4 range migration (`a..b` -> `a..b - 1` / `x.indices`, `a..=b` -> `a..b`) when not yet marked.
  const pass2b = migrateRanges(pass2);
  // Pass 3: rewrite retired/old keywords and forms to the new Mycel words using exact parser warning spans.
  let res = pass2b;
  for (let pass = 0; pass < 6; pass++) {
    try {
      const ast = parse(new Source("migrate", res));
      const raw: { start: number; end: number; replacement: string }[] = [];
      const seen = new Set<string>();
      for (const w of ast.warnings ?? []) {
        if (!w.fix) continue;
        const key = `${w.fix.span.start}:${w.fix.span.end}`;
        if (seen.has(key)) continue;
        seen.add(key);
        raw.push({ start: w.fix.span.start, end: w.fix.span.end, replacement: w.fix.replacement });
      }
      if (!raw.length) break;
      // Keep non-overlapping edits (prefer outer span first so nested ternaries rewrite cleanly across passes).
      raw.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
      const edits: typeof raw = [];
      let lastEnd = -1;
      for (const e of raw) {
        if (e.start >= lastEnd) { edits.push(e); lastEnd = e.end; }
      }
      edits.sort((a, b) => b.start - a.start);
      for (const e of edits) res = res.slice(0, e.start) + e.replacement + res.slice(e.end);
    } catch {
      break;
    }
  }
  return res;
}

/** The M4 range pass on its own: `a..b` -> `a..b - 1` / `x.indices`, `a..=b` -> `a..b`, plus the `# mycel: ranges=inclusive` marker.
 *  Unchanged text when the file is already marked or does not parse (`mycel fmt --fix` and `-ac` share it). */
export function migrateRanges(text: string): string {
  let pass2b = text;
  if (!hasInclusiveRangeMarker(pass2b)) {
    try {
      const src2 = new Source("migrate", pass2b);
      const ast2 = parse(src2);
      const toks2 = lex(src2).filter((t) => t.k !== "nl" && t.k !== "eof");
      const edits: { start: number; end: number; replacement: string }[] = [];
      let sawRange = false;
      const seen = new Set<unknown>();
      const wrapIfNeeded = (e: any, txt: string) => (e.k === "binary" || e.k === "ternary" || e.k === "unary" || e.k === "pipe" ? `(${txt})` : txt);
      const visit = (n: any, inPat: boolean) => {
        if (!n || typeof n !== "object" || seen.has(n)) return;
        seen.add(n);
        if (Array.isArray(n)) { n.forEach((x) => visit(x, inPat)); return; }
        if (n.k === "range" && n.span) {
          sawRange = true;
          const loEnd = n.lo ? n.lo.span.end : n.span.start;
          const hiStart = n.hi ? n.hi.span.start : n.span.end;
          const opTok = toks2.find((t) => t.k === "op" && (t.v === ".." || t.v === "..=") && t.start >= loEnd && t.end <= hiStart);
          if (opTok) {
            if (opTok.v === "..=") {
              edits.push({ start: opTok.start, end: opTok.end, replacement: ".." });
            } else if (n.hi) {
              if (!inPat && n.lo && n.lo.k === "int" && n.lo.value === 0n) {
                if (n.hi.k === "member" && !n.hi.optional && n.hi.name === "length") {
                  const objTxt = wrapIfNeeded(n.hi.obj, pass2b.slice(n.hi.obj.span.start, n.hi.obj.span.end));
                  edits.push({ start: n.span.start, end: n.span.end, replacement: `${objTxt}.indices` });
                  return;
                }
                if (n.hi.k === "call" && n.hi.callee.k === "id" && n.hi.callee.name === "len" && n.hi.args.length === 1 && !n.hi.args[0].name) {
                  const arg = n.hi.args[0].value;
                  const argTxt = wrapIfNeeded(arg, pass2b.slice(arg.span.start, arg.span.end));
                  edits.push({ start: n.span.start, end: n.span.end, replacement: `${argTxt}.indices` });
                  return;
                }
              }
              if (inPat) {
                if (n.hi.k === "int") {
                  edits.push({ start: n.hi.span.start, end: n.hi.span.end, replacement: String(BigInt(n.hi.value) - 1n) });
                } else if (n.hi.k === "unary" && n.hi.op === "-" && n.hi.operand.k === "int") {
                  edits.push({ start: n.hi.span.start, end: n.hi.span.end, replacement: String(-BigInt(n.hi.operand.value) - 1n) });
                }
              } else {
                const hiTxt = pass2b.slice(n.hi.span.start, n.hi.span.end);
                const needsParens = (n.hi.k === "binary" && ["|", "^", "&", "<<", ">>", "??", "||", "&&", "|>"].includes(n.hi.op)) || n.hi.k === "ternary" || n.hi.k === "pipe";
                edits.push({ start: n.hi.span.start, end: n.hi.span.end, replacement: needsParens ? `(${hiTxt}) - 1` : `${hiTxt} - 1` });
              }
            }
          }
          return;
        }
        // Track pattern vs expression context
        if (n.k === "let") { visit(n.pat, true); visit(n.type, false); visit(n.init, false); return; }
        if (n.k === "for" && n.iter) { visit(n.pat, true); visit(n.iter, false); visit(n.body, false); return; }
        if (n.k === "for" && !n.iter) { visit(n.pat, true); visit(n.iter, false); return; }
        if (n.k === "match") { visit(n.subject, false); (n.arms ?? []).forEach((a: any) => { visit(a.pat, true); visit(a.guard, false); visit(a.body, false); }); return; }
        if ((n.k === "if" || n.k === "while") && n.cond) { visit(n.cond.pat, true); visit(n.cond.expr, false); visit(n.then, false); visit(n.else, false); visit(n.body, false); return; }
        if (n.k === "lambda") { (n.params ?? []).forEach((p: any) => { visit(p.pat, true); visit(p.default, false); }); visit(n.body, false); return; }
        for (const k of Object.keys(n)) if (k !== "span" && k !== "src") visit(n[k], inPat);
      };
      visit(ast2.decls, false);
      if (edits.length) {
        edits.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
        const nonOverlapping: typeof edits = [];
        let lastEnd = -1;
        for (const e of edits) if (e.start >= lastEnd) { nonOverlapping.push(e); lastEnd = e.end; }
        nonOverlapping.sort((a, b) => b.start - a.start);
        for (const e of nonOverlapping) pass2b = pass2b.slice(0, e.start) + e.replacement + pass2b.slice(e.end);
      }
      if (sawRange) {
        const nl = pass2b.includes("\r\n") ? "\r\n" : "\n";
        if (pass2b.startsWith("#!")) {
          const idx = pass2b.indexOf("\n");
          pass2b = idx >= 0 ? pass2b.slice(0, idx + 1) + `# mycel: ranges=inclusive${nl}` + pass2b.slice(idx + 1) : pass2b + `${nl}# mycel: ranges=inclusive${nl}`;
        } else {
          pass2b = `# mycel: ranges=inclusive${nl}` + pass2b;
        }
      }
    } catch { /* ignore parse errors; pass 3 will handle if possible */ }
  }
  return pass2b;
}

function hasTopLevelColon(code: string): boolean {
  let d = 0;
  for (let k = 0; k < code.length; k++) {
    const c = code[k];
    if (c === '"') { k++; while (k < code.length && code[k] !== '"') { if (code[k] === "\\") k++; k++; } continue; }
    if ("([{".includes(c)) d++; else if (")]}".includes(c)) d--;
    else if (c === ":" && d === 0) return true;
  }
  return false;
}

/**
 * Does this file read as OLD exclusive-range code? (M12) `migrateRanges` rewrites every range, which is only right when
 * the author meant `0..n` to stop before `n`. Evidence for old style: a range that starts at literal 0 (`0..len(x)`, `0..n`).
 * Evidence for already-inclusive code: a range that starts at a literal 1 or more (`1..H` is H rows), or one that already
 * ends in `- 1` (`0..H - 1`). Any inclusive evidence, or no old-style evidence, means the file is correct as written.
 * Used only to decide whether `-ac`/`-aac` may OFFER the migration; `mycel fmt --fix` still migrates on request.
 */
export function looksExclusive(text: string): boolean {
  if (hasInclusiveRangeMarker(text)) return false;
  let ast: any;
  try { ast = parse(new Source("migrate", text)); } catch { return false; }
  let zeroStart = false, inclusive = false;
  const seen = new Set<unknown>();
  const visit = (n: any) => {
    if (!n || typeof n !== "object" || seen.has(n)) return;
    seen.add(n);
    if (Array.isArray(n)) { n.forEach(visit); return; }
    if (n.k === "range") {
      const lo = n.lo, hi = n.hi;
      if (lo && lo.k === "int") { if (lo.value === 0n) zeroStart = true; else if (lo.value > 0n) inclusive = true; }
      if (hi && hi.k === "binary" && hi.op === "-" && hi.right?.k === "int" && hi.right.value === 1n) inclusive = true;
    }
    for (const k of Object.keys(n)) if (k !== "span" && k !== "src") visit(n[k]);
  };
  visit(ast.decls);
  return zeroStart && !inclusive;
}
