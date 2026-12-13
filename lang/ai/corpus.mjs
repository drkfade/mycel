// corpus.mjs — the sample corpus shared by the AI pack checks. Syntax validity is decided by the REAL parser (dist/).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "../dist/src/parser.js";
import { Source } from "../dist/src/diag.js";

export const LANG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO = path.dirname(LANG);
export const SITE = path.join(REPO, "site", "public");

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "release" || e.name === "dist" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/** [{id, text}] : every .myc under lang/ (not release/, node_modules/) + every fenced mycel block in the docs and public AI files. */
export function samples() {
  const out = [];
  const files = walk(LANG, []);
  for (const f of files.filter((f) => f.endsWith(".myc")).sort()) out.push({ id: path.relative(REPO, f), text: fs.readFileSync(f, "utf8") });
  const md = files.filter((f) => /\/docs\/.*\.md$/.test(f) || ["README.md", "STATUS.md", "CHANGELOG.md"].includes(path.basename(f)) && path.dirname(f) === LANG);
  for (const f of fs.readdirSync(path.join(SITE, "mycel", "ai-learn")).filter((n) => n.endsWith(".md"))) md.push(path.join(SITE, "mycel", "ai-learn", f));
  md.push(path.join(SITE, "mycel", "llms.txt"), path.join(SITE, "llms.txt"));
  for (const f of [...new Set(md)].sort()) {
    const t = fs.readFileSync(f, "utf8");
    let i = 0;
    for (const m of t.matchAll(/```(?:mycel|myc|ply|olx)\n([\s\S]*?)```/g)) out.push({ id: `${path.relative(REPO, f)}#${i++}`, text: m[1] });
  }
  return out;
}

/** The repo parser's verdict: {ok, warnings:[codes], msg}. Syntax only. */
export function realParse(text, id = "x.myc") {
  try {
    const m = parse(new Source(id, text));
    return { ok: true, warnings: (m.warnings ?? []).map((w) => w.code) };
  } catch (e) {
    return { ok: false, warnings: [], msg: String(e.diagnostics?.[0]?.message ?? e.message).slice(0, 140) };
  }
}
