// Mycel light runtime entry (M9). Runs after shim.js; MODS / STD / LITE_INFO are filled in by lite/build.mjs.
// Decides, before any program code runs, whether this invocation can stay on QuickJS; otherwise it re-executes the
// full Node CLI with the same argv (exec on POSIX, so the light process's memory is gone).
'use strict';
/* global MODS, STD, LITE_BUILD, std, os, __h, __builtin, LiteUnsupported */

const pathMod = __builtin('path');
const ROOT = pathMod.join(pathMod.parse(os.exePath() ?? '/').root, '__mycel_embedded__');
const argv = scriptArgs.slice(1);
let programStarted = false;

// ---------- the Node fallback ----------
function nodeCommand() {
  const env = process.env;
  const exe = os.exePath() ?? '';
  const dir = pathMod.dirname(exe);
  if (env.MYCEL_NODE_CLI) return [env.MYCEL_NODE_CLI];
  for (const name of process.platform === 'win32' ? ['mycel-node.exe'] : ['mycel-node']) {
    const p = pathMod.join(dir, name);
    if (require_fs().existsSync(p)) return [p];
  }
  // source checkout: lang/lite/out/mycel -> lang/bin/mycel (a Node script; exec'd through its #! line)
  const src = pathMod.resolve(dir, '..', '..', 'bin', 'mycel');
  if (require_fs().existsSync(src)) return [src];
  return null;
}
function require_fs() { return __builtin('fs'); }
function isIsvArgs(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') break;
    if (a === '--isv' || a.startsWith('--isv=')) return true;
  }
  return false;
}
function fallback(reason, opts) {
  const cmd = nodeCommand();
  const isv = !!(opts?.isv || argv[0] === '__mycel-isv-worker' || isIsvArgs(argv));
  if (!cmd) {
    if (isv) {
      const msg = `E0703: this isv requires OS isolation. The full runtime (mycel-node) is not installed next to ${os.exePath()} (see mycel explain E0703)`;
      if (opts?.throwOnMissing) return msg;
      process.stderr.write(`mycel: ${msg}\n`);
      process.exit(1);
    }
    process.stderr.write(reason
      ? `mycel: ${reason}, and the full runtime (mycel-node) is not installed next to ${os.exePath()}\n`
      : `mycel: this command requires the full runtime, and mycel-node is not installed next to ${os.exePath()}\n`);
    process.exit(70);
  }
  if (reason && process.env.MYCEL_LITE_QUIET !== '1') process.stderr.write(`note: ${reason}; running it on the full runtime (Node)\n`);
  std.out.flush(); std.err.flush();
  const e = __h.exec([...cmd, ...argv]);
  if (isv && opts?.throwOnMissing) {
    return `E0703: this isv requires OS isolation. Could not start the full runtime ${cmd[0]}: ${__h.strerror(e)} (see mycel explain E0703)`;
  }
  process.stderr.write(`mycel: cannot start the full runtime ${cmd[0]}: ${__h.strerror(e)}\n`);
  process.exit(70);
}
globalThis.__liteFallback = fallback;
// A missing shim reached before the program starts (an environment, project or flag path the light runtime does not
// cover) hands over to Node: nothing observable has happened yet. Once the program runs it is an ordinary error.
globalThis.__onLiteUnsupported = (what) => { if (!programStarted) fallback(`${what} is needed`); };

// ---------- which invocations stay light ----------
const isSrc = (f) => /\.(myc|olx)$/.test(f);
// Run flags the light runtime implements (permission switches, limits). Everything else (isolated, native, isv,
// opev, corrections...) is a different run mode: Node.
const LIGHT_FLAGS = /^--(network|files|run|env|bridges|control|max-steps|max-seconds|max-output|max-string|json|allow-[a-z]+)(=.*)?$/;
function lightInvocation() {
  if (process.env.MYCEL_LITE === '0') return false;
  let rest;
  if (argv[0] === 'run') rest = argv.slice(1);
  else if (argv[0] && isSrc(argv[0])) rest = argv.slice(1);
  else return false;
  for (const a of rest) {
    if (a === '--') break;
    if (a === '-A') continue;
    if (a.startsWith('-') && !LIGHT_FLAGS.test(a)) return false;
  }
  return true;
}
if (!lightInvocation()) fallback('');

