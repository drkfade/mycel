import { test, type TestContext } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createServer } from "node:http";
import { lookup } from "node:dns/promises";
import { spawnSync } from "node:child_process";
import { spawnCli } from "./helpers";
import { checkIsvCreation, startIsv } from "../src/isv";
import { brokerHttp } from "../src/isv-http";
import { initializeEnvironment, makeRunPolicy } from "../src/environments";

const CLI = path.resolve(__dirname, "../../bin/myc");
const json = (p: string, data: unknown) => fs.writeFileSync(p, JSON.stringify(data, null, 2) + "\n");
const load = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const lit = (p: string) => JSON.stringify(p);
const stamp = "MYCEL_P7_TEST_SECRET";

function fixture(t: TestContext) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mycel-p7-test-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, "project"), home = path.join(dir, "home");
  for (const d of [root, home]) fs.mkdirSync(d);
  fs.mkdirSync(path.join(home, ".ssh"));
  const secret = path.join(home, ".ssh", "fixture");
  fs.writeFileSync(secret, "synthetic secret");
  json(path.join(root, "ply.json"), { name: "fixture", version: "1.0.0", main: "main.myc" });
  let use = root;
  const cwd = (p: string) => { use = p; };
  const call = (...args: string[]) => spawnCli(CLI, args, {
    cwd: use, encoding: "utf8", timeout: 45_000, env: { ...process.env, TMPDIR: dir, TMP: dir, TEMP: dir, HOME: home, USERPROFILE: home, [stamp]: "synthetic env", PLY_REGISTRY: path.join(dir, "registry") },
  });
  const ok = (...args: string[]) => {
    const r = call(...args);
    assert.equal(r.status, 0, r.error?.message ?? r.stderr + r.stdout);
    return r.stdout.trim();
  };
  const script = (source: string, filename = "main.myc") => fs.writeFileSync(path.join(root, filename), source + "\n");
  const config = (name: string, allow: object) => {
    const p = path.join(root, name, "env.json");
    json(p, { ...load(p), allow });
  };
  return { dir, root, home, secret, cwd, call, ok, script, config };
}

const macReason = process.platform !== "darwin" ? "requires macOS Seatbelt"
  : spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"]).status === 0 ? false
  : "the parent sandbox forbids applying a nested Seatbelt profile";

test("environment commands create independent stores and track selection per project", (t) => {
  const f = fixture(t);
  f.script('print("default target")');
  let canCreateIsv = true;
  try { checkIsvCreation(); }
  catch (e) {
    assert.match(String(e), /E0703.*bubblewrap/i);
    canCreateIsv = false;
  }
  const creation = f.call("env", "new", "scratch", "--isv");
  const p = path.join(f.root, "scratch");
  if (canCreateIsv) {
    assert.equal(creation.status, 0, creation.stderr);
    assert.match(creation.stdout, /Created isv scratch/);
    const data = load(path.join(p, "env.json"));
    assert.deepEqual(data.allow, {});
    assert.equal(data.kind, "isv");
    assert.match(data.created, /^\d{4}-/);
    assert.equal(data.mycel, load(path.resolve(__dirname, '../../package.json')).version);
    for (const dir of ["ply_modules", "cache"]) assert.ok(fs.statSync(path.join(p, dir)).isDirectory());
  } else {
    assert.equal(creation.status, 1, creation.stderr);
    assert.match(creation.stderr, /E0703.*bubblewrap/i);
    assert.equal(fs.existsSync(p), false);
    const denied = f.call("main.myc", "--isv");
    assert.equal(denied.status, 1, denied.stderr);
    assert.match(denied.stderr, /E0703.*bwrap|E0703.*bubblewrap/i);
    assert.equal(denied.stdout, "");
  }
  assert.match(f.ok("env", "new", "trusted", "--opev"), /Created opev trusted/);
  assert.match(f.call("env", "new", "../outside", "--isv").stderr, /E0700/);
  assert.match(f.call("env", "new", "duplicate", "--isv", "--opev").stderr, /choose either/);
  assert.match(f.ok("env", "use", "trusted"), /Using trusted \(opev\)/);
  assert.equal(fs.readFileSync(path.join(f.root, ".mycel", "env"), "utf8"), "trusted\n");
  assert.match(f.ok("env", "list"), canCreateIsv ? /scratch \(isv\)[\s\S]*\* trusted \(opev\)/ : /^\* trusted \(opev\)$/);
  assert.equal(JSON.parse(f.ok("env", "info")).kind, "opev");
  assert.equal(f.ok("run"), "default target");
  const child = path.join(f.root, "child");
  fs.mkdirSync(child);
  f.cwd(child);
  assert.equal(f.ok("run"), "default target");
  assert.match(f.ok("env", "off"), /No active environment/);
  assert.match(f.ok("env", "info"), /No active environment/);
});

