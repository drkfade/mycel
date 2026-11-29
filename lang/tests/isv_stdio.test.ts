// V1 s19: Node fstat()s its stdio at startup; Seatbelt denied that on a redirected file outside the project, so
// `mycel run --isv x.myc > /dev/null` (or > ../out.txt, or < ../in.txt) aborted with E0703 before the program ran.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

const macReason = process.platform !== "darwin" ? "requires macOS Seatbelt"
  : spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"]).status === 0 ? false
  : "the parent sandbox forbids applying a nested Seatbelt profile";

test("isv runs when stdin/stdout/stderr are files outside the project or /dev/null", { skip: macReason }, (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mycel-v1-stdio-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const proj = path.join(dir, "proj");
  fs.mkdirSync(proj);
  fs.writeFileSync(path.join(proj, "main.myc"), 'n = input("name? ")\nprint(f"hi {n}")\n');
  fs.writeFileSync(path.join(proj, "hello.myc"), 'print("hello")\n');
  fs.writeFileSync(path.join(dir, "in.txt"), "Ada\n");
  const bin = path.join(__dirname, "..", "..", "bin", "mycel");
  const run = (stdio: any[], file = "main.myc") => spawnSync(process.execPath, [bin, "run", "--isv", file], { cwd: proj, stdio, encoding: "utf8" });
  const inFd = fs.openSync(path.join(dir, "in.txt"), "r"), outFd = fs.openSync(path.join(dir, "out.txt"), "w");
  const r1 = run([inFd, outFd, outFd]);
  fs.closeSync(inFd); fs.closeSync(outFd);
  assert.equal(r1.status, 0, fs.readFileSync(path.join(dir, "out.txt"), "utf8"));
  assert.equal(fs.readFileSync(path.join(dir, "out.txt"), "utf8"), "name? hi Ada\n");
  const nul = fs.openSync("/dev/null", "r+");
  const r2 = run([nul, nul, "pipe"], "hello.myc");
  fs.closeSync(nul);
  assert.equal(r2.status, 0, r2.stderr);
});