// ---------- CommonJS loader over the embedded modules ----------
const cache = Object.create(null);
const idOf = (file) => pathMod.relative(ROOT, file).split(pathMod.sep).join('/').replace(/\.js$/, '');
const stdText = (file) => (typeof file === 'string' && file.startsWith(ROOT) ? STD[idOf(file)] : undefined);
const realFs = __builtin('fs');
// fsLog records what a compile observed on disk (see the compile cache below); null outside a compile.
let fsLog = null;
const sha = (bytes) => __builtin('crypto').createHash('sha256').update(bytes).digest('hex');
const untracked = (what) => { if (fsLog) fsLog.uncacheable = what; };
const embeddedFs = {
  ...realFs,
  existsSync(file) {
    if (stdText(file) !== undefined) return true;
    const r = realFs.existsSync(file);
    if (fsLog) fsLog.push(['e', String(file), r]);
    return r;
  },
  readFileSync(file, options) {
    const text = stdText(file);
    const encoding = typeof options === 'string' ? options : options?.encoding;
    if (text !== undefined) return encoding ? text : Buffer.from(text);
    if (!fsLog || typeof file !== 'string') return realFs.readFileSync(file, options);
    const bytes = realFs.readFileSync(file);
    fsLog.push(['r', file, sha(bytes)]);
    return encoding ? bytes.toString(encoding) : bytes;
  },
  realpathSync: Object.assign((p) => { if (stdText(p) !== undefined) return p; untracked('realpath'); return realFs.realpathSync(p); }, { native: (p) => (stdText(p) !== undefined ? p : (untracked('realpath'), realFs.realpathSync(p))) }),
  statSync(p, o) { if (stdText(p) !== undefined && idOf(p).startsWith('std/')) return realFs.statSync(os.exePath(), o); untracked('stat'); return realFs.statSync(p, o); },
  lstatSync(p, o) { untracked('lstat'); return realFs.lstatSync(p, o); },
  readdirSync(p, o) { untracked('readdir'); return realFs.readdirSync(p, o); },
};
// The CLI imports every command's module (isv, repl, fmt, doc...) at the top; most are never touched by a run and
// some build Node-only objects at load (isv-http: new net.BlockList()). Its imports load on first property use.
const LAZY_FROM = new Set(['dist/src/cli', 'dist/src/isv', 'dist/src/host', 'dist/src/environments', 'dist/src/project', 'dist/src/foreign', 'dist/src/exts']);
function lazy(id) {
  let real;
  const get = () => (real ??= load(id));
  return new Proxy({}, {
    get: (_, k) => (k === '__esModule' ? true : get()[k]),
    has: (_, k) => k in get(), ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_, k) => { const d = Reflect.getOwnPropertyDescriptor(get(), k); if (d) d.configurable = true; return d; },
    set: (_, k, v) => { get()[k] = v; return true; },
  });
}
function load(id) {
  if (!Object.hasOwn(MODS, id) && Object.hasOwn(MODS, id + '/index')) id += '/index';
  if (cache[id]) return cache[id].exports;
  if (!Object.hasOwn(MODS, id)) throw new LiteUnsupported(`module ${id}`);
  const filename = pathMod.join(ROOT, id + '.js');
  const module = { exports: {}, filename, id };
  cache[id] = module;
  const localRequire = (name) => {
    if (name.startsWith('.')) {
      const target = idOf(pathMod.resolve(pathMod.dirname(filename), name));
      return LAZY_FROM.has(id) && target !== 'dist/src/host' ? lazy(target) : load(target);
    }
    if (pathMod.isAbsolute(name) && name.startsWith(ROOT + pathMod.sep)) return load(idOf(name));
    if (name === 'fs' || name === 'node:fs') return embeddedFs;
    return __builtin(name);
  };
  localRequire.resolve = (n) => n;
  __h.loadModule(MODS[id])(module, module.exports, localRequire, pathMod.dirname(filename), filename);
  return module.exports;
}
globalThis.require = (name) => __builtin(name);

// ---------- the pre-run check on the compiled program ----------
const host = load('dist/src/host');
const DENY = new Set(['std.http.get', 'std.http.post', 'std.http.request',
  ...(process.platform === 'win32' ? ['std.http.serve', 'std.http.serveAsync', 'std.web.runForever', 'std.process.run'] : [])]);
