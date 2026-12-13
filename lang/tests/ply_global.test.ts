// M8: `ply install <pkg>` outside a project installs for the user (like pip), and a project always wins over it.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { spawnCli } from "./helpers";
import { displayDir, globalDir } from "../src/globalstore";

const BIN = path.resolve(__dirname, "..", "..", "bin");
const write = (p: string, t: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
const tmp = (tag: string) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ply-global-${tag}-`)));

/** A temp HOME and a local registry holding leftpad 1.2.0 and 2.0.0 (each says which one it is). */
function world() {
  const home = tmp("home"), reg = tmp("reg"), work = tmp("work");
  const env: Record<string, string> = { ...process.env as Record<string, string>, HOME: home, USERPROFILE: home, PLY_REGISTRY: reg, PLY_PACKAGE_INDEX: "off" };
  delete env.XDG_DATA_HOME;
  if (process.platform === "win32") env.LOCALAPPDATA = path.join(home, "AppData", "Local");
  for (const v of ["1.2.0", "2.0.0"]) {
    const dir = path.join(reg, "leftpad", v);
    write(path.join(dir, "ply.json"), JSON.stringify({ name: "leftpad", version: v }));
    write(path.join(dir, "src", "lib.myc"), `pub fn which() -> String { return "leftpad ${v}" }\n`);
  }
  const cli = (tool: "ply" | "mycel", cwd: string, args: string[]) => {
    const r = spawnCli(path.join(BIN, tool), args, { cwd, encoding: "utf8", env });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const gdir = process.platform === "win32" ? path.join(env.LOCALAPPDATA, "Mycel", "global") : path.join(home, ".mycel", "global");
  return { home, reg, work, env, gdir, ply: (cwd: string, ...a: string[]) => cli("ply", cwd, a), mycel: (cwd: string, ...a: string[]) => cli("mycel", cwd, a) };
}
const app = `import leftpad\nfn main() { print(leftpad.which()) }\n`;

test("outside a project: install, list, run an import, upgrade, uninstall — all for the user", () => {
  const w = world();
  const empty = path.join(w.work, "empty");
  fs.mkdirSync(empty);
  const i = w.ply(empty, "install", "leftpad@1.2.0", "--yes");
  assert.equal(i.code, 0, i.err);
  const shown = process.platform === "win32" ? w.gdir : "~/.mycel/global";
  assert.match(i.out, new RegExp(`installed leftpad 1\\.2\\.0 for your user \\(${shown.replace(/[\\.]/g, "\\$&")}\\)\\. In a project, run ply install there to pin it\\.\\n$`));
  assert.equal(fs.existsSync(path.join(w.gdir, "ply_modules", "leftpad", "src", "lib.myc")), true, "installed under the user's global dir");
  assert.deepEqual(fs.readdirSync(empty), [], "nothing written to the current folder");
  assert.match(w.ply(empty, "list").out, /installed for your user .*:\n  leftpad 1\.2\.0\n$/);
  write(path.join(empty, "app.myc"), app);
  const run = w.mycel(empty, "run", "app.myc");
  assert.equal(run.out, "leftpad 1.2.0\n", run.err);
  // one version per package: installing another replaces it and says so
  const up = w.ply(empty, "install", "leftpad@2.0.0", "--yes");
  assert.match(up.out, /note: replaced leftpad 1\.2\.0 with 2\.0\.0: your user keeps one version of each package/);
  assert.equal(w.mycel(empty, "run", "app.myc").out, "leftpad 2.0.0\n");
  assert.match(w.ply(empty, "upgrade").out, /updated for your user .*: leftpad 2\.0\.0/);
  const un = w.ply(empty, "uninstall", "leftpad");
  assert.equal(un.code, 0, un.err);
  assert.match(un.out, /removed leftpad for your user/);
  assert.match(w.ply(empty, "list").out, /no packages installed for your user/);
  assert.match(w.ply(empty, "uninstall", "leftpad").err, /"leftpad" is not installed for your user \(.*\) \(installed: none\)/);
  const gone = w.mycel(empty, "run", "app.myc");
  assert.equal(gone.code, 1);
  assert.match(gone.err, /leftpad/);
});

test("a project's own version wins over the user's global one, and a local file wins too", () => {
  const w = world();
  assert.equal(w.ply(w.work, "install", "leftpad@2.0.0", "--yes").code, 0);
  const proj = path.join(w.work, "proj");
  assert.equal(w.ply(w.work, "new", "proj").code, 0);
  const add = w.ply(proj, "install", "leftpad@1.2.0", "--yes");
  assert.equal(add.out, "leftpad@1.2.0 declares capabilities: {}\nadded leftpad 1.2.0\n", "in a project the output is unchanged");
  write(path.join(proj, "src", "main.myc"), app);
  assert.equal(w.mycel(proj, "run").out, "leftpad 1.2.0\n", "project pin beats global 2.0.0");
  // a project that does not install it still sees the user's copy (the pip fallback)
  const other = path.join(w.work, "other");
  assert.equal(w.ply(w.work, "new", "other").code, 0);
  write(path.join(other, "src", "main.myc"), app);
  assert.equal(w.mycel(other, "run").out, "leftpad 2.0.0\n");
  // a file next to a loose script beats a global package of the same name
  const loose = path.join(w.work, "loose");
  write(path.join(loose, "app.myc"), app);
  write(path.join(loose, "leftpad.myc"), `pub fn which() -> String { return "local file" }\n`);
  assert.equal(w.mycel(loose, "run", "app.myc").out, "local file\n");
});

test("--global / -g inside a project uses the user's store and leaves the project alone", () => {
  const w = world();
  assert.equal(w.ply(w.work, "new", "proj").code, 0);
  const proj = path.join(w.work, "proj");
  const before = fs.readFileSync(path.join(proj, "ply.json"), "utf8");
  const g = w.ply(proj, "install", "-g", "leftpad", "--yes");
  assert.equal(g.code, 0, g.err);
  assert.match(g.out, /installed leftpad 2\.0\.0 for your user/);
  assert.equal(fs.readFileSync(path.join(proj, "ply.json"), "utf8"), before);
  assert.equal(fs.existsSync(path.join(proj, "ply_modules")), false);
  const list = w.ply(proj, "list");
  assert.equal(list.out, "no packages in proj\n(1 more installed for your user: ply list --global; this project does not see one it also installs)\n");
  assert.match(w.ply(proj, "list", "--global").out, /installed for your user .*:\n  leftpad 2\.0\.0\n$/);
  assert.match(w.ply(proj, "uninstall", "--global", "leftpad").out, /removed leftpad for your user/);
});

test("foreign packages outside a project: one plain line, nothing installed anywhere", () => {
  const w = world();
  const r = w.ply(w.work, "install", "--py", "requests", "--yes");
  assert.equal(r.code, 1);
  assert.equal(r.err, "ply: Python packages need a project of their own (ply keeps them in its own toolchain folder and never installs into the system pip): run `mycel new <name>`, cd into it, then `ply install --py requests`. Nothing was installed.\n");
  assert.equal(fs.existsSync(w.gdir), false);
  assert.deepEqual(fs.readdirSync(w.work), []);
  const n = w.ply(w.work, "install", "--npm", "lodash", "--yes", "-g");
  assert.match(n.err, /JavaScript packages need a project of their own .*system npm/);
});

test("a plain `ply install` in an empty folder explains both choices", () => {
  const w = world();
  const r = w.ply(w.work, "install");
  assert.equal(r.code, 1);
  assert.match(r.err, /nothing to install: no ply\.json here\. `ply install <package>` installs one for your user .*; `mycel new <name>` makes a project/);
});

test("global dir per platform: Windows %LOCALAPPDATA%, Linux XDG, Mac ~/.mycel", () => {
  assert.equal(globalDir("win32", { LOCALAPPDATA: "C:\\Users\\Ana\\AppData\\Local" }, "C:\\Users\\Ana"), "C:\\Users\\Ana\\AppData\\Local\\Mycel\\global");
  assert.equal(globalDir("win32", {}, "C:\\Users\\Ana"), "C:\\Users\\Ana\\AppData\\Local\\Mycel\\global", "no LOCALAPPDATA: the default location under the profile");
  assert.equal(globalDir("darwin", { XDG_DATA_HOME: "/x" }, "/Users/ana"), "/Users/ana/.mycel/global");
  assert.equal(globalDir("linux", { XDG_DATA_HOME: "/home/ana/.data" }, "/home/ana"), "/home/ana/.data/mycel/global");
  assert.equal(globalDir("linux", { XDG_DATA_HOME: "relative" }, "/home/ana"), "/home/ana/.mycel/global", "XDG requires an absolute path");
  assert.equal(displayDir("/Users/ana/.mycel/global", "darwin", "/Users/ana"), "~/.mycel/global");
  assert.equal(displayDir("C:\\Users\\Ana\\AppData\\Local\\Mycel\\global", "win32", "C:\\Users\\Ana"), "C:\\Users\\Ana\\AppData\\Local\\Mycel\\global");
});

test("Windows .cmd shims forward every argument (so `ply install -g x` reaches the same CLI)", () => {
  for (const tool of ["ply", "mycel", "myc"]) {
    const cmd = fs.readFileSync(path.join(BIN, tool + ".cmd"), "utf8");
    assert.match(cmd, new RegExp(`^@echo off\\r?\\nnode "%~dp0${tool}" %\\*\\r?\\n?$`), `${tool}.cmd: ${JSON.stringify(cmd)}`);
  }
});
