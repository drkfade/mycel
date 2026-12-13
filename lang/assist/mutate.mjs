// assist/mutate.mjs — M7 mistake templates: each turns CLEAN Mycel into what a person from another language really types.
// A template returns every site where it applies: { start, end, repl } on the clean text (one bounded edit each).
// `cat` is the report category; `bounded` = the gold is one edit of <= 5 lines (pre-registered "restorable" shape).
// The TEST-ONLY templates (never in train/dev) are fixed here, before any training: see TEST_ONLY.
import { toks } from "./score.mjs";

const isId = (t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t);
const KW = new Set("let var fn if else for in while return true false nil and or not match when class struct enum choice interface import from pub public async await try catch throw break continue self extend type spawn defer".split(" "));
const TYPES = new Set(["Int", "Float", "String", "Bool", "Any", "Char"]);

/** Token helper: tokens with line numbers, and declared user names. */
export function analyse(text) {
  const T = toks(text);
  let line = 1, k = 0;
  for (const t of T) { while (k < t.s) { if (text.charCodeAt(k) === 10) line++; k++; } t.line = line; }
  const declared = new Map(); // name -> { kind, at }
  for (let i = 0; i < T.length - 1; i++) {
    const a = T[i].t, b = T[i + 1].t;
    if ((a === "let" || a === "var") && isId(b) && !KW.has(b)) declared.set(b, declared.get(b) ?? { kind: a, at: i + 1 });
    if ((a === "fn" || a === "class" || a === "struct" || a === "choice" || a === "enum" || a === "interface") && isId(b)) declared.set(b, declared.get(b) ?? { kind: a, at: i + 1 });
    if (a === "for" && isId(b) && !KW.has(b)) declared.set(b, declared.get(b) ?? { kind: "for", at: i + 1 });
    if ((a === "(" || a === ",") && isId(b) && T[i + 2]?.t === ":" && T[i - 1]?.t !== "{") declared.set(b, declared.get(b) ?? { kind: "param", at: i + 1 });
  }
  return { T, declared };
}

const site = (start, end, repl) => ({ start, end, repl });
const kwSwap = (from, to, guard = () => true) => (text, A) => A.T.filter((t, i) => t.t === from && guard(A.T, i, text)).map((t) => site(t.s, t.e, to));
const inType = (T, i) => [":", "->", "<", "[", ","].includes(T[i - 1]?.t) && T[i - 2]?.t !== "{" && !(T[i - 1]?.t === "," && T[i - 2]?.t === "(");
const typeSwap = (from, to) => kwSwap(from, to, (T, i) => T[i - 1]?.t === ":" || T[i - 1]?.t === "->");
const callSwap = (to) => (text, A) => A.T.filter((t, i) => t.t === "print" && A.T[i + 1]?.t === "(" && A.T[i - 1]?.t !== ".").map((t) => site(t.s, t.e, to));
const lineOf = (text, off) => { const a = text.lastIndexOf("\n", off - 1) + 1; let b = text.indexOf("\n", off); if (b < 0) b = text.length; return [a, b]; };

/** Identifier uses that are not declarations, not members, not keywords. */
function uses(A) {
  const out = [];
  for (let i = 1; i < A.T.length; i++) {
    const t = A.T[i];
    if (!isId(t.t) || KW.has(t.t) || t.t.length < 3) continue;
    const prev = A.T[i - 1].t;
    if (["let", "var", "fn", "class", "struct", "choice", "enum", "interface", "for", ".", "import", "from"].includes(prev)) continue;
    if (A.T[i + 1]?.t === ":" && (prev === "(" || prev === ",")) continue; // param or named arg
    if (A.declared.has(t.t) && A.declared.get(t.t).at === i) continue;
    out.push(t);
  }
  return out;
}
const member = (A) => A.T.filter((t, i) => i > 0 && A.T[i - 1].t === "." && isId(t.t) && t.t.length >= 4 && A.T[i + 1]?.t === "(");

