// assist/normalize.mjs — seeds use some retired words (`match`, `enum`, ...). Apply the checker's own warning fixes until
// the seed has NO diagnostic, and keep it only if its bounded run output is unchanged. Clean seeds mean any edit the system
// makes to a case is either a repair of an injected mistake or a wrong edit (scoring stays unambiguous).
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const DIST = process.env.M7_DIST ?? "/tmp/m7/dist";
const { check, run } = require(`${DIST}/src/host.js`);
const seeds = JSON.parse(fs.readFileSync(new URL("./data/seeds.json", import.meta.url)));
const keep = [];
const stats = { in: seeds.length, clean: 0, normalized: 0, dropped: 0, behaviour: 0 };
for (const s of seeds) {
  let text = s.text, ok = false;
  for (let pass = 0; pass < 12; pass++) {
    const c = check({ source: text, file: "main.myc" });
    if (!c.diagnostics.length) { ok = true; break; }
    const fx = c.diagnostics.filter((d) => d.severity === "warning" && d.fix && d.code !== "W0223" && text.slice(d.fix.range.start, d.fix.range.end) === d.fix.original).sort((a, b) => b.fix.range.start - a.fix.range.start);
    if (!fx.length) break;
    let last = Infinity;
    for (const d of fx) { if (d.fix.range.end > last) continue; text = text.slice(0, d.fix.range.start) + d.fix.replacement + text.slice(d.fix.range.end); last = d.fix.range.start; }
  }
  if (!ok) { stats.dropped++; continue; }
  if (text !== s.text) {
    let out = null;
    try { const r = await run({ source: text, file: "main.myc", limits: { maxMillis: 2000, maxSteps: 2_000_000 } }); out = r.ok ? r.output.slice(0, 4000) : null; } catch {}
    if (out !== s.output) { stats.behaviour++; continue; }
    stats.normalized++;
  } else stats.clean++;
  keep.push({ id: s.id, origin: s.origin, text, output: s.output });
}
fs.writeFileSync(new URL("./data/seeds_clean.json", import.meta.url), JSON.stringify(keep));
console.log(JSON.stringify({ ...stats, kept: keep.length }));
