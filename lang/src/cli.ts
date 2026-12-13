import { runtimeSpecifier, withinPath } from "./paths";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import { run, runIsolated, check, compile, execute, toBundle, fromBundle, Bundle, RunOptions, RunResult } from "./host";
import { renderDiagnostics } from "./modules";
import { CompileError, DiagnosticJson, closest, formatDiagnostic, matchesFix } from "./diag";
import { isSrc, stripExt } from "./exts";
import { parsePkgArgs, INSTALL_HELP, FOREIGN_HINT, runtimeLabel, PkgRequest } from "./pkgflags";
import { HABITS_HELP } from "./habitsdoc";
import { readForeign } from "./foreign";
import { foreignWhy, javaInstall, javaRemove, javaRestore, npmInstall, npmRemove, npmRestore, pythonInstall, pythonRemove, pythonRestore, consentForeignLock } from "./foreignpkg";
import { explain, explainList, explainUnknown, explainHint } from "./explain";
import { format } from "./fmt";
import { migrateSource } from "./migrate";
import { Capabilities } from "./stdlib";
import { PlyError, Project, addDependency, coversCapabilities, findProject, initProject, install, installedPackages, integrity, listFilesRec, publish, readLock, readManifest, removeDependency, verifyLock, writeManifest } from "./project";
import { startRepl } from "./repl";
import { displayDir, ensureGlobal, globalDir, globalPackages } from "./globalstore";
import { documentModule } from "./doc";
import { applyCorrections, Count } from "./corrections";
import { Confirmer, Prompter, terminalPrompter } from "./confirm";

import * as os from "node:os";
import { spawnSync } from "node:child_process";
import { activeEnvironment, capabilitiesForRun, Environment, envCache, environmentCommand, initializeEnvironment, makeRunPolicy, requestedKind, RunPolicy, scopeRoot, switches } from "./environments";
import { checkIsvCreation, ISV_ENTRY, receiveIsv, SandboxRun, startIsv } from "./isv";
import type { HttpTransport } from "./isv-http";

// The C backend lives in native/ next to the sources. The standalone downloads do not bundle it (needs clang and the runtime
// C files), so a missing module is a plain explanation, not a "Missing bundled module" stack trace.
function nativeCompiler(): { build(file: string, out: string, opts: { roots?: any }): void } {
  const file = path.resolve(__dirname, "..", "..", "native", "compiler.cjs");
  try { return require(file); }
  catch (e: any) {
    if (/Missing bundled module|Cannot find module/.test(String(e?.message)) && !fs.existsSync(file))
      throw new PlyError("the native build (--native) is experimental and is not part of the standalone downloads yet; run Mycel from the source repository (https://github.com/drkfade/mycel) with clang installed to use it");
    throw e;
  }
}

export const VERSION = "0.4.1-alpha";

const WELCOME = `Welcome to Mycel ${VERSION} — a friendly language for your first program and your hundredth.

  Try your first program:
    1. make a file called hello.myc containing one line:    print("hi")
    2. run it:                                              mycel run hello.myc   (or: myc hello.myc)

  Or start a whole project:   mycel new my_project
  Play with it live:          mycel repl
  Everything else:            mycel help
`;

const HELP = `mycel ${VERSION} — a friendly, typed language (files: .myc, and .olx keeps working)

usage: mycel <command> [options]      (short alias: myc; packages: ply install --py requests — see \`ply help install\`)

  run [file] [flags] [-- args]   compile and run a file (or: myc file.myc)
  env new <name> --isv|--opev    create a project environment
  env use <name>|off|list|info  select, disable, list or inspect environments
  web [file|project]     serve a browser UI on 127.0.0.1 (no browser is opened)
  check [file]           type-check without running (--json for machine-readable output)
  fix <file> [--write]   preview exact diagnostic fixes as a diff (use --write to save)
  test [filter]          run every  test "name" { ... }  block (project: src/ and tests/)
  build [file]           type-check and write build/<name>.js (runs with: node build/<name>.js)
  migrate [paths]        rewrite old "$\\{x}" strings to f"{x}" (same as fmt --fix, without reformatting)
  fmt [files] [--check] [--fix]  format source files in place (--fix rewrites old "$\\{x}" strings to f"{x}")
  repl                   interactive session
  new <name>             create a project   (init does the same)
  lsp                    language server for editors (stdio)
  explain [code]         a longer explanation of an error code, with an example (no code: list them all)
  doc [files]            Markdown reference of the pub declarations (## comments); --out=<dir> writes files
  emit <file>            print the generated JavaScript
  help habits            habits from Python, JS/TS, Java, Go, Rust, Swift and the Mycel spelling

packages (ply = the package manager; same CLI):
  ply install <pkg>      add a package after permission review (--yes for non-interactive use)   (ply install --py requests for another language: \`ply help install\`)
  ply install            install everything in ply.json (writes ply.lock)
  ply remove|update|why  remove / re-resolve / explain a dependency (same flags as install)
  ply list               show installed packages (uninstall = remove, upgrade = update)
  outside a project, ply installs for your user (~/.mycel/global) like pip; --global (-g) forces that
  ply publish            publish this package to the local registry

Run mycel help run for run flags and permission switches.
`;

const RUN_HELP = `Usage: mycel run [file] [flags] [-- args]  (or: myc file.myc)

Plain runs and opev enable every capability. Use them for code you trust.

  --isv                    use a disposable OS sandbox with project reads and public HTTP(S)
  --opev                   use a disposable open environment
  --network=false          disable requests and HTTP listeners
  --files=false            disable file reads and writes in the program
  --files=read             keep permitted file reads and disable writes
  --run=false              disable subprocesses
  --env=false              disable environment variable reads
  --bridges=false          disable Python, npm and Java bridges
  --control=false          disable desktop controls, screen and clipboard
  --max-steps=<n>          limit execution steps
  --max-seconds=<n>        limit execution time
  --max-output=<bytes>     limit output
  --max-string=<chars>     limit string length
  --isolated               run in a worker with a hard heap cap
  --max-memory-mb=<n>      set the worker heap cap
  --json                   print errors as JSON

Corrections (applied in memory, shown one line each before the program runs; short forms in brackets):
  --apply-correction                apply only the first suggested correction   (-ac)
  --apply-correction-save           apply only the first, run, then save it     (-acs)
  --apply-all-corrections           apply every suggested correction            (-aac)
  --apply-all-corrections-save      apply all, run, then save the file; declined ones are never saved   (-aacs)
  --dangerously-skip-confirmation   answer yes to every confirmation menu and print a warning   (-dsc)
  A risky correction (changes behaviour, has 2+ candidates, deletes code) asks first: Apply "..."? [y/N].
  With no terminal (CI, a pipe) a risky correction is not applied, it is listed and the exit code is 3.
  \`mycel explain corrections\` has the full table.

Without --isv or --opev, the active project environment applies.
Old --allow-* flags are still accepted. Only env.json grants extra isv access.
Put run flags after the file. Put dashed program arguments after --.
`;