function typoOf(name, kind, rnd) {
  const i = 1 + Math.floor(rnd() * (name.length - 2));
  if (kind === "del") return name.slice(0, i) + name.slice(i + 1);
  if (kind === "swap") return name.slice(0, i) + name[i + 1] + name[i] + name.slice(i + 2);
  if (kind === "dup") return name.slice(0, i) + name[i] + name.slice(i);
  const keys = "qwertyuiopasdfghjklzxcvbnm";
  const near = { a: "sq", s: "ad", d: "sf", e: "wr", r: "et", t: "ry", o: "ip", i: "uo", n: "bm", m: "n", l: "k", c: "xv", u: "yi", p: "o" };
  const opts = near[name[i].toLowerCase()] ?? keys;
  return name.slice(0, i) + opts[Math.floor(rnd() * opts.length)] + name.slice(i + 1);
}

export const TEMPLATES = [
  // ---- Python
  { id: "py.def", lang: "Python", cat: "habit", f: kwSwap("fn", "def", (T, i) => isId(T[i + 1]?.t)) },
  { id: "py.elif", lang: "Python", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "else" && A.T[i + 1]?.t === "if").map((t, _, __) => { const i = A.T.indexOf(t); return site(t.s, A.T[i + 1].e, "elif"); }) },
  { id: "py.True", lang: "Python", cat: "habit", f: (text, A) => A.T.filter((t) => t.t === "true" || t.t === "false").map((t) => site(t.s, t.e, t.t === "true" ? "True" : "False")) },
  { id: "py.lambda", lang: "Python", cat: "habit", f: (text, A) => A.T.filter((t, i) => isId(t.t) && A.T[i + 1]?.t === "=>" && ["(", ","].includes(A.T[i - 1]?.t)).map((t) => { const i = A.T.indexOf(t); return site(t.s, A.T[i + 1].e, `lambda ${t.t}:`); }) },
  { id: "py.except", lang: "Python", cat: "habit", f: kwSwap("catch", "except") },
  { id: "py.colon", lang: "Python", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "{" && A.T[i + 1] && A.T[i + 1].line > t.line && ["if", "for", "while"].includes(A.T.find((u) => u.line === t.line)?.t)).map((t) => site(t.s - (text[t.s - 1] === " " ? 1 : 0), t.e, ":")) },
  { id: "py.none_cmp", lang: "Python", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "==" && A.T[i + 1]?.t === "nil").map((t) => site(t.s, t.e, "is")) },
  { id: "py.str", lang: "Python", cat: "type", f: (text, A) => A.T.filter((t, i) => /^f"\{[A-Za-z_][A-Za-z0-9_]*\}"$/.test(t.t)).map((t) => site(t.s, t.e, `str(${t.t.slice(3, -2)})`)) },
  // ---- JavaScript
  { id: "js.function", lang: "JavaScript", cat: "habit", f: kwSwap("fn", "function", (T, i) => isId(T[i + 1]?.t)) },
  { id: "js.const", lang: "JavaScript", cat: "habit", f: kwSwap("let", "const", (T, i) => isId(T[i + 1]?.t) && T[i + 1].t !== "mut") },
  { id: "js.eqeqeq", lang: "JavaScript", cat: "habit", f: (text, A) => A.T.filter((t) => t.t === "==" || t.t === "!=").map((t) => site(t.s, t.e, t.t + "=")) },
  { id: "js.console", lang: "JavaScript", cat: "habit", f: callSwap("console.log") },
  { id: "js.comment", lang: "JavaScript", cat: "habit", f: (text, A) => A.T.filter((t) => t.t.startsWith("#") && !t.t.startsWith("#!")).map((t) => site(t.s, t.s + 1, "//")) },
  { id: "js.undefined", lang: "JavaScript", cat: "habit", f: kwSwap("nil", "undefined") },
  { id: "js.this", lang: "JavaScript", cat: "habit", f: kwSwap("self", "this", (T, i) => T[i + 1]?.t === ".") },
  { id: "js.new", lang: "JavaScript", cat: "habit", f: (text, A) => A.T.filter((t, i) => /^[A-Z]/.test(t.t) && A.T[i + 1]?.t === "(" && A.declared.get(t.t) && ["class", "struct"].includes(A.declared.get(t.t).kind) && A.T[i - 1]?.t !== ".").map((t) => site(t.s, t.s, "new ")) },
  { id: "js.template", lang: "JavaScript", cat: "habit", f: (text, A) => A.T.filter((t) => /^f"[^"`$\\]*\{[A-Za-z_][\w.]*\}[^"`$\\]*"$/.test(t.t)).map((t) => site(t.s, t.e, "`" + t.t.slice(2, -1).replace(/\{([^}]*)\}/g, "${$1}") + "`")) },
  { id: "js.forc", lang: "JavaScript", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "for" && isId(A.T[i + 1]?.t) && A.T[i + 2]?.t === "in" && /^\d+$/.test(A.T[i + 3]?.t ?? "") && A.T[i + 4]?.t === ".." && isId(A.T[i + 5]?.t) && A.T[i + 6]?.t === "{").map((t) => { const i = A.T.indexOf(t), v = A.T[i + 1].t; return site(t.s, A.T[i + 5].e, `for (let ${v} = ${A.T[i + 3].t}; ${v} <= ${A.T[i + 5].t}; ${v}++)`); }) },
  { id: "c.incr", lang: "JavaScript", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "+=" && A.T[i + 1]?.t === "1" && isId(A.T[i - 1]?.t) && A.T[i + 2]?.line !== t.line).map((t) => { const i = A.T.indexOf(t); return site(A.T[i - 1].e, A.T[i + 1].e, "++"); }) },
  // ---- TypeScript
  { id: "ts.number", lang: "TypeScript", cat: "habit", f: (text, A) => A.T.filter((t, i) => (t.t === "Int" || t.t === "Float") && inType(A.T, i)).map((t) => site(t.s, t.e, "number")) },
  { id: "ts.string", lang: "TypeScript", cat: "habit", f: typeSwap("String", "string") },
  { id: "ts.boolean", lang: "TypeScript", cat: "habit", f: typeSwap("Bool", "boolean") },
  { id: "ts.any", lang: "TypeScript", cat: "habit", f: typeSwap("Any", "any") },
  { id: "ts.array", lang: "TypeScript", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "[" && TYPES.has(A.T[i + 1]?.t) && A.T[i + 2]?.t === "]" && A.T[i - 1]?.t === ":").map((t) => { const i = A.T.indexOf(t); return site(t.s, A.T[i + 2].e, A.T[i + 1].t + "[]"); }) },
  { id: "ts.export", lang: "TypeScript", cat: "habit", f: (text, A) => A.T.filter((t, i) => (t.t === "pub" || t.t === "public") && A.T[i + 1]?.t === "fn").map((t) => { const i = A.T.indexOf(t); return site(t.s, A.T[i + 1].e, "export function"); }) },
  // ---- Java
  { id: "java.println", lang: "Java", cat: "habit", f: callSwap("System.out.println") },
  { id: "java.decl", lang: "Java", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "let" && isId(A.T[i + 1]?.t) && A.T[i + 2]?.t === "=" && /^\d+$/.test(A.T[i + 3]?.t ?? "") && A.T[i + 4]?.line !== t.line).map((t) => { const i = A.T.indexOf(t); return site(t.s, A.T[i + 1].e, `int ${A.T[i + 1].t}`); }) },
  { id: "java.double", lang: "Java", cat: "habit", f: typeSwap("Float", "double") },
  { id: "java.extends", lang: "Java", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === ":" && A.T[i - 2]?.t === "class" && isId(A.T[i + 1]?.t)).map((t) => site(t.s - (text[t.s - 1] === " " ? 0 : 0), t.e, " extends")) },
  { id: "java.void", lang: "Java", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "fn" && isId(A.T[i + 1]?.t) && A.T[i + 2]?.t === "(").filter((t) => { const i = A.T.indexOf(t); let d = 0, j = i + 2; for (; j < A.T.length; j++) { if (A.T[j].t === "(") d++; if (A.T[j].t === ")") { d--; if (!d) break; } } return A.T[j + 1]?.t === "{"; }).map((t) => site(t.s, t.e, "void")) },
  { id: "java.bool", lang: "Java", cat: "habit", f: typeSwap("Bool", "boolean") },
  // ---- Go
  { id: "go.walrus", lang: "Go", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "let" && isId(A.T[i + 1]?.t) && A.T[i + 2]?.t === "=").map((t) => { const i = A.T.indexOf(t); return site(t.s, A.T[i + 2].e, `${A.T[i + 1].t} :=`); }) },
  { id: "go.func", lang: "Go", cat: "habit", f: kwSwap("fn", "func", (T, i) => isId(T[i + 1]?.t)) },
  { id: "go.println", lang: "Go", cat: "habit", f: callSwap("fmt.Println") },
  { id: "go.vartype", lang: "Go", cat: "habit", f: (text, A) => A.T.filter((t, i) => (t.t === "var" || t.t === "let") && isId(A.T[i + 1]?.t) && A.T[i + 2]?.t === ":" && TYPES.has(A.T[i + 3]?.t)).map((t) => { const i = A.T.indexOf(t); return site(A.T[i + 2].s, A.T[i + 3].e, " " + A.T[i + 3].t.toLowerCase().replace("float", "float64")); }) },
  { id: "go.float64", lang: "Go", cat: "habit", f: typeSwap("Float", "float64") },
  // ---- Rust
  { id: "rs.letmut", lang: "Rust", cat: "habit", f: kwSwap("var", "let mut", (T, i) => isId(T[i + 1]?.t)) },
  { id: "rs.println", lang: "Rust", cat: "habit", f: callSwap("println!") },
  { id: "rs.i64", lang: "Rust", cat: "habit", f: typeSwap("Int", "i64") },
  { id: "rs.f64", lang: "Rust", cat: "habit", f: typeSwap("Float", "f64") },
  { id: "rs.loop", lang: "Rust", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "while" && A.T[i + 1]?.t === "true" && A.T[i + 2]?.t === "{").map((t) => { const i = A.T.indexOf(t); return site(t.s, A.T[i + 1].e, "loop"); }) },
  { id: "rs.vec", lang: "Rust", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "[" && A.T[i - 1]?.t === "=" && A.T[i + 1]?.t !== "]").map((t) => site(t.s, t.e, "vec![")) },
  { id: "rs.str", lang: "Rust", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "String" && A.T[i - 1]?.t === ":" && A.T[i - 3]?.t === "let").map((t) => site(t.s, t.e, "&str")) },
  { id: "rs.colons", lang: "Rust", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === "." && /^[A-Z]/.test(A.T[i - 1]?.t ?? "") && isId(A.T[i + 1]?.t) && A.T[i - 1].e === t.s).map((t) => site(t.s, t.e, "::")) },
  { id: "rs.unwrap", lang: "Rust", cat: "optional", f: (text, A) => A.T.filter((t, i) => t.t === "!" && A.T[i - 1] && A.T[i - 1].e === t.s && (isId(A.T[i - 1].t) || A.T[i - 1].t === ")")).map((t) => site(t.s, t.e, ".unwrap()")) },
  { id: "rs.some", lang: "Rust", cat: "optional", f: (text, A) => A.T.filter((t, i) => t.t === "let" && A.T[i - 1]?.t === "if" && isId(A.T[i + 1]?.t) && A.T[i + 2]?.t === "=").map((t) => { const i = A.T.indexOf(t), v = A.T[i + 1]; return site(v.s, v.e, `Some(${v.t})`); }) },
  // ---- Swift
  { id: "sw.func", lang: "Swift", cat: "habit", f: kwSwap("fn", "func", (T, i) => isId(T[i + 1]?.t) && T[i + 2]?.t === "(") },
  { id: "sw.interp", lang: "Swift", cat: "habit", f: (text, A) => A.T.filter((t) => /^f"[^"\\]*\{[A-Za-z_][\w.]*\}[^"\\]*"$/.test(t.t)).map((t) => site(t.s, t.e, t.t.slice(1).replace(/\{([^}]*)\}/g, "\\($1)"))) },
  { id: "sw.extension", lang: "Swift", cat: "habit", f: kwSwap("extend", "extension") },
  { id: "sw.halfopen", lang: "Swift", cat: "habit", f: (text, A) => A.T.filter((t, i) => t.t === ".." && A.T[i + 2]?.t === "-" && A.T[i + 3]?.t === "1").map((t) => { const i = A.T.indexOf(t); return site(t.s, A.T[i + 3].e, `..<${A.T[i + 1].t}`); }) },
  { id: "sw.iflet", lang: "Swift", cat: "optional", f: (text, A) => A.T.filter((t, i) => t.t === "let" && A.T[i - 1]?.t === "if" && isId(A.T[i + 1]?.t) && A.T[i + 2]?.t === "=" && A.T[i + 3]?.t === A.T[i + 1].t && A.T[i + 4]?.t === "{").map((t) => { const i = A.T.indexOf(t); return site(A.T[i + 1].e, A.T[i + 3].e, ""); }) },
  { id: "sw.char", lang: "Swift", cat: "habit", f: typeSwap("Char", "Character") },
  { id: "sw.switch", lang: "Swift", cat: "habit", f: kwSwap("when", "switch", (T, i) => T[i + 2]?.t === "{" || T[i + 3]?.t === "{") },
  // ---- did-you-mean (all languages)
  ...["del", "swap", "sub", "dup"].map((k) => ({ id: `typo.${k}`, lang: "Any", cat: "typo", f: (text, A, rnd) => uses(A).filter((t) => t.t.length >= 4).map((t) => site(t.s, t.e, typoOf(t.t, k, rnd))).filter((s) => s.repl !== text.slice(s.start, s.end)) })),
  { id: "typo.member", lang: "Any", cat: "typo", f: (text, A, rnd) => member(A).map((t) => site(t.s, t.e, typoOf(t.t, rnd() < 0.5 ? "del" : "swap", rnd))).filter((s) => s.repl !== text.slice(s.start, s.end)) },
  { id: "typo.case", lang: "Any", cat: "typo", f: (text, A) => uses(A).filter((t) => /^[a-z]/.test(t.t) && A.declared.has(t.t)).map((t) => site(t.s, t.s + 1, t.t[0].toUpperCase())) },
  // ---- type mismatch
  { id: "type.quote_int", lang: "Any", cat: "type", f: (text, A) => A.T.filter((t, i) => /^\d+$/.test(t.t) && A.T[i - 1]?.t === "=" && A.T[i - 2]?.t === "Int").map((t) => site(t.s, t.e, `"${t.t}"`)) },
  { id: "type.annot", lang: "Any", cat: "type", f: (text, A) => A.T.filter((t, i) => TYPES.has(t.t) && A.T[i - 1]?.t === ":" && A.T[i + 1]?.t === "=" && ["let", "var"].includes(A.T[i - 3]?.t)).map((t) => site(t.s, t.e, t.t === "String" ? "Int" : "String")) },
  { id: "type.bool_str", lang: "Any", cat: "type", f: (text, A) => A.T.filter((t, i) => (t.t === "true" || t.t === "false") && (A.T[i - 1]?.t === "=" || A.T[i - 1]?.t === "return")).map((t) => site(t.s, t.e, `"${t.t}"`)) },
  { id: "type.ret_str", lang: "Any", cat: "type", f: (text, A) => A.T.filter((t, i) => /^\d+$/.test(t.t) && A.T[i - 1]?.t === "return" && A.T[i + 1]?.line !== t.line).map((t) => site(t.s, t.e, `"${t.t}"`)) },
  // ---- missing match case (`when` arms)
  { id: "match.drop_arm", lang: "Any", cat: "match", bounded: false, f: (text, A) => A.T.filter((t, i) => t.t === "=>" && A.T[i - 1] && A.T.find((u) => u.line === t.line) && A.T.find((u) => u.line === t.line).t !== "_" && A.T.find((u) => u.line === t.line).t !== "let" && A.T.filter((u) => u.line === t.line && u.t === "=>").length === 1 && !/\b(fn|let|var|print)\b/.test(text.slice(...lineOf(text, t.s)).split("=>")[0])).map((t) => { const [a, b] = lineOf(text, t.s); return site(a, Math.min(text.length, b + 1), ""); }) },
  // ---- Optional / Result misuse
  { id: "opt.drop_else", lang: "Any", cat: "optional", f: (text, A) => A.T.filter((t, i) => t.t === "else" && A.T[i + 1] && A.T[i + 1].line === t.line && A.T[i + 1].t !== "{" && A.T[i + 1].t !== "if" && (A.T[i + 2]?.line !== t.line || [")", ",", "]"].includes(A.T[i + 2]?.t))).map((t) => { const i = A.T.indexOf(t); return site(A.T[i - 1].e, A.T[i + 1].e, ""); }) },
  { id: "opt.drop_bang", lang: "Any", cat: "optional", f: (text, A) => A.T.filter((t, i) => t.t === "!" && A.T[i - 1] && A.T[i - 1].e === t.s && (isId(A.T[i - 1].t) || A.T[i - 1].t === ")")).map((t) => site(t.s, t.e, "")) },
  { id: "res.drop_q", lang: "Any", cat: "result", f: (text, A) => A.T.filter((t, i) => t.t === "?" && A.T[i - 1]?.t === ")" && A.T[i - 1].e === t.s).map((t) => site(t.s, t.e, "")) },
  { id: "res.unwrap_ok", lang: "Any", cat: "result", f: (text, A) => A.T.filter((t, i) => (t.t === "Ok" || t.t === "Err") && A.T[i - 1]?.t === "return" && A.T[i + 1]?.t === "(").map((t) => { const i = A.T.indexOf(t); let d = 0, j = i + 1; for (; j < A.T.length; j++) { if (A.T[j].t === "(") d++; if (A.T[j].t === ")") { d--; if (!d) break; } } return j < A.T.length && A.T[j].line === t.line ? [site(t.s, A.T[i + 1].e, ""), site(A.T[j].s, A.T[j].e, "")] : null; }).filter(Boolean).map(([a, b]) => ({ ...a, second: b })) },
  // ---- declarations
  { id: "decl.var_let", lang: "Any", cat: "decl", f: (text, A) => { const out = []; for (const [n, d] of A.declared) if (d.kind === "var") { const after = A.T.slice(d.at + 1).some((t, k, arr) => t.t === n && ["=", "+=", "-=", "*=", "/="].includes(arr[k + 1]?.t)); if (after) out.push(site(A.T[d.at - 1].s, A.T[d.at - 1].e, "let")); } return out; } },
  // ---- compiles but changes behaviour: the right answer is to leave it alone
  { id: "beh.range", lang: "Any", cat: "behaviour", f: (text, A) => A.T.filter((t, i) => t.t === ".." && A.T[i + 2]?.t === "-" && A.T[i + 3]?.t === "1").map((t) => { const i = A.T.indexOf(t); return site(A.T[i + 1].e, A.T[i + 3].e, ""); }) },
  { id: "beh.cmp", lang: "Any", cat: "behaviour", f: (text, A) => A.T.filter((t) => t.t === "<" || t.t === ">").filter((t, _, arr) => true).map((t) => site(t.s, t.e, t.t + "=")) },
  // ---- no restorable fix: a whole line is gone
  { id: "nofix.drop_decl", lang: "Any", cat: "nofix", bounded: false, f: (text, A) => [...A.declared.values()].filter((d) => d.kind === "let" || d.kind === "var").map((d) => { const t = A.T[d.at - 1]; const [a, b] = lineOf(text, t.s); return text.slice(a, t.s).trim() === "" ? site(a, Math.min(text.length, b + 1), "") : null; }).filter(Boolean) },
];

/** Pre-registered before training (10 Dec): these templates appear ONLY in the split test set. */
export const TEST_ONLY = new Set(["py.except", "js.template", "ts.boolean", "java.void", "go.vartype", "rs.colons", "sw.char", "typo.dup", "type.bool_str", "opt.drop_bang", "rs.some"]);

/** All sites of one template on `text` (non-empty list = applicable). */
export function sitesOf(tpl, text, rnd, A = analyse(text)) {
  try { return (tpl.f(text, A, rnd) ?? []).filter((s) => s && s.start <= s.end); } catch { return []; }
}

/** Apply edits (each may carry `second`, a second edit on the same line) right to left. */
export function applySites(text, sites) {
  const all = sites.flatMap((s) => (s.second ? [s, s.second] : [s])).sort((a, b) => b.start - a.start);
  for (let i = 1; i < all.length; i++) if (all[i].end > all[i - 1].start) return null; // overlap
  let out = text;
  for (const e of all) out = out.slice(0, e.start) + e.repl + out.slice(e.end);
  return out;
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
