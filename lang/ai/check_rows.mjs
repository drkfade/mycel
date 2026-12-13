#!/usr/bin/env node
// lang/ai/check_rows.mjs — runs the real compiler over every Mycel program in the fine-tuning JSONL rows.
//
// Rules (the same for every dataset file):
// - An assistant turn is a Mycel program (the datasets store raw code, not fenced code). It must give
//   `mycel check --json` with NO errors and NO warnings.
// - A ```mycel block in any turn is checked the same way. A block in a USER turn is a broken sample: it must
//   give at least one error or warning, otherwise the row teaches nothing.
// - Blocks in other languages (```python etc.) are not Mycel and are skipped.
//
// Usage:  node lang/ai/check_rows.mjs [file.jsonl ...]
//         (default: site/public/mycel/fine-tune/data/*.jsonl)
// Exit status 1 when any assistant program is not clean, or a broken sample is clean.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const mycelBin = path.join(repo, "lang/bin/mycel");
const dataDir = path.join(repo, "site/public/mycel/fine-tune/data");

const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(dataDir).filter((f) => f.endsWith(".jsonl")).sort().map((f) => path.join(dataDir, f));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mycel_rows_"));
let n = 0;

/** Run `mycel check --json` on one program. Returns the diagnostics array (empty when clean). */
function diagnose(code) {
  const file = path.join(tmp, `row_${n++}.myc`);
  fs.writeFileSync(file, code.endsWith("\n") ? code : code + "\n", "utf8");
  const res = spawnSync(mycelBin, ["check", "--json", file], { encoding: "utf8", timeout: 20000, cwd: tmp, env: { ...process.env, NO_COLOR: "1" } });
  let ds;
  try { ds = JSON.parse(res.stdout || "[]"); } catch { return [{ severity: "error", code: "CHECK", message: `unreadable output: ${(res.stdout || res.stderr || "").slice(0, 200)}` }]; }
  return ds;
}

const counts = { rows: 0, programs: 0, clean: 0, broken: 0, failed: [], brokenClean: [] };

for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split("\n").filter((l) => l.trim());
  let fileFail = 0;
  lines.forEach((line, i) => {
    counts.rows++;
    const row = JSON.parse(line);
    const where = `${path.basename(f)}:${i + 1}`;
    for (const msg of row.messages) {
      const fenced = [...msg.content.matchAll(/```(\w*)\n([\s\S]*?)```/g)];
      const blocks = [];
      for (const m of fenced) if (m[1] === "mycel" || m[1] === "") blocks.push(m[2]);
      if (msg.role === "assistant" && fenced.length === 0) blocks.push(msg.content);
      for (const code of blocks) {
        if (msg.role === "user") {
          // a broken sample: must be flagged by the compiler
          counts.broken++;
          const ds = diagnose(code);
          if (!ds.some((d) => d.severity === "error" || d.severity === "warning")) {
            counts.brokenClean.push(`${where} ${JSON.stringify(code.slice(0, 80))}`);
            fileFail++;
          }
          continue;
        }
        counts.programs++;
        const ds = diagnose(code);
        if (ds.length === 0) { counts.clean++; continue; }
        const first = ds[0];
        counts.failed.push(`${where} ${first.severity} ${first.code}: ${first.message} (line ${first.line})`);
        fileFail++;
      }
    }
  });
  console.log(`${path.basename(f)}: ${lines.length} rows, ${fileFail} problem(s)`);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`rows ${counts.rows} · assistant programs checked ${counts.programs}, clean ${counts.clean}, not clean ${counts.failed.length}`);
console.log(`broken samples checked ${counts.broken}, not flagged ${counts.brokenClean.length}`);
for (const l of counts.failed) console.log(`  NOT CLEAN  ${l}`);
for (const l of counts.brokenClean) console.log(`  NOT FLAGGED ${l}`);
process.exit(counts.failed.length || counts.brokenClean.length ? 1 : 0);