interface Parsed { cmd: string; pos: string[]; flags: Map<string, string | true>; rest: string[] }
const runFlags = new Set<string>([
  ...switches, "native", "isv", "opev", "isolated", "json", "max-memory-mb", "max-steps", "max-seconds", "max-output", "max-string",
  "allow-all", "allow-read", "allow-write", "allow-net", "allow-listen", "allow-run",
  "apply-correction", "apply-correction-save", "apply-all-corrections", "apply-all-corrections-save", "dangerously-skip-confirmation",
  "allow-env", "allow-pkg", "allow-java", "allow-control", "allow-screen", "allow-clipboard",
]);

/** Short forms of the correction flags (the course teaches the full forms first). */
const SHORT_FLAGS: Record<string, string> = {
  "-ac": "apply-correction", "-acs": "apply-correction-save", "-aac": "apply-all-corrections", "-aacs": "apply-all-corrections-save", "-dsc": "dangerously-skip-confirmation",
};

function parseArgs(argv: string[]): Parsed {
  const flags = new Map<string, string | true>();
  const pos: string[] = [];
  let rest: string[] = [];
  const cmd = argv[0] ?? "";
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") { rest = argv.slice(i + 1); break; }
    if (a === "-A") flags.set("allow-all", true);
    else if (SHORT_FLAGS[a]) flags.set(SHORT_FLAGS[a], true);
    else if (a === "-o" && i + 1 < argv.length) flags.set("out", argv[++i]);
    else if (a.startsWith("--")) { const eq = a.indexOf("="); if (eq > 0) flags.set(a.slice(2, eq), a.slice(eq + 1)); else flags.set(a.slice(2), true); }
    else pos.push(a);
  }
  return { cmd, pos, flags, rest };
}

function capsFromFlags(f: Map<string, string | true>, project?: Project): Capabilities {
  const list = (v: string | true | undefined) => (typeof v === "string" ? v.split(",").filter(Boolean) : undefined);
  const caps: Capabilities = {};
  if (f.has("allow-all")) return { fs: { read: true, write: true }, net: { hosts: true, listen: true }, process: { run: true }, env: { read: true }, packages: { python: true, npm: true, java: true }, java: true, control: true, screen: true, clipboard: true };
  if (f.has("allow-read")) caps.fs = { ...(caps.fs ?? {}), read: list(f.get("allow-read")) ?? [process.cwd()] };
  if (f.has("allow-write")) caps.fs = { ...(caps.fs ?? {}), write: list(f.get("allow-write")) ?? [process.cwd()] };
  if (f.has("allow-net")) caps.net = { ...(caps.net ?? {}), hosts: list(f.get("allow-net")) ?? true };
  if (f.has("allow-listen")) caps.net = { ...(caps.net ?? {}), listen: true };
  if (f.has("allow-run")) caps.process = { run: list(f.get("allow-run")) ?? true };
  if (f.has("allow-env")) caps.env = { read: list(f.get("allow-env")) ?? true };
  // Python/npm/Java packages by install name (a granted package runs with your account's full power: foreign.ts)
  if (f.has("allow-pkg")) { const l = list(f.get("allow-pkg")); caps.packages = { python: l ?? true, npm: l ?? true, java: l ?? true }; }
  if (f.has("allow-java")) caps.java = true;
  if (f.has("allow-control")) caps.control = true;
  if (f.has("allow-screen")) caps.screen = true;
  if (f.has("allow-clipboard")) caps.clipboard = true;
  if (Object.keys(caps).length === 0 && project?.manifest.capabilities) return resolveManifestCaps(project);
  return caps;
}
/** Relative paths in ply.json capabilities are relative to the project root. */
function resolveManifestCaps(p: Project): Capabilities {
  const c = JSON.parse(JSON.stringify(p.manifest.capabilities ?? {})) as Capabilities;
  const abs = (xs?: string[] | true) => xs === true ? true : xs?.map((x) => path.resolve(p.root, x));
  if (c.fs) { c.fs.read = abs(c.fs.read); c.fs.write = abs(c.fs.write); }
  return c;
}

function limitsFromFlags(f: Map<string, string | true>) {
  const num = (k: string) => { const v = f.get(k); if (typeof v !== "string") return undefined; const n = Number(v); if (!(n > 0)) throw new PlyError(`--${k} needs a positive number (got ${v})`); return n; };
  const secs = num("max-seconds");
  return { maxSteps: num("max-steps") ?? Infinity, maxMillis: secs ? secs * 1000 : Infinity, maxOutputBytes: num("max-output") ?? Infinity, ...(num("max-string") ? { maxStringLength: num("max-string") } : {}) };
}

interface Target { file: string; text: string; opts: Pick<RunOptions, "file" | "roots" | "packages" | "globalPackages" | "globalDenials" | "entryName" | "foreign" | "codeRoots" | "packageDenials" | "legacyWords" | "inclusiveRanges">; project?: Project }
function target(file: string | undefined, env?: Environment, policy?: RunPolicy, root?: string): Target {
  const project = findProject(file ? path.dirname(path.resolve(file)) : process.cwd());
  const f = file ? path.resolve(file) : project?.main;
  if (!f) throw new PlyError("no file given and no ply.json found here — run `mycel run <file.myc>` or `ply init <name>`");
  if (!fs.existsSync(f)) throw new PlyError(`${file ?? f}: no such file`);
  const codeRoots = policy?.kind === "isv" ? [root!, env!.dir] : undefined;
  if (codeRoots) {
    const real = safeRealpath(f);
    if (!real || !codeRoots.some((r) => withinPath(r, real)))
      throw new PlyError(`E0701: this isv blocks running source outside its project and environment: ${f}`);
  }
  const rel = path.relative(process.cwd(), f);
  const roots = project ? [project.srcDir, path.join(project.root, "tests"), path.dirname(f)] : [path.dirname(f)];
  let entryName = "main";
  if (project) {
    const r = path.relative(project.srcDir, f);
    if (withinPath(project.srcDir, f) && isSrc(r)) entryName = stripExt(r).split(path.sep).join(".");
    else entryName = "main_entry";
  }
  const store = env?.dir ?? project?.root;
  const packages = env ? installedPackages(env.dir) : project?.packages;
  const foreign = readForeign(store ?? path.dirname(f), !store);
  if (env) foreign.cacheDir = path.join(envCache(env.dir), "bindings");
  foreign.policy = policy;
  // M8: user-global packages resolve after the project/env (modules.ts); an isv stays isolated from them.
  const gdir = globalDir();
  const globals = policy?.kind === "isv" ? {} : globalPackages(gdir);
  const global = Object.keys(globals).length ? { globalPackages: globals,
    ...(policy ? { globalDenials: packageDenials(gdir, globals, policy, codeRoots) } : {}) } : {};
  return { file: f, text: fs.readFileSync(f, "utf8"), project,
    opts: { file: rel.startsWith("..") ? f : rel, roots, packages, ...global, entryName, foreign, codeRoots,
      legacyWords: project?.manifest.legacyWords,
      inclusiveRanges: project?.manifest.ranges === "inclusive",
      packageDenials: policy && store ? packageDenials(store, packages ?? {}, policy, codeRoots) : undefined } };
}