test("unknown run flag assignments fail before executing, and -- passes them through", (t) => {
  const f = fixture(t);
  f.script('import env\nprint("ran", env.args())');
  for (const prefix of [["main.myc"], ["run", "main.myc"], ["run"]]) {
    for (const [typo, expected] of [["netwrk", "network"], ["allow-lisen", "allow-listen"]]) {
      const r = f.call(...prefix, `--${typo}=false`);
      assert.equal(r.status, 2, r.error?.message ?? r.stderr + r.stdout);
      assert.equal(r.stdout, "");
      assert.ok(r.stderr.includes(`did you mean --${expected}=false?`), r.stderr);
    }
    const r = f.call(...prefix, "--", "--netwrk=false");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /ran.*--netwrk=false/);
  }
});

test("the retired file translator names the package runtime for the file's language", (t) => {
  const f = fixture(t);
  const cases: [string, RegExp][] = [
    ["x.py", /file translator was removed.*ply install <pkg> --python/],
    ["Main.java", /file translator was removed.*ply install group:artifact --java.*ply install com\.google\.code\.gson:gson --java/],
    ["app.js", /file translator was removed.*ply install <pkg> --npm/],
    ["app.ts", /file translator was removed.*ply install <pkg> --npm/],
    ["data.txt", /file translator was removed.*--python.*--npm.*group:artifact --java/],
  ];
  for (const name of ["mycel", "ply"]) {
    for (const [file, want] of cases) {
      const r = spawnCli(path.join(path.dirname(CLI), name), ["translate", file], {
        cwd: f.root, encoding: "utf8", timeout: 10_000,
      });
      assert.equal(r.status, 2, r.stderr);
      assert.equal(r.stdout, "");
      assert.match(r.stderr, want, `${name} translate ${file}`);
    }
  }
  assert.doesNotMatch(f.ok("help"), /translate/);
});

test("open CLI defaults, trailing switches, preserved script args and one-time notes", (t) => {
  const f = fixture(t);
  f.script(`import fs
import env
import process
print(fs.readText(${lit(f.secret)}))
print(fs.writeText("output", "open"))
print(env.get("${stamp}"))
print(process.run(${lit(process.execPath)}, ["--version"]).isOk)
print(env.args())`);
  const first = f.call("main.myc", "--allow-all", "positional", "--", "--env=false");
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /synthetic secret[\s\S]*synthetic env[\s\S]*true[\s\S]*positional[\s\S]*--env=false/);
  // Owner 10 Dec: no tips. Neither the env tip nor the legacy --allow-* note is printed, even the first time.
  assert.doesNotMatch(first.stderr, /myc env new|flags are accepted|Tip:/);
  const second = f.call("main.myc", "--allow-all");
  assert.doesNotMatch(second.stderr, /myc env new|flags are accepted/);
  f.ok("env", "new", "trusted", "--opev");
  f.ok("env", "use", "trusted");
  assert.match(f.ok("main.myc"), /synthetic secret[\s\S]*synthetic env/);
  const narrowed = f.ok("main.myc", "--files=read", "--env=false", "--run=false", "-A");
  assert.match(narrowed, /synthetic secret/);
  assert.match(narrowed, /this opev blocks files access; remove --files=read/);
  assert.match(narrowed, /this opev blocks env access; remove --env=false/);
  assert.match(f.ok("main.myc", "--files=false"), /this opev blocks files access; remove --files=false/);
  assert.match(f.call("main.myc", "--network=yes").stderr, /E0702.*--network needs true or false/);
  f.script('import http\nprint(await http.get("https://example.com"))');
  assert.match(f.ok("main.myc", "--network=false"), /this opev blocks network access; remove --network=false/);
  f.script('import datetime --python\nprint("should not run")');
  assert.match(f.call("main.myc", "--bridges=false").stderr, /this opev blocks bridges access; remove --bridges=false/);
  assert.match(f.ok("explain", "E0704"), /consent/i);
});

