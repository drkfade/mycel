import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const langRoot = path.resolve(__dirname, "../..");
const exeName = process.platform === "win32" ? "mycel.exe" : "mycel";
const buildScript = path.join(langRoot, "lite", "build.mjs");
const quickjsC = path.join(langRoot, "lite", ".cache", "quickjs-0.18.0", "quickjs.c");

function newestMtime(p: string): number {
  const st = fs.statSync(p);
  if (!st.isDirectory()) return st.mtimeMs;
  let max = st.mtimeMs;
  for (const name of fs.readdirSync(p)) max = Math.max(max, newestMtime(path.join(p, name)));
  return max;
}

function resolveLiteBinary(): { bin?: string; skip?: string } {
  if (process.env.MYCEL_LITE_BIN) {
    return fs.existsSync(process.env.MYCEL_LITE_BIN)
      ? { bin: path.resolve(process.env.MYCEL_LITE_BIN) }
      : { skip: `MYCEL_LITE_BIN does not exist: ${process.env.MYCEL_LITE_BIN}` };
  }
  if (process.platform === "win32") return { skip: "light runtime is not shipped on Windows" };
  if (!fs.existsSync(buildScript)) return { skip: "lite/build.mjs not present in this snapshot" };
  const out = path.join(langRoot, "lite", "out", exeName);
  const canBuild = fs.existsSync(quickjsC) || !!process.env.QUICKJS_SRC;
  if (!fs.existsSync(out) && !canBuild) return { skip: "QuickJS source cache not present to build lite binary" };
  if (canBuild) {
    const outTime = fs.existsSync(out) ? fs.statSync(out).mtimeMs : 0;
    const srcTime = Math.max(
      newestMtime(path.join(langRoot, "dist", "src")),
      newestMtime(path.join(langRoot, "lite", "boot.js")),
      newestMtime(path.join(langRoot, "lite", "shim.js")),
      newestMtime(path.join(langRoot, "lite", "host.c")),
      newestMtime(buildScript),
    );
    if (srcTime > outTime) execFileSync(process.execPath, [buildScript, `--out=${out}`], { cwd: langRoot, stdio: "inherit" });
  }
  return fs.existsSync(out) ? { bin: out } : { skip: `lite binary not found at ${out}` };
}

const sandboxReason = process.platform === "darwin"
  ? (spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"]).status === 0
    ? false
    : "the parent sandbox forbids applying a nested Seatbelt profile")
  : process.platform === "linux"
    ? false
    : "isv requires macOS or Linux";

test("AG_REL041: light binary hands over active isv environments and refuses with E0703 if mycel-node is missing", (t) => {
  const { bin: liteBin, skip } = resolveLiteBinary();
  if (skip || !liteBin) return t.skip(skip ?? "lite binary unavailable");
  if (sandboxReason) return t.skip(sandboxReason);

  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mycel-lite-isv-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const binDir = path.join(dir, "bin");
  const proj = path.join(dir, "proj");
  const home = path.join(dir, "home");
  for (const d of [binDir, proj, home]) fs.mkdirSync(d);

  const liteCopy = path.join(binDir, exeName);
  const mycLink = path.join(binDir, "myc");
  fs.copyFileSync(liteBin, liteCopy);
  fs.chmodSync(liteCopy, 0o755);
  fs.symlinkSync(exeName, mycLink);
  fs.writeFileSync(path.join(proj, "hello.myc"), 'print("hello active isv")\n');

  const nodeCli = path.join(langRoot, "bin", "mycel");
  const baseEnv = {
    PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: home,
    TMPDIR: dir,
    MYCEL_CACHE_DIR: path.join(dir, "cache"),
  };

  const run = (cmd: string, args: string[], withNode: boolean) => spawnSync(cmd, args, {
    cwd: proj,
    encoding: "utf8",
    timeout: 30_000,
    env: withNode ? { ...baseEnv, MYCEL_NODE_CLI: nodeCli } : baseEnv,
  });

  const created = run(mycLink, ["env", "new", "locked", "--isv"], true);
  if (process.platform === "linux" && created.status !== 0 && /E0703.*bubblewrap/i.test(created.stderr)) {
    return t.skip("bubblewrap unavailable on this Linux host");
  }
  assert.equal(created.status, 0, created.stderr);
  assert.match(created.stdout, /Created isv locked/);

  const used = run(mycLink, ["env", "use", "locked"], true);
  assert.equal(used.status, 0, used.stderr);
  assert.match(used.stdout, /Using locked \(isv\)/);

  for (const args of [["hello.myc"], ["run", "hello.myc"]]) {
    const r = run(mycLink, args, true);
    assert.equal(r.status, 0, `${args.join(" ")}: stdout=${r.stdout}\nstderr=${r.stderr}`);
    assert.equal(r.stdout, "hello active isv\n");
    assert.doesNotMatch(r.stderr, /TypeError|fstatSync|linuxFilter/);
    assert.match(r.stderr, /note: this run uses an isv environment; running it on the full runtime \(Node\)/);
  }

  // Without mycel-node, neither an active isv environment nor --isv may fall back to an unsandboxed run.
  for (const args of [["hello.myc"], ["run", "hello.myc"], ["hello.myc", "--isv"]]) {
    const refused = run(mycLink, args, false);
    assert.equal(refused.status, 1, `${args.join(" ")}: status=${refused.status} stdout=${refused.stdout}\nstderr=${refused.stderr}`);
    assert.equal(refused.stdout, "");
    assert.match(refused.stderr, /E0703: this isv requires OS isolation/);
    assert.doesNotMatch(refused.stderr, /fstatSync|TypeError/);
  }
});