function safeRealpath(file: string): string | undefined {
  try { return fs.realpathSync(file); } catch { return undefined; }
}

function packageDenials(store: string, packages: Record<string, string>, policy: RunPolicy, codeRoots?: string[]): Record<string, string> {
  const lock = readLock(store);
  const denials: [string, string][] = [];
  for (const [name, dir] of Object.entries(packages)) {
    const entry = lock.packages?.[name];
    const message = `E0704: this ${policy.kind === "plain" ? "plain run" : policy.kind} needs install consent for ply package "${name}"; run ply install (add --yes when non-interactive)`;
    try {
      const real = codeRoots && fs.realpathSync(dir);
      if (real && !codeRoots!.some((root) => withinPath(root, real))) {
        denials.push([name, `E0701: this isv blocks importing ply package "${name}" outside its project and environment; install it with ply install --yes`]);
        continue;
      }
      const manifest = readManifest(dir);
      if (!entry?.consent || !coversCapabilities(entry.consent, manifest.capabilities ?? {}) || entry.integrity !== integrity(dir))
        denials.push([name, message]);
    } catch { denials.push([name, message]); }
  }
  return Object.fromEntries(denials);
}

/** `-ac` first only, `-acs` first and save, `-aac` all, `-aacs` all and save; the strongest one given wins. */
function correctionMode(f: Map<string, string | true>): { count: Count; save: boolean } | undefined {
  if (f.has("apply-all-corrections-save")) return { count: "all", save: true };
  if (f.has("apply-all-corrections")) return { count: "all", save: false };
  if (f.has("apply-correction-save")) return { count: "first", save: true };
  if (f.has("apply-correction")) return { count: "first", save: false };
  return undefined;
}

/** After compiler errors: one line naming `mycel explain <code>` (Rust's "try rustc --explain"). */
/** The retired `translate` command. Name the package runtime that matches the file's language, so the
 *  person copies a command that works. Java packages are Maven `group:artifact` names, not a file's class names. */
function translatorRetiredMessage(file: string): string {
  const head = "The file translator was removed.";
  const ext = path.extname(file).toLowerCase();
  if (ext === ".java") return `${head} Use Maven packages instead: \`ply install group:artifact --java\` (e.g. \`ply install com.google.code.gson:gson --java\`).`;
  if ([".js", ".mjs", ".cjs", ".ts"].includes(ext)) return `${head} Use npm packages instead: \`ply install <pkg> --npm\` (e.g. \`ply install lodash --npm\`).`;
  if (ext === ".py") return `${head} Use Python packages directly with \`ply install <pkg> --python\`.`;
  return `${head} Use \`ply install <pkg> --python\`, \`--npm\` or \`group:artifact --java\` for the package's language.`;
}

function printHint(ds: { code: string; severity: string }[]) {
  // Owner 10 Dec: tips are annoying. The "help: mycel explain <code>" footer shows only with MYCEL_HINTS=1.
  if (process.env.MYCEL_HINTS !== "1") return;
  const h = explainHint(ds.filter((d) => d.severity === "error").map((d) => d.code));
  if (h) console.error("\n" + h);
}

function printFailure(r: RunResult, json: boolean) {
  if (json && r.diagnostics.length) { console.error(JSON.stringify(r.diagnostics, null, 2)); return; }
  if (r.error) console.error(r.error.human);
  if (r.error?.kind === "compile") printHint(r.diagnostics);
  for (const t of r.taskErrors) console.error("unobserved task error:\n" + t);
}

/** input(): a blocking read of one line from stdin (fd 0), so a beginner's program needs no async/await. */
let stdinRest = "";
function inputSync(): string | null {
  const buf = Buffer.alloc(4096);
  for (;;) {
    const nl = stdinRest.indexOf("\n");
    if (nl >= 0) { const line = stdinRest.slice(0, nl).replace(/\r$/, ""); stdinRest = stdinRest.slice(nl + 1); return line; }
    let n = 0;
    try { n = fs.readSync(0, buf, 0, buf.length, null); }
    catch (e: any) { if (e.code === "EAGAIN") { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); continue; } if (e.code === "EOF") n = 0; else throw e; }
    if (n === 0) { if (!stdinRest) return null; const last = stdinRest; stdinRest = ""; return last; }
    stdinRest += buf.toString("utf8", 0, n);
  }
}
const stdinReader = () => {
  let rl: readline.Interface | undefined;
  const queue: (string | null)[] = [];
  const waiters: ((v: string | null) => void)[] = [];
  return {
    readLine(): Promise<string | null> {
      if (!rl) {
        rl = readline.createInterface({ input: process.stdin });
        rl.on("line", (l) => { const w = waiters.shift(); if (w) w(l); else queue.push(l); });
        rl.on("close", () => { for (const w of waiters.splice(0)) w(null); queue.push(null); });
      }
      if (queue.length) return Promise.resolve(queue.shift()!);
      return new Promise((res) => waiters.push(res));
    },
    close() { rl?.close(); },
  };
};