test("ply consent is scoped to an environment and capability increases require approval again", (t) => {
  const f = fixture(t);
  const source = path.join(f.dir, "tool");
  fs.mkdirSync(path.join(source, "src"), { recursive: true });
  const manifest = (capabilities: object) => json(path.join(source, "ply.json"), { name: "tool", version: "1.0.0", capabilities });
  manifest({ compute: true });
  fs.writeFileSync(path.join(source, "src", "lib.myc"), 'pub fn value() -> Int => 73\n');
  f.script("import tool\nprint(tool.value())");
  f.ok("env", "new", "work", "--opev");
  f.ok("env", "use", "work");
  const denied = f.call("install", "tool@path:../tool");
  assert.equal(denied.status, 1, denied.stderr);
  assert.match(denied.stdout, /tool@1.0.0 declares capabilities: .*compute/);
  assert.match(denied.stderr, /E0704.*--yes/);
  assert.equal(load(path.join(f.root, "ply.json")).dependencies, undefined);
  const lock = path.join(f.root, "work", "ply.lock");
  assert.equal(fs.existsSync(lock), false);
  f.ok("install", "tool@path:../tool", "--yes");
  assert.deepEqual(load(lock).packages.tool.consent, { compute: true });
  assert.equal(f.ok("run"), "73");
  assert.equal(fs.existsSync(path.join(f.root, "ply_modules", "tool")), false);
  const saved = load(lock);
  const missing = structuredClone(saved);
  delete missing.packages.tool.consent;
  json(lock, missing);
  assert.match(f.call("run", "--allow-all").stderr, /this opev needs install consent for ply package "tool"; run ply install/);
  json(lock, saved);
  manifest({ compute: true, process: { run: ["sh"] } });
  const upgrade = f.call("update");
  assert.equal(upgrade.status, 1, upgrade.stderr);
  assert.match(upgrade.stdout, /"run":\["sh"\]/);
  assert.deepEqual(load(lock), saved);
  assert.equal(f.ok("run"), "73");
  f.ok("update", "--yes");
  assert.deepEqual(load(lock).packages.tool.consent.process, { run: ["sh"] });
  assert.equal(f.ok("run"), "73");
});

test("isv defaults, named file and environment grants, and legacy flags cannot widen it", { skip: macReason }, (t) => {
  const f = fixture(t);
  f.ok("env", "new", "closed", "--isv");
  f.ok("env", "use", "closed");
  fs.writeFileSync(path.join(f.root, "inside"), "project data");
  fs.symlinkSync(f.home, path.join(f.root, "outside"));
  f.script(`import fs
import env
import process
print(fs.readText("inside"))
print(fs.writeText("closed/scratch", "env data"))
print(fs.readText(${lit(f.secret)}))
print(fs.readText("outside/.ssh/fixture"))
print(fs.readText("../home/.ssh/fixture"))
print(fs.writeText("outside-file", "denied"))
print(fs.writeText("closed/env.json", "denied"))
print(env.get("${stamp}"))
print(process.run("sh", ["-c", "exit 0"]))
`);
  const out = f.ok("main.myc", "-A", "--files=true", "--env=true", "--run=true");
  assert.match(out, /project data/);
  assert.equal(fs.readFileSync(path.join(f.root, "closed", "scratch"), "utf8"), "env data");
  assert.equal((out.match(/this isv blocks files access/g) ?? []).length, 4, out);
  assert.match(out, /isv protects environment settings/);
  assert.match(out, new RegExp(`"env": \\["${stamp}"\\].*closed/env.json`));
  assert.match(out, /"run": \["sh"\].*closed\/env.json/);
  assert.equal(fs.existsSync(path.join(f.root, "outside-file")), false);
  f.config("closed", { read: [f.secret], write: [path.join(f.dir, "granted")], env: [stamp], run: ["/bin/echo"] });
  f.script(`import env\nimport fs\nimport process
print(fs.readText(${lit(f.secret)}))
print(fs.writeText(${lit(path.join(f.dir, "granted"))}, "granted write"))
print(env.get("${stamp}"))
print(process.run("/bin/echo", ["granted process"]))`);
  const granted = f.ok("run");
  assert.match(granted, /synthetic secret[\s\S]*synthetic env[\s\S]*granted process/);
  assert.equal(fs.readFileSync(path.join(f.dir, "granted"), "utf8"), "granted write");
  assert.match(f.ok("run", "--env=false", "--run=false", "--files=read"), /--files=read[\s\S]*--env=false[\s\S]*--run=false/);
  f.script('import datetime --python\nprint("denied")');
  const bridged = f.call("run", "--allow-pkg", "--bridges=true");
  assert.equal(bridged.status, 1, bridged.stderr);
  assert.match(bridged.stderr, /E0701.*"python": \["datetime"\].*env\.json/);
  f.script('import http\nprint(await http.get("https://example.com"))');
  assert.match(f.ok("main.myc", "--isv", "--network=false"), /--network=false/);
  assert.equal(fs.readdirSync(f.dir).filter((n) => n.startsWith("mycel-isv-")).length, 0);
});