let lightKeys;
function supportedNatives() {
  if (lightKeys) return lightKeys;
  const ctx = { limits: {}, M: {}, cleanups: [], taskErrors: [] };
  const rt = { ctx };
  const { preludeNatives } = load('dist/src/natives');
  const { stdNatives } = load('dist/src/stdlib');
  lightKeys = new Set([...Object.keys(preludeNatives(rt)), ...Object.keys(stdNatives(rt, {}, []))].filter((k) => !DENY.has(k) && !k.startsWith('std.sqlite.')));
  return lightKeys;
}
function needsNode(c, opts) {
  if (opts?.policy?.kind === 'isv') return 'this run uses an isv environment';
  if (c.packageNatives?.length) return `this program uses package ${c.packageNatives.map((p) => p.pkg).join(', ')} with native code`;
  if (Object.keys(c.hostNative ?? {}).length) return 'this program uses host modules';
  if (!c.code) return '';
  const keys = supportedNatives();
  const missing = new Set();
  for (const m of c.code.matchAll(/\$n\["((?:[^"\\]|\\.)*)"\]/g)) { const k = JSON.parse(`"${m[1]}"`); if (!keys.has(k)) missing.add(k); }
  for (const m of c.program.modules ?? []) if (m.foreign) missing.add(`${m.name} (a foreign package)`);
  return missing.size ? `this program uses ${[...missing].slice(0, 3).join(', ')}${missing.size > 3 ? ', ...' : ''}` : '';
}
const { compile, execute } = host;
// ---------- compile cache ----------
// The compile (lexer, parser, checker of the program and the prelude) is most of a short run's time on QuickJS. A
// successful compile (warnings kept with it; nothing handed to Node) is stored under ~/.mycel/cache/lite/<key>.json; the key is
// the light runtime's build id, the run options and the entry source. An entry is used only if every file-system
// observation the compile made still holds: each existsSync answer (module lookups, so a new shadowing file counts)
// and the sha256 of each file it read (imported modules). Anything else it touched (stat, realpath, readdir) makes
// the compile uncacheable. MYCEL_LITE_CACHE=0 turns the cache off.
const { Source } = load('dist/src/diag');
const cacheDir = () => process.env.MYCEL_CACHE_DIR ? pathMod.join(process.env.MYCEL_CACHE_DIR, 'lite') : pathMod.join(__builtin('os').homedir(), '.mycel', 'cache', 'lite');
const cacheOn = process.env.MYCEL_LITE_CACHE !== '0';
function cacheKey(opts) {
  if (!cacheOn || opts.mode === 'test' || opts.liveValues || opts.hostModules || opts.policy?.kind === 'isv' || typeof opts.source !== 'string') return null;
  const o = { b: LITE_BUILD, cwd: process.cwd(), file: opts.file, entry: opts.entryName, roots: opts.roots, packages: opts.packages, codeRoots: opts.codeRoots,
    legacy: opts.legacyWords, inclusive: opts.inclusiveRanges, policy: opts.policy, denials: opts.packageDenials, foreign: !!opts.foreign && Object.keys(opts.foreign.lock ?? {}).length };
  return sha(JSON.stringify(o) + '\0' + opts.source);
}
function cacheLoad(key) {
  const file = pathMod.join(cacheDir(), key + '.json');
  let e;
  try { e = JSON.parse(realFs.readFileSync(file, 'utf8')); } catch { return null; }
  if (e.v !== 1) return null;
  for (const [kind, p, want] of e.log) {
    if (kind === 'e') { if (realFs.existsSync(p) !== want) return null; }
    else { let got; try { got = sha(realFs.readFileSync(p)); } catch { return null; } if (got !== want) return null; }
  }
  // Sources only answer line/column lookups for error messages; their line table is built on first use, not for
  // every std file on every cached run.
  const lazySource = (name, text) => {
    const src = Object.create(Source.prototype, { name: { value: name, enumerable: true }, text: { value: text, enumerable: true } });
    Object.defineProperty(src, 'lineStarts', { configurable: true, enumerable: true, get() { const real = new Source(name, text); Object.defineProperty(src, 'lineStarts', { value: real.lineStarts, writable: true, enumerable: true }); return real.lineStarts; } });
    return src;
  };
  const srcs = e.files.map((f) => lazySource(f.name, f.std !== undefined ? STD[f.std] : f.text));
  const diagnostics = JSON.parse(e.diags, (k, v) => (v && typeof v === 'object' && v.$src !== undefined ? srcs[v.$src] : v));
  return {
    program: { ok: true, diagnostics, modules: [], checker: undefined }, code: e.code, entry: e.entry, hostNative: {}, packageNatives: [],
    prefixLines: e.prefixLines, spans: e.spans.map(([i, start, end]) => ({ src: srcs[i], start, end })), lineSpans: e.lineSpans.map((x) => x ?? undefined),
  };
}
function cacheStore(key, c, log) {
  try {
    const files = [], idx = new Map();
    const fileOf = (src) => {
      let i = idx.get(src);
      if (i === undefined) {
        i = files.length; idx.set(src, i);
        const std = src.name.startsWith(ROOT) ? idOf(src.name) : undefined;
        files.push(std !== undefined && STD[std] === src.text ? { name: src.name, std } : { name: src.name, text: src.text });
      }
      return i;
    };
    const spans = c.spans.map((sp) => [fileOf(sp.src), sp.start, sp.end]);
    // warnings of the user's own code (a clean run does not print them, but --json and failures report them)
    const diags = JSON.stringify(c.program.diagnostics.filter((d) => !host.isStdWarning(d)), (k, v) => (v instanceof Source ? { $src: fileOf(v) } : v));
    const dir = cacheDir();
    realFs.mkdirSync(dir, { recursive: true });
    const tmp = pathMod.join(dir, `${key}.${process.pid}.tmp`);
    realFs.writeFileSync(tmp, JSON.stringify({ v: 1, log, diags, code: c.code, entry: c.entry, prefixLines: c.prefixLines, files, spans, lineSpans: (c.lineSpans ?? []).map((x) => x ?? null) }));
    realFs.renameSync(tmp, pathMod.join(dir, key + '.json'));
    // keep the cache bounded: past 400 entries, drop the oldest 100
    const names = realFs.readdirSync(dir).filter((n) => n.endsWith('.json'));
    if (names.length > 400) names.map((n) => [n, realFs.statSync(pathMod.join(dir, n)).mtimeMs]).sort((a, b) => a[1] - b[1]).slice(0, 100).forEach(([n]) => realFs.rmSync(pathMod.join(dir, n), { force: true }));
  } catch { /* a cache that cannot be written is only a slower next run */ }
}