// A packaged host may omit the source SDK used by JavaScript exports.
export async function main(argv: string[], options: { buildRuntime?: string | null; prompter?: Prompter } = {}, sandbox?: { run: SandboxRun; http: HttpTransport }): Promise<number> {
  // `mycel hello.myc [args]` runs the file, like `python hello.py` (no `run` needed)
  if (argv[0] && isSrc(argv[0])) {
    const tail = argv.slice(1);
    const split = tail.indexOf("--");
    const before = split < 0 ? tail : tail.slice(0, split);
    const isFlag = (v: string) => v === "-A" || !!SHORT_FLAGS[v] || (v.startsWith("--") && (v.includes("=") || runFlags.has(v.slice(2))));
    const args = before.filter((v) => !isFlag(v)).concat(split < 0 ? [] : tail.slice(split + 1));
    argv = ["run", argv[0], ...before.filter(isFlag), "--", ...args];
  }
  const a = parseArgs(argv);
  const json = a.flags.has("json");
  try {
    if (a.cmd === ISV_ENTRY && argv.length === 1)
      return await receiveIsv((run, http) => main(run.argv, options, { run, http }));
    switch (a.cmd) {
      case "env": return environmentCommand(a.pos[0], a.pos[1], a.flags, VERSION, checkIsvCreation);
      case "": console.log(WELCOME); return 0;
      case "help": case "--help": case "-h":
        if (a.pos[0] === "run") { console.log(RUN_HELP); return 0; }
        if (a.pos[0] === "install") { console.log(INSTALL_HELP); return 0; }
        if (a.pos[0] === "habits") { console.log(HABITS_HELP); return 0; }
        console.log(options.buildRuntime === null ? HELP.replace(/^  build .*\n/m, "") : HELP); return 0;
      case "--version": case "-v": case "version": console.log(`mycel ${VERSION}`); return 0;
      case "web": {
        const { serveUi } = await import("./ui/server");
        const server = await serveUi(a.pos[0] ?? ".");
        const address = server.address();
        if (address && typeof address !== "string") console.log(`Mycel web: http://127.0.0.1:${address.port}/`);
        return 0;
      }
      case "run": {
        const end = argv.indexOf("--");
        for (const arg of argv.slice(1, end < 0 ? undefined : end)) {
          // Bare misspellings (--isvv, --evn) matter too: ignoring one silently runs plain with every capability on.
          if (!arg.startsWith("--")) continue;
          const eq = arg.indexOf("=") < 0 ? arg.length : arg.indexOf("=");
          if (runFlags.has(arg.slice(2, eq))) continue;
          const near = closest(arg.slice(2, eq), runFlags);
          console.error(`mycel: unknown run flag ${arg.slice(0, eq)}${near ? ` (did you mean --${near}${arg.slice(eq)}?)` : ""}. Pass program arguments after --.`);
          return 2;
        }
        const root = sandbox?.run.root ?? scopeRoot(a.pos[0]);
        let selected = sandbox?.run.env;
        let disposable: string | undefined;
        try {
          if (!sandbox) {
            const kind = requestedKind(a.flags);
            if (kind) {
              disposable = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `mycel-${kind}-`)));
              selected = initializeEnvironment(disposable, kind, VERSION);
            } else selected = activeEnvironment(root);
          }
          const policy = sandbox?.run.policy ?? makeRunPolicy(a.flags, selected);
          if (!sandbox) {
            // Owner 10 Dec: no tips. The env tip and the legacy --allow-* note are gone; old flags stay accepted silently.
            if (selected?.kind === "isv" && correctionMode(a.flags)) throw new PlyError("corrections (-ac, -aac, -aacs) rewrite source, which an isv run may not do; use a plain or opev run");
            if (selected?.kind === "isv")
              return await startIsv({ root, cwd: fs.realpathSync(process.cwd()), env: selected, policy, argv: ["run", ...(a.pos[0] ? [path.resolve(a.pos[0])] : []), ...[...a.flags].map(([key, val]) => "--" + key + (val === true ? "" : "=" + val)), "--", ...a.rest] });
          }
          const t = target(a.pos[0], selected, policy, root);
          const corrections = correctionMode(a.flags);
          let saveCorrected: (() => void) | undefined;
          if (corrections) {
            if (a.flags.has("native")) throw new PlyError("corrections (-ac, -aac, -aacs) need the JavaScript run; leave out --native");
            const confirm = new Confirmer(options.prompter ?? terminalPrompter(), a.flags.has("dangerously-skip-confirmation"));
            confirm.warnIfSkipping();
            const cr = await applyCorrections({ text: t.text, file: t.opts.file!, count: corrections.count, confirm, say: (l) => console.error(l),
              check: (text) => check({ source: text, ...t.opts }).diagnostics });
            if (!cr.applied.length && !cr.declined.length && !cr.refused.length) console.error("no corrections to apply");
            if (cr.refused.length) {
              console.error(`${cr.refused.length} risky correction(s) were NOT applied (no terminal to ask; add -dsc to apply without asking):`);
              for (const c of cr.refused) console.error(`  line ${c.line}: ${c.from.replace(/\s+/g, " ").trim()} -> ${c.to.replace(/\s+/g, " ").trim()} (${c.label}, risky)`);
              console.error("nothing was run");
              return 3;
            }
            if (cr.text !== t.text) {
              const original = t.text;
              t.text = cr.text;
              if (corrections.save) saveCorrected = () => { writeFixedFile(t.file, original, cr.text); console.error(`saved ${t.opts.file} (${cr.applied.length} correction(s))`); };
            }
          }
          try {
          if (a.flags.has("native")) {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mycel-run-native-"));
            try {
              const exe = path.join(tmpDir, "app");
              nativeCompiler().build(t.file, exe, { roots: t.opts.roots });
              const res = spawnSync(exe, a.rest, { stdio: "inherit" });
              if (res.error) throw res.error;
              return res.status ?? 1;
            } finally {
              fs.rmSync(tmpDir, { recursive: true, force: true });
            }
          }
          const capabilities = capabilitiesForRun(root, policy, selected);
          const permissionOptions = { capabilities, policy, httpTransport: sandbox?.http };
          if (a.flags.has("isolated") || a.flags.has("max-memory-mb")) {
            // worker thread with a hard heap cap and a wall-clock kill that also stops native code (no stdin in this mode)
            const mem = Number(a.flags.get("max-memory-mb") ?? 512);
            const r = await runIsolated({ source: t.text, ...t.opts, ...permissionOptions, limits: limitsFromFlags(a.flags), onOutput: (s) => process.stdout.write(s), args: a.rest, maxMemoryMb: mem });
            if (!r.ok) printFailure(r, json);
            return r.ok ? 0 : 1;
          }
          const stdin = stdinReader();
          // if the event loop empties while the program is still awaiting, nothing can ever wake it: that is a deadlock, not success
          const deadlock = () => {
            console.error("error: deadlock — the program is waiting for something that can never happen (e.g. receiving from a channel nobody sends to)");
            if (disposable) fs.rmSync(disposable, { recursive: true, force: true });
            process.exit(1);
          };
          process.once("beforeExit", deadlock);
          // std.ui has no desktop renderer in the CLI (no AppKit/Win32 backend yet): say so once instead of exiting 0 with nothing on screen
          let uiNoted = false;
          const onUi = (msg: any) => { if (uiNoted || msg?.type !== "ui:render") return; uiNoted = true; console.error(`note: this program opened a std.ui window (${JSON.stringify(String(msg.root?.title ?? ""))}); the mycel CLI has no desktop window renderer yet on ${process.platform}, so nothing is shown. Use mycel web <file> for a browser UI, or the playground: https://ol1x.xyz/mycel/play/`); };
          let r: RunResult;
          try {
            r = await run({ source: t.text, ...t.opts, ...permissionOptions, limits: limitsFromFlags(a.flags), onOutput: (s) => process.stdout.write(s), args: a.rest, stdin, inputSync, onUi });
          } finally {
            process.off("beforeExit", deadlock);
            stdin.close();
          }
          if (!r.ok) printFailure(r, json);
          else for (const w of r.taskErrors) console.error("unobserved task error:\n" + w);
          return r.ok ? 0 : 1;
          } finally { saveCorrected?.(); }
        } finally { if (disposable) fs.rmSync(disposable, { recursive: true, force: true }); }
      }
      case "check": {
        if (!a.pos[0]) {
          const project = findProject(process.cwd());
          if (project && !fs.existsSync(project.main)) return checkProject(project, json);
        }
        const t = target(a.pos[0]);
        const c = check({ source: t.text, ...t.opts });
        if (json) console.log(JSON.stringify(c.diagnostics, null, 2));
        else if (c.text) console.error(c.text);
        else console.log("no problems found");
        if (!json && !c.ok) printHint(c.diagnostics);
        return c.ok ? 0 : 1;
      }
      case "fix": return doFix(a);
      case "emit": {
        const t = target(a.pos[0]);
        const c = compile({ source: t.text, ...t.opts });
        if (!c.code) { console.error(renderDiagnostics(c.program.diagnostics)); return 1; }
        console.log(a.flags.has("all") ? c.code : c.code.slice(c.code.indexOf(`$M[${JSON.stringify(c.entry)}]`)));
        return 0;
      }
      case "build": {
        if (a.flags.has("native")) {
          const t = target(a.pos[0]);
          const oi = argv.indexOf("-o");
          const flagOut = oi >= 0 ? argv[oi + 1] : a.flags.get("out");
          let out: string;
          if (typeof flagOut === "string" && !flagOut.startsWith("-")) {
            out = flagOut;
          } else if (oi >= 0 || a.flags.has("out")) {
            throw new PlyError("native build needs -o <output>");
          } else {
            const name = t.project?.manifest.name ?? path.basename(stripExt(t.file));
            const outDir = path.join(t.project?.root ?? path.dirname(t.file), "build");
            fs.mkdirSync(outDir, { recursive: true });
            out = path.join(outDir, name);
          }
          nativeCompiler().build(t.file, out, { roots: t.opts.roots });
          console.log(`built ${out}`); return 0;
        }
        if (options.buildRuntime === null) throw new PlyError("JavaScript export requires the source SDK and Node; this standalone alpha supports `mycel run <file.myc>`.");
        const t = target(a.pos[0]);
        const c = compile({ source: t.text, ...t.opts });
        if (!c.code) { console.error(renderDiagnostics(c.program.diagnostics)); return 1; }
        const warnings = c.program.diagnostics.filter((d) => d.severity === "warning");
        if (warnings.length) console.error(renderDiagnostics(warnings));
        const name = t.project?.manifest.name ?? path.basename(stripExt(t.file));
        const outDir = path.join(t.project?.root ?? path.dirname(t.file), "build");
        fs.mkdirSync(outDir, { recursive: true });
        const out = path.join(outDir, `${name}.js`);
        const host = runtimeSpecifier(outDir, options.buildRuntime ?? path.resolve(__dirname, "host.js"));
        fs.writeFileSync(out, `#!/usr/bin/env node\n// Built by mycel ${VERSION}. Needs the Mycel runtime at ${host} (relative to this file).\nconst { runBundle } = require(${JSON.stringify(host)});\nrunBundle(${JSON.stringify(toBundle(c))}, process.argv.slice(2));\n`);
        fs.chmodSync(out, 0o755);
        console.log(`built ${path.relative(process.cwd(), out)}`);
        return 0;
      }
      case "explain": {
        if (!a.pos[0]) { console.log(explainList()); return 0; }
        const text = explain(a.pos[0]);
        if (!text) { console.error(explainUnknown(a.pos[0])); return 1; }
        console.log(text);
        return 0;
      }
      case "lsp": {
        // Editor language server (lsp/server.js, stdio JSON-RPC). It exits itself on `exit`/stdin end, so never resolve:
        // main()'s process.exit would otherwise kill it as soon as it starts.
        return new Promise<number>(() => { require(path.join(__dirname, "..", "..", "lsp", "server.js")).serve(process.stdin); });
      }
      case "doc": {
        const project = findProject(process.cwd());
        let files = a.pos.map((p) => path.resolve(p));
        if (!files.length) {
          if (!project) throw new PlyError("no files given and no ply.json found");
          files = listFilesRec(project.srcDir).filter(isSrc).map((f) => path.join(project.srcDir, f));
        }
        const outDir = typeof a.flags.get("out") === "string" ? path.resolve(a.flags.get("out") as string) : undefined;
        if (outDir) fs.mkdirSync(outDir, { recursive: true });
        for (const f of files) {
          const rel = project ? path.relative(project.srcDir, f) : path.basename(f);
          const name = stripExt(rel).split(path.sep).join(".");
          const md = documentModule(fs.readFileSync(f, "utf8"), name, path.relative(process.cwd(), f), a.flags.has("all"));
          if (outDir) fs.writeFileSync(path.join(outDir, name + ".md"), md); else process.stdout.write(md + "\n");
        }
        return 0;
      }
      case "test": return await runTests(a);
      case "fmt": return doFmt(a);
      case "migrate": {
        // Rewrites old "$\\{x}" strings to f"{x}" in place (files or directories, .olx and .myc).
        let n = 0;
        const visit = (f: string) => {
          if (fs.statSync(f).isDirectory()) { for (const e of fs.readdirSync(f)) if (e !== "node_modules" && !e.startsWith(".")) visit(path.join(f, e)); return; }
          if (!/\.(olx|myc)$/.test(f)) return;
          const t = fs.readFileSync(f, "utf8"), o = migrateSource(t);
          if (o !== t) { fs.writeFileSync(f, o); n++; console.log(`migrated ${path.relative(process.cwd(), f)}`); }
        };
        for (const p of a.pos.length ? a.pos : ["."]) visit(path.resolve(p));
        console.log(`${n} file(s) migrated`);
        return 0;
      }
      case "repl": return await startRepl({ capabilities: capsFromFlags(a.flags) });
      case "new": case "init": {
        if (!a.pos[0]) throw new PlyError("usage: mycel new <name>");
        const dir = path.resolve(a.pos[0]);
        initProject(dir, path.basename(dir));
        console.log(`created ${a.pos[0]}/ — try:\n  cd ${a.pos[0]} && mycel run && mycel test`);
        return 0;
      }
      case "add": case "install": case "remove": case "update": case "why":
      case "uninstall": case "upgrade": case "list": return await pkgCommand(a.cmd, argv.slice(1));
      case "translate":
        console.error(translatorRetiredMessage(a.pos[0] ?? ""));
        return 2;
      case "publish": {
        const root = findProject(process.cwd())?.root;
        if (!root) throw new PlyError("no ply.json found: run this inside a project");
        const project = findProject(process.cwd())!;
        if (checkProject(project, false, true) !== 0) throw new PlyError("fix the errors above before publishing");
        const p = publish(root);
        console.log(`published ${p.name}@${p.version} to ${p.dest}`);
        return 0;
      }
      default:
        { const near = closest(a.cmd, ["run", "env", "check", "test", "build", "migrate", "fix", "fmt", "repl", "new", "init", "doc", "emit", "explain", "help", "install", "remove", "update", "why", "publish", "list", "uninstall", "upgrade"]); console.error(`mycel: unknown command "${a.cmd}"${near ? ` — did you mean \`${near}\`?` : ""} (see \`mycel help\`)`); }
        return 2;
    }
  } catch (e) {
    if (e instanceof PlyError) { console.error(`${a.cmd === "run" || a.cmd === "env" || a.cmd === ISV_ENTRY ? "mycel" : "ply"}: ${e.message}`); return 1; }
    if (e instanceof CompileError) { console.error(json ? JSON.stringify(e.diagnostics.map((d) => d), null, 2) : e.message); return 1; }
    throw e;
  }
}