test("isv HTTP refuses a DNS result containing any non-public address", async () => {
  const policy = { kind: "isv" as const, config: "work/env.json", disabled: {}, allow: {}, readOnly: false };
  const reply = await brokerHttp({ url: "http://test.example", method: "GET", headers: {} }, policy, new AbortController().signal,
    async (name) => {
      assert.equal(name, "test.example");
      return [{ address: "1.1.1.1", family: 4 }, { address: "127.0.0.1", family: 4 }];
    });
  assert.deepEqual(reply, { denied: 'E0701: this isv blocks network access; add "net": ["test.example"] under "allow" in work/env.json' });
});

test("isv HTTP checks public reachability, redirects and DNS before connection", { skip: macReason }, async (t) => {
  const f = fixture(t);
  const localName = "127.0.0.1.sslip.io";
  const srv = createServer((req, res) => {
    if (req.url === "/redirect") res.writeHead(302, { location: "http://169.254.169.254/" }).end();
    else res.end("named exception");
  });
  await new Promise<void>((resolve, reject) => srv.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(() => { srv.close(); });
  const port = (srv.address() as { port: number }).port;
  const targets = ["127.0.0.1", "192.168.10.1", "169.254.169.254", "[::ffff:127.0.0.1]", "[fc00::1]", "localhost"];
  const dnsResolved = await lookup(localName).then((r) => r.address === "127.0.0.1", () => false);
  if (dnsResolved) targets.push(localName);
  else t.diagnostic(`public DNS could not resolve ${localName}; the deterministic DNS probe runs separately`);
  f.script(`import http\n${targets.map((host) => `print(await http.get("http://${host}:${port}/"))`).join("\n")}`);
  const out = f.ok("main.myc", "--isv");
  assert.equal((out.match(/this isv blocks network access/g) ?? []).length, targets.length, out);
  for (const host of targets) assert.ok(out.includes(host.replace(/^\[|\]$/g, "").replace("::ffff:127.0.0.1", "::ffff:7f00:1")), out);
  f.ok("env", "new", "local", "--isv");
  f.ok("env", "use", "local");
  f.config("local", { net: [`127.0.0.1:${port}`] });
  f.script(`import http\nprint((await http.get("http://127.0.0.1:${port}/")).unwrap().body)
print(await http.get("http://127.0.0.1:${port}/redirect"))`);
  // The listener lives in the test process. A synchronous child launch would block its callbacks.
  const { spawn } = await import("node:child_process");
  const child = spawn(CLI, ["run"], { cwd: f.root, env: { ...process.env, HOME: f.home } });
  let stdout = "", stderr = "";
  child.stdout.setEncoding("utf8").on("data", (s) => { stdout += s; });
  child.stderr.setEncoding("utf8").on("data", (s) => { stderr += s; });
  assert.equal(await new Promise((r) => child.once("close", r)), 0, stderr);
  assert.match(stdout, /named exception[\s\S]*this isv blocks network access.*169\.254\.169\.254/);
  f.script('import http\nprint((await http.get("https://example.com")).unwrap().status)');
  const publicRun = f.call("main.myc", "--isv", "--isolated");
  if (/ETIMEDOUT|ENOTFOUND|UND_ERR_CONNECT_TIMEOUT|EAI_AGAIN/.test(publicRun.stderr)) {
    t.diagnostic(`public HTTPS unavailable in the test environment: ${publicRun.stderr.split("\n")[0]}`);
  } else assert.equal(publicRun.stdout.trim(), "200", publicRun.stderr);
});

test("Seatbelt still denies raw OS operations when the Mycel host checks are bypassed", { skip: macReason }, async (t) => {
  const f = fixture(t);
  const env = initializeEnvironment(fs.mkdtempSync(path.join(f.dir, "isv-")), "isv", "test");
  const probe = path.join(f.root, "raw.cjs");
  fs.symlinkSync(f.home, path.join(f.root, "link"));
  fs.writeFileSync(probe, `
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const { spawnSync } = require("node:child_process");
const blocked = (f) => assert.throws(f, { code: /^(EACCES|EPERM)$/ });
const [secret, outside, own, config] = process.argv.slice(2);
blocked(() => fs.readFileSync(secret));
blocked(() => fs.readFileSync("link/.ssh/fixture"));
blocked(() => fs.readFileSync("../home/.ssh/fixture"));
blocked(() => fs.writeFileSync(outside, "escaped"));
blocked(() => fs.writeFileSync(config, "altered policy"));
assert.equal(process.env.${stamp}, undefined);
for (const program of ["/bin/sh", "/usr/bin/python3", "/usr/bin/pbpaste"]) {
  assert.match(spawnSync(program, ["-c", "print(1)"], { encoding: "utf8" }).error?.code ?? "", /^(EACCES|EPERM)$/);
}
fs.writeFileSync(own, "sandbox can write here");
function dial(host) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port: 80 });
    sock.setTimeout(2000, () => { sock.destroy(); reject(new Error("connection hung " + host)); });
    sock.once("connect", () => { sock.destroy(); reject(new Error("connected to " + host)); });
    sock.once("error", (e) => { assert.match(e.code, /^(EACCES|EPERM)$/); resolve(); });
  });
}
(async () => {
  await Promise.all(["127.0.0.1", "169.254.169.254", "192.168.0.1", "1.1.1.1"].map(dial));
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.on("error", (err) => { assert.match(err.code, /^(EACCES|EPERM)$/); resolve(); });
    server.listen(0, "127.0.0.1", () => { server.close(); reject(new Error("listener opened")); });
  });
})().catch((e) => { console.error(e); process.exitCode = 1; });
`);
  const marker = path.join(env.dir, "passed");
  const saved = process.env[stamp];
  process.env[stamp] = "parent secret";
  try {
    const code = await startIsv({ root: f.root, cwd: f.root, env, policy: makeRunPolicy(new Map(), env), argv: [] },
      { script: probe, args: [f.secret, path.join(f.dir, "escaped"), marker, path.join(env.dir, "env.json")] });
    assert.equal(code, 0);
  } finally {
    if (saved === undefined) delete process.env[stamp]; else process.env[stamp] = saved;
  }
  assert.equal(fs.readFileSync(marker, "utf8"), "sandbox can write here");
  assert.equal(fs.existsSync(path.join(f.dir, "escaped")), false);
});

test("Windows refuses isv execution clearly", { skip: process.platform !== "win32" }, (t) => {
  const f = fixture(t);
  f.script('print("must not run")');
  const r = f.call("main.myc", "--isv");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /E0703.*Windows.*AppContainer/);
  assert.equal(r.stdout, "");
});

test("V1 s21: bare misspelled run flags fail instead of running plain", (t) => {
  const f = fixture(t);
  f.script('import env\nprint("ran", env.args())');
  for (const [typo, expected] of [["isvv", "isv"], ["opevv", "opev"], ["isolatd", "isolated"]]) {
    const r = f.call("run", "main.myc", `--${typo}`);
    assert.equal(r.status, 2, r.stderr + r.stdout);
    assert.equal(r.stdout, "");
    assert.ok(r.stderr.includes(`did you mean --${expected}?`), r.stderr);
  }
  assert.equal(f.call("run", "main.myc", "--json").status, 0);
});
