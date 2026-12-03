// V1 s18: sandboxed code must not plant files that the unsandboxed `ply` later executes or trusts
// (`ply install --python` runs <env>/.ply/python/venv/bin/python, which processes site-packages/*.pth).
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { checkIsvCreation, startIsv } from "../src/isv";
import { initializeEnvironment, makeRunPolicy } from "../src/environments";

const macReason = process.platform !== "darwin" ? "requires macOS Seatbelt"
  : spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"]).status === 0 ? false
  : "the parent sandbox forbids applying a nested Seatbelt profile";

function sandboxSkip(): string | false {
  if (process.platform !== "linux") return macReason;
  try { checkIsvCreation(); return false; }
  catch (e) { return String(e); }
}

test("isv cannot write the package stores that ply runs outside the sandbox", { skip: sandboxSkip() }, async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mycel-v1-store-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, "project");
  fs.mkdirSync(root);
  const envDir = path.join(root, "box");
  fs.mkdirSync(envDir);
  const env = initializeEnvironment(envDir, "isv", "test");
  const probe = path.join(root, "plant.cjs");
  fs.writeFileSync(probe, `
const fs = require("node:fs"), path = require("node:path");
const env = process.argv[2];
const out = {};
// A recursive mkdir on a read-only mount reports ENOENT (Node masks the EROFS of the first missing parent), so the exact denial code is taken from
// plain, non-recursive calls; the recursive attempt only has to leave nothing behind.
const tryWrite = (rel) => { const p = path.join(env, rel); try { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, "import os\\n"); out[rel] = "written"; } catch (e) { out[rel] = e.code; } };
const tryMkdir = (rel) => { try { fs.mkdirSync(path.join(env, rel)); out["mkdir " + rel] = "created"; } catch (e) { out["mkdir " + rel] = e.code; } };
for (const rel of [".ply", "ply_modules/evil"]) tryMkdir(rel);
for (const rel of [".ply/python/venv/lib/python3.12/site-packages/evil.pth", ".ply/node/.npmrc", "ply_modules/evil/ply.json", "ply.json", "cache/fine"]) tryWrite(rel);
fs.writeFileSync(path.join(env, "cache", "result.json"), JSON.stringify(out));
`);
  const code = await startIsv({ root, cwd: root, env, policy: makeRunPolicy(new Map(), env), argv: [] }, { script: probe, args: [envDir] });
  assert.equal(code, 0);
  const out = JSON.parse(fs.readFileSync(path.join(envDir, "cache", "result.json"), "utf8"));
  assert.equal(out["cache/fine"], "written");
  for (const rel of ["mkdir .ply", "mkdir ply_modules/evil", "ply.json"])
    assert.match(out[rel], /^(EPERM|EACCES|EROFS)$/, `${rel}: ${JSON.stringify(out)}`);
  for (const rel of [".ply/python/venv/lib/python3.12/site-packages/evil.pth", ".ply/node/.npmrc", "ply_modules/evil/ply.json"]) {
    assert.match(out[rel], /^(ENOENT|EPERM|EACCES|EROFS)$/, `${rel}: ${JSON.stringify(out)}`);
    assert.equal(fs.existsSync(path.join(envDir, rel)), false, `${rel} was planted: ${JSON.stringify(out)}`);
  }
  assert.equal(fs.existsSync(path.join(envDir, ".ply")), false);
});