/** Type-check every module under src/ (libraries have no main file). */
/** `ply install|remove|update|why [--<lang>] [packages]` (WO111 item 9; table in pkgflags.ts). */
async function approveInstall(name: string, caps: Capabilities, yes: boolean, confirm: Confirmer): Promise<void> {
  console.log(`${name} declares capabilities: ${JSON.stringify(caps)}`);
  if (yes) return;
  const answer = await confirm.yesNo(`Allow ${name} to use these capabilities?`);
  if (answer === "unavailable") throw new PlyError("E0704: package install needs consent; review these capabilities and repeat with --yes");
  if (answer === "no") throw new PlyError("E0704: package install was declined");
}

const opaqueCapabilities: Capabilities = {
  fs: { read: true, write: true }, net: { hosts: true, listen: true }, process: { run: true }, env: { read: true },
  control: true, clipboard: true, screen: true, packages: { python: true, npm: true, java: true },
};

async function pkgCommand(cmd: string, args: string[]): Promise<number> {
  cmd = cmd === "uninstall" ? "remove" : cmd === "upgrade" ? "update" : cmd;
  args = args.map((x) => (x === "-dsc" ? "--dangerously-skip-confirmation" : x));
  // M8: --global / -g forces the user's global store even inside a project
  const forceGlobal = args.some((x) => x === "--global" || x === "-g");
  args = args.filter((x) => x !== "--global" && x !== "-g");
  const req: PkgRequest = parsePkgArgs(cmd === "add" ? "install" : cmd, args);
  if (cmd === "add" && !req.packages.length) throw new PlyError("usage: ply install <package>  (or ply install --<lang> <package>, see `ply help install`)");
  let root = forceGlobal ? undefined : findProject(process.cwd())?.root;
  let env = root ? activeEnvironment(fs.realpathSync(root)) : undefined;
  if (!root && !forceGlobal) {
    // an environment selected in a folder with no ply.json is still an environment: install into it, not globally
    env = activeEnvironment(scopeRoot());
    if (env) { root = env.dir; if (!fs.existsSync(path.join(root, "ply.json"))) writeManifest(root, { name: "environment", version: "0.0.0" }); }
  }
  const confirm = new Confirmer(terminalPrompter(), args.includes("--dangerously-skip-confirmation") || args.includes("-dsc"));
  const approve = (name: string, caps: Capabilities) => approveInstall(name, caps, args.includes("--yes"), confirm);
  if (!root) return await globalCommand(cmd, req, { offline: args.includes("--offline"), approve });
  const store = env?.dir ?? root;
  if (req.runtime) return await foreignCommand(cmd, req, store, approve);
  const installOptions = { offline: args.includes("--offline"), store, approve };
  const withHint = async (f: () => Promise<void>) => { try { await f(); } catch (e) { if (e instanceof PlyError && /not found in the registry/.test(e.message)) throw new PlyError(`${e.message}\n  ${FOREIGN_HINT}`); throw e; } };
  switch (cmd) {
    case "add": case "install": {
      if (!req.packages.length) {
        const lock = await install(root, installOptions);
        const problems = verifyLock(store);
        if (problems.length) throw new PlyError(problems.join("\n"));
        // and the Python / npm / Java packages, exactly as ply.lock pins them (hash- / integrity-checked)
        for (const rt of ["python", "npm", "java"] as const) {
          const entries = Object.entries(readForeign(store).lock[rt] ?? {}).filter(([, p]) => !p.consent);
          for (const [name] of entries) await approve(`${name} (${rt} bridge, full account access)`, opaqueCapabilities);
          if (entries.length) consentForeignLock(store, rt);
        }
        const npy = pythonRestore(store), nnpm = npmRestore(store), njava = javaRestore(store);
        console.log(`installed ${Object.keys(lock.packages).length} package(s)${npy || nnpm || njava ? ` + ${npy} Python, ${nnpm} npm${njava ? `, ${njava} Java` : ""} from ply.lock` : ""}`);
        return 0;
      }
      for (const p of req.packages) await withHint(async () => {
        const r = await addDependency(root, p.version ? `${p.name}@${p.version}` : p.name, installOptions);
        console.log(`added ${r.name} ${r.range}`);

      });
      return 0;
    }
    case "remove": {
      if (!req.packages.length) throw new PlyError("usage: ply remove <package>");
      for (const p of req.packages) { await removeDependency(root, p.name, installOptions); console.log(`removed ${p.name}`); }
      return 0;
    }
    case "update": {
      const lock = await install(root, installOptions);
      console.log(`updated: ${Object.entries(lock.packages).map(([n, e]) => `${n} ${e.version}`).join(", ") || "no packages"}`);
      return 0;
    }
    case "list": {
      const m = readManifest(root);
      const lines = listLines(m, readLock(store));
      console.log(lines.length ? `${m.name} packages:\n${lines.join("\n")}` : `no packages in ${m.name}`);
      const g = Object.keys(globalPackages()).length;
      if (g) console.log(`(${g} more installed for your user: ply list --global; this project does not see one it also installs)`);
      return 0;
    }
    default: whyLines(root, store, req, readManifest(root).name); return 0;
  }
}