const PROFILE = process.env.MYCEL_LITE_PROFILE === '1';
const T0 = os.now();
if (PROFILE) process.on('exit', () => process.stderr.write(`lite modules: ${Object.keys(cache).map((m) => m.replace('dist/src/', '')).join(' ')}\n`));
host.run = async (opts) => {
  const t1 = os.now();
  if (opts?.policy?.kind === 'isv') fallback('this run uses an isv environment', { isv: true });
  const key = cacheKey(opts);
  let c = key && cacheLoad(key);
  const hit = !!c;
  if (!c) {
    fsLog = [];
    try { c = compile(opts); } finally { var log = fsLog; fsLog = null; }
    if (c.program.ok) {
      const why = needsNode(c, opts);
      if (why) fallback(why, { isv: opts?.policy?.kind === 'isv' });
      if (key && !log.uncacheable && c.code && c.spans) cacheStore(key, c, log);
    }
  }
  if (process.env.MYCEL_LITE_CACHE_DEBUG) process.stderr.write(`lite cache: key=${key && key.slice(0, 8)} hit=${hit} uncacheable=${log?.uncacheable} diags=${c.program.diagnostics.length} policy=${!!opts.policy && JSON.stringify(opts.policy).slice(0, 200)}\n`);
  const t2 = os.now();
  programStarted = true;
  const r = await execute(c, opts);
  if (PROFILE) process.stderr.write(`lite: boot ${((t1 - T0) / 1e3).toFixed(1)} ms, compile ${((t2 - t1) / 1e3).toFixed(1)} ms${hit ? ' (cached)' : ''}, run ${r.millis} ms, heap ${(__h.heapBytes() / 2 ** 20).toFixed(1)} MB\n`);
  return r;
};

// ---------- go ----------
const cli = load('dist/src/cli');
cli.main(argv, { buildRuntime: null }).then(
  (code) => { process.exitCode = code; },
  (e) => { console.error(e?.stack ? `${e.name}: ${e.message}\n${e.stack}` : String(e)); process.exitCode = 70; },
);
