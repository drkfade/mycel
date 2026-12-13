// assist/seeds.mjs — the CLEAN seed programs the M7 corpus is built from (all in-repo, Apache-2.0 OR MIT).
// A seed is kept only if the real checker reports 0 errors; its run output (bounded) is the behaviour oracle.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { samples, LANG } from "../ai/corpus.mjs";
import { check, run } from "../dist/src/host.js";

const out = [];
const add = (id, text, origin) => { if (text && text.length < 20000) out.push({ id, text: text.endsWith("\n") ? text : text + "\n", origin }); };
for (const s of samples()) add(s.id, s.text, s.id.includes("#") ? "docs" : s.id.includes("/switch/") ? "switch" : s.id.includes("/examples/") ? "examples" : "learn");
const { INSTRUCT_TASKS } = await import("../ai/instruct_tasks.mjs");
const { INSTRUCT_TASKS_2 } = await import("../ai/instruct_tasks_2.mjs");
const { TRANSLATE_PAIRS } = await import("../ai/translate_tasks.mjs");
INSTRUCT_TASKS.forEach((t, i) => add(`ai/instruct_tasks#${i}`, t.code, "instruct"));
INSTRUCT_TASKS_2.forEach((t, i) => add(`ai/instruct_tasks_2#${i}`, t.code, "instruct"));
TRANSLATE_PAIRS.forEach((t, i) => add(`ai/translate_tasks#${i}`, t.myc, "translate"));

const seen = new Set(), keep = [];
const stats = { total: out.length, dup: 0, errors: 0, warnOnly: 0, kept: 0 };
for (const s of out) {
  const h = crypto.createHash("sha1").update(s.text.replace(/\s+/g, " ")).digest("hex");
  if (seen.has(h)) { stats.dup++; continue; }
  seen.add(h);
  let c;
  try { c = check({ source: s.text, file: "main.myc" }); } catch (e) { stats.errors++; continue; }
  if (!c.ok) { stats.errors++; continue; }
  if (c.warnings) stats.warnOnly++;
  keep.push({ ...s, sha1: h, warnings: c.diagnostics.map((d) => d.code) });
}
// behaviour oracle: run each seed with no capabilities, bounded; programs that need input/net just record their failure
for (const s of keep) {
  try {
    const r = await run({ source: s.text, file: "main.myc", limits: { maxMillis: 2000, maxSteps: 2_000_000 } });
    s.output = r.ok ? r.output.slice(0, 4000) : null;
  } catch { s.output = null; }
}
stats.kept = keep.length;
stats.runnable = keep.filter((s) => s.output !== null).length;
fs.writeFileSync(path.join(LANG, "assist", "data", "seeds.json"), JSON.stringify(keep));
console.log(JSON.stringify(stats));