/** `ply why`: which packages (or the manifest) need each named package. */
function whyLines(root: string, store: string, req: PkgRequest, label: string): void {
  if (!req.packages.length) throw new PlyError("usage: ply why <package>");
  const m = readManifest(root);
  const lf = path.join(store, "ply.lock");
  const lock = fs.existsSync(lf) ? JSON.parse(fs.readFileSync(lf, "utf8")) as { packages: Record<string, { version: string; dependencies?: Record<string, string> }> } : { packages: {} };
  for (const p of req.packages) {
    const e = lock.packages[p.name];
    if (!e) throw new PlyError(`"${p.name}" is not installed in ${label}`);
    const by = Object.entries(lock.packages).filter(([, x]) => x.dependencies && p.name in x.dependencies).map(([n, x]) => `${n}@${x.version}`);
    const direct = m.dependencies && p.name in m.dependencies ? [`${m.name} (ply.json: ${m.dependencies[p.name]})`] : [];
    console.log(`${p.name}@${e.version} is needed by: ${[...direct, ...by].join(", ")}`);
  }
}

/** `ply list` rows: Mycel packages from ply.lock (marking the ones ply.json asks for), then foreign ones from ply.json. */
function listLines(m: ReturnType<typeof readManifest>, lock: ReturnType<typeof readLock>): string[] {
  const rows = Object.entries(lock.packages ?? {}).sort(([a], [b]) => a.localeCompare(b))
    .map(([n, e]) => `  ${n} ${e.version}${m.dependencies && n in m.dependencies ? "" : " (needed by another package)"}`);
  for (const [rt, label] of [["python", "Python"], ["npm", "npm"], ["java", "Java"]] as const)
    for (const [n, v] of Object.entries(m[rt] ?? {})) rows.push(`  ${n} ${v} (${label})`);
  return rows;
}

/**
 * M8: `ply install|remove|update|list|why` outside a project (or with --global) use the user's global store
 * (globalstore.ts), the way `pip install` works for a beginner, minus pip's traps: no system directories, one
 * version per package with a note when one is replaced, and foreign packages are refused here because they need a
 * per-project toolchain (a venv / node_modules) — ply never installs into the system pip or npm.
 */
async function globalCommand(cmd: string, req: PkgRequest, opts: { offline: boolean; approve: (name: string, caps: Capabilities) => Promise<void> }): Promise<number> {
  const dir = globalDir(), shown = displayDir(dir);
  const where = `for your user (${shown})`;
  if (req.runtime) {
    const names = req.packages.map((p) => p.spec).join(" ") || "<package>";
    throw new PlyError(`${runtimeLabel(req.runtime)} packages need a project of their own (ply keeps them in its own toolchain folder and never installs into the system ${req.runtime === "python" ? "pip" : req.runtime === "java" ? "Java" : "npm"}): run \`mycel new <name>\`, cd into it, then \`ply ${cmd === "add" ? "install" : cmd} --${req.flag} ${names}\`. Nothing was installed.`);
  }
  const exists = fs.existsSync(path.join(dir, "ply.json"));
  const options = { offline: opts.offline, store: dir, approve: opts.approve };
  const oneVersion = (e: unknown) => {
    if (e instanceof PlyError && /conflicting requirements/.test(e.message))
      throw new PlyError(`${e.message}\n  your user's global packages keep one version of each package; install these in separate projects (\`mycel new <name>\`) to pin different versions`);
    throw e;
  };
  switch (cmd) {
    case "add": case "install": {
      if (!req.packages.length) {
        if (!exists) throw new PlyError(`nothing to install: no ply.json here. \`ply install <package>\` installs one ${where}; \`mycel new <name>\` makes a project`);
        const lock = await install(dir, options).catch(oneVersion);
        console.log(`installed ${Object.keys(lock.packages).length} package(s) ${where}`);
        return 0;
      }
      ensureGlobal(dir);
      for (const p of req.packages) {
        const before = readLock(dir).packages?.[p.name]?.version;
        try { await addDependency(dir, p.version ? `${p.name}@${p.version}` : p.name, options); }
        catch (e) {
          if (e instanceof PlyError && /not found in the registry/.test(e.message)) throw new PlyError(`${e.message}\n  ${FOREIGN_HINT}`);
          oneVersion(e);
        }
        const after = readLock(dir).packages[p.name].version;
        if (before && before !== after) console.log(`note: replaced ${p.name} ${before} with ${after}: your user keeps one version of each package (a project can pin its own)`);
        console.log(`installed ${p.name} ${after} ${where}. In a project, run ply install there to pin it.`);
      }
      return 0;
    }
    case "remove": {
      if (!req.packages.length) throw new PlyError("usage: ply uninstall <package>");
      const deps = exists ? readManifest(dir).dependencies ?? {} : {};
      for (const p of req.packages) {
        if (!(p.name in deps)) throw new PlyError(`"${p.name}" is not installed ${where} (installed: ${Object.keys(deps).join(", ") || "none"})`);
        await removeDependency(dir, p.name, options);
        delete deps[p.name];
        console.log(`removed ${p.name} ${where}`);
      }
      return 0;
    }
    case "update": {
      if (!exists) { console.log(`no packages installed ${where}`); return 0; }
      const lock = await install(dir, options).catch(oneVersion);
      console.log(`updated ${where}: ${Object.entries(lock.packages).map(([n, e]) => `${n} ${e.version}`).join(", ") || "no packages"}`);
      return 0;
    }
    case "list": {
      const lines = exists ? listLines(readManifest(dir), readLock(dir)) : [];
      console.log(lines.length ? `installed ${where}:\n${lines.join("\n")}` : `no packages installed ${where}`);
      return 0;
    }
    default:
      if (!exists) throw new PlyError(`"${req.packages[0]?.name ?? ""}" is not installed ${where}`);
      whyLines(dir, dir, req, `your user's packages (${shown})`);
      return 0;
  }
}

/** `ply install|remove|update|why --python|--npm|--java ...` (foreignpkg.ts). Rust/Go/Swift/TS: not yet. */
async function foreignCommand(cmd: string, req: PkgRequest, root: string, approve: (name: string, caps: Capabilities) => Promise<void>): Promise<number> {
  const rt = req.runtime === "python" ? "python" : req.runtime === "javascript" ? "npm" : req.runtime === "java" ? "java" : undefined;
  if (!rt) {
    console.error(`ply: understood: ${cmd} ${runtimeLabel(req.runtime!)} package${req.packages.length > 1 ? "s" : ""} ${req.packages.map((p) => p.name + (p.version ? ` ${p.version}` : "")).join(", ")}.\n  ${runtimeLabel(req.runtime!)} packages are recognised but not supported yet — nothing was changed. Python (--python), npm (--npm) and Java (--java) packages work today.`);
    return 2;
  }
  const py = rt === "python";
  const java = rt === "java";
  switch (cmd) {
    case "add": case "install": {
      for (const p of req.packages) await approve(`${p.name} (${rt} bridge, full account access)`, opaqueCapabilities);
      if (!fs.existsSync(path.join(root, "ply.json"))) writeManifest(root, { name: "environment", version: "0.0.0" });
      for (const l of java ? await javaInstall(root, req.packages) : (py ? pythonInstall : npmInstall)(root, req.packages)) console.log(l);
      consentForeignLock(root, rt);
      return 0;
    }
    case "remove":
      for (const l of (java ? javaRemove : py ? pythonRemove : npmRemove)(root, req.packages.map((p) => p.name))) console.log(l);
      return 0;
    case "update": {
      const m = readManifest(root) as any;
      const names = req.packages.length ? req.packages : Object.keys(m[rt] ?? {}).map((n) => ({ spec: n, name: n }));
      if (!names.length) { console.log(`no ${java ? "Java" : py ? "Python" : "npm"} packages to update`); return 0; }
      for (const p of names) await approve(`${p.name} (${rt} bridge, full account access)`, opaqueCapabilities);
      const lines = java ? await javaInstall(root, names.map((p) => ({ spec: p.name, name: p.name })), true) : (py ? pythonInstall : npmInstall)(root, names.map((p) => ({ spec: p.name, name: p.name })), true);
      consentForeignLock(root, rt);
      for (const l of lines) console.log(l.replace(/^added/, "updated"));
      return 0;
    }
    default: for (const p of req.packages) console.log(foreignWhy(root, rt, p.name)); return 0;
  }
}

function checkProject(project: Project, json: boolean, quiet = false): number {
  let errors = 0;
  const all: unknown[] = [];
  for (const f of listFilesRec(project.srcDir)) {
    if (!isSrc(f)) continue;
    const file = path.join(project.srcDir, f);
    const name = stripExt(f).split(path.sep).join(".");
    const c = check({ source: fs.readFileSync(file, "utf8"), file: path.relative(process.cwd(), file), roots: [project.srcDir], packages: project.packages, entryName: name, foreign: readForeign(project.root), legacyWords: project.manifest.legacyWords, inclusiveRanges: project.manifest.ranges === "inclusive" });
    errors += c.errors;
    all.push(...c.diagnostics);
    if (!json && c.text) console.error(c.text);
  }
  if (json) console.log(JSON.stringify(all, null, 2));
  else if (!errors && !quiet) console.log("no problems found");
  return errors ? 1 : 0;
}

async function runTests(a: Parsed): Promise<number> {
  const project = findProject(process.cwd());
  const files: string[] = [];
  const filter = a.pos[0] && !fs.existsSync(a.pos[0]) ? a.pos[0] : undefined;
  if (a.pos[0] && fs.existsSync(a.pos[0])) files.push(path.resolve(a.pos[0]));
  else if (project) for (const d of ["src", "tests"]) { const dir = path.join(project.root, d); if (fs.existsSync(dir)) for (const f of listFilesRec(dir)) if (isSrc(f)) files.push(path.join(dir, f)); }
  else throw new PlyError("no ply.json found: pass a file, `mycel test file.myc`");
  let pass = 0, fail = 0;
  const caps = capsFromFlags(a.flags, project);
  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    if (!/^\s*test\s+"/m.test(text)) continue;
    const t = target(f);
    const r = await run({ source: text, ...t.opts, entryName: t.opts.entryName === "main" ? "main" : t.opts.entryName, capabilities: caps, limits: limitsFromFlags(a.flags), onOutput: () => {}, mode: "test", testFilter: filter });
    if (r.error?.kind === "compile") { console.error(r.error.human); fail++; continue; }
    for (const tr of r.tests ?? []) {
      if (tr.ok) { pass++; console.log(`  ok    ${path.basename(f)}: ${tr.name} (${tr.millis} ms)`); }
      else { fail++; console.log(`  FAIL  ${path.basename(f)}: ${tr.name}`); console.log(tr.message!.split("\n").map((l) => "        " + l).join("\n")); }
    }
    if (r.error && (r.error.kind as string) !== "compile") { console.error(r.error.human); fail++; }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  return fail ? 1 : 0;
}

function doFix(a: Parsed): number {
  if (a.pos.length !== 1 || a.rest.length || [...a.flags.keys()].some((flag) => flag !== "write") || (a.flags.has("write") && a.flags.get("write") !== true)) {
    throw new PlyError("usage: mycel fix <file> [--write]");
  }
  const t = target(a.pos[0]);
  const original = t.text;
  let source = original;
  let result = check({ source, ...t.opts });
  const seen = new Set([source]);
  let limited = false;
  // Parser diagnostics can expose another exact edit only after the first one has been applied.
  for (let pass = 0; ; pass++) {
    const fixes = result.diagnostics.flatMap((d) => d.fix && d.fix.file === t.opts.file && matchesFix(source, d.fix) ? [d.fix] : []);
    if (!fixes.length) break;
    if (pass === 100) { limited = true; break; }
    const next = applyFixes(source, fixes);
    if (seen.has(next)) { limited = true; break; }
    seen.add(next);
    source = next;
    result = check({ source, ...t.opts });
  }
  if (source === original) console.log("No exact fixes to apply.");
  else {
    if (a.flags.has("write")) writeFixedFile(t.file, original, source);
    console.log(fixDiff(t.opts.file!, original, source));
    console.log(a.flags.has("write") ? "Saved fixes." : "Preview only. Use --write to save these fixes.");
  }
  if (!result.ok) console.error(result.text);
  if (limited) console.error("Stopped before applying more fixes. Review the diff and remaining diagnostics.");
  return result.ok && !limited ? 0 : 1;
}

function applyFixes(source: string, fixes: NonNullable<DiagnosticJson["fix"]>[]): string {
  // A shared boundary is safe for replacements. Two inserts at the same point must be checked again.
  const sorted = fixes.sort((a, b) => a.range.start - b.range.start || b.range.end - a.range.end);
  const parts: string[] = [];
  let cursor = 0, lastStart = -1;
  for (const fix of sorted) {
    if (fix.range.start < cursor || fix.range.start === lastStart) continue;
    parts.push(source.slice(cursor, fix.range.start), fix.replacement);
    cursor = fix.range.end;
    lastStart = fix.range.start;
  }
  return parts.join("") + source.slice(cursor);
}

function writeFixedFile(file: string, original: string, source: string) {
  const real = fs.realpathSync(file);
  const tmp = fs.mkdtempSync(path.join(path.dirname(real), ".mycel-fix-"));
  try {
    const pending = path.join(tmp, "source");
    fs.writeFileSync(pending, source, { mode: fs.statSync(real).mode & 0o777 });
    if (fs.readFileSync(real, "utf8") !== original) throw new PlyError("the file changed during checking; run mycel fix again");
    fs.renameSync(pending, real);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function fixDiff(file: string, before: string, after: string): string {
  const a = before.match(/[^\n]*\n|[^\n]+$/g) ?? [], b = after.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let start = 0, tail = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (tail < a.length - start && tail < b.length - start && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const endA = a.length - tail, endB = b.length - tail;
  const pre = Math.max(0, start - 3), post = Math.min(3, tail);
  const print = (lines: string[], prefix: string) => lines.map((line) =>
    prefix + (line.endsWith("\n") ? line.slice(0, -1) : line + "\n\\ No newline at end of file"));
  const range = (count: number) => `${pre + Number(count > 0)},${count}`;
  return [
    `--- ${file}`, `+++ ${file}`, `@@ -${range(endA + post - pre)} +${range(endB + post - pre)} @@`,
    ...print(a.slice(pre, start), " "), ...print(a.slice(start, endA), "-"), ...print(b.slice(start, endB), "+"), ...print(a.slice(endA, endA + post), " "),
  ].join("\n");
}

function doFmt(a: Parsed): number {
  const project = findProject(process.cwd());
  let files = a.pos.map((p) => path.resolve(p));
  if (!files.length) {
    if (!project) throw new PlyError("no files given and no ply.json found");
    for (const d of ["src", "tests"]) { const dir = path.join(project.root, d); if (fs.existsSync(dir)) for (const f of listFilesRec(dir)) if (isSrc(f)) files.push(path.join(dir, f)); }
  }
  const checkOnly = a.flags.has("check");
  let changed = 0, failed = 0;
  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    try {
      const out = format(a.flags.has("fix") ? migrateSource(text) : text, path.relative(process.cwd(), f));
      if (out !== text) { changed++; if (checkOnly) console.log(`would reformat ${path.relative(process.cwd(), f)}`); else fs.writeFileSync(f, out); }
    } catch (e) {
      failed++;
      console.error(e instanceof CompileError ? e.diagnostics.map(formatDiagnostic).join("\n") : (e as Error).message);
    }
  }
  console.log(`${changed} file(s) ${checkOnly ? "need formatting" : "reformatted"}, ${files.length - changed - failed} already formatted${failed ? `, ${failed} could not be parsed` : ""}`);
  return failed || (checkOnly && changed) ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error(e?.stack ?? e); process.exit(70); });
}
export { execute, fromBundle, Bundle };
