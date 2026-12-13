// Builds the Mycel light runtime (M9): lite/out/mycel, a QuickJS-ng executable with the compiler + runtime embedded
// as bytecode. `mycel run` on it peaks at a few MB instead of Node's ~74 MB; other commands re-exec the Node CLI.
//
//   node lang/lite/build.mjs [--target=<clang triple>] [--cc=<compiler>] [--out=<file>]
//
// Needs: Node (to run this script), a built lang/dist (npm run build), a C compiler (clang/cc; on Windows a MinGW
// or clang targeting windows-gnu/msvc), and the pinned QuickJS-ng source (downloaded once into lite/.cache and
// checked against its sha256, or QUICKJS_SRC=<dir> pointing at an extracted v0.18.0 tree).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { patchQuickjs } from './qjs-patches.mjs';

const lite = path.dirname(fileURLToPath(import.meta.url));
const lang = path.resolve(lite, '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const QJS_VERSION = '0.18.0';
const QJS_URL = `https://github.com/quickjs-ng/quickjs/archive/refs/tags/v${QJS_VERSION}.tar.gz`;
const QJS_SHA256 = '28bcd89aa3683fd2a946537e5ce3f11cc46b5cbf3383c7561aaef3df5ff9f1dd';
const cacheDir = path.join(lite, '.cache');
const outDir = path.join(lite, 'out');
fs.mkdirSync(outDir, { recursive: true });

function quickjsSource() {
  if (process.env.QUICKJS_SRC) return process.env.QUICKJS_SRC;
  const dir = path.join(cacheDir, `quickjs-${QJS_VERSION}`);
  if (fs.existsSync(path.join(dir, 'quickjs.c'))) return dir;
  fs.mkdirSync(cacheDir, { recursive: true });
  const tgz = path.join(cacheDir, `quickjs-${QJS_VERSION}.tar.gz`);
  if (!fs.existsSync(tgz)) execFileSync('curl', ['-sSLf', '-o', tgz, QJS_URL], { stdio: 'inherit' });
  const sha = createHash('sha256').update(fs.readFileSync(tgz)).digest('hex');
  if (sha !== QJS_SHA256) { fs.rmSync(tgz); throw new Error(`QuickJS-ng tarball sha256 ${sha} != pinned ${QJS_SHA256}`); }
  execFileSync('tar', ['xzf', tgz, '-C', cacheDir]);
  return dir;
}

// ---------- 1. the JS bundle ----------
export function liteBundle() {
  const mods = Object.create(null);
  function visit(id) {
    if (Object.hasOwn(mods, id)) return;
    if (!fs.existsSync(path.join(lang, id + '.js')) && fs.existsSync(path.join(lang, id, 'index.js'))) id += '/index';
    if (Object.hasOwn(mods, id)) return;
    const code = fs.readFileSync(path.join(lang, id + '.js'), 'utf8').replace(/^#![^\n]*\n/, '').replace(/^\/\/# sourceMappingURL=.*$/gm, '');
    mods[id] = code;
    for (const m of code.matchAll(/require\(["'](\.[^"']+)["']\)/g)) visit(path.posix.normalize(path.posix.join(path.posix.dirname(id), m[1])).replace(/\.js$/, ''));
  }
  visit('dist/src/cli');
  const std = Object.create(null);
  for (const file of fs.readdirSync(path.join(lang, 'std')).sort()) if (/\.(myc|olx)$/.test(file)) std['std/' + file] = fs.readFileSync(path.join(lang, 'std', file), 'utf8');
  for (const file of ['pybridge.py', 'pyintrospect.py', 'pyprovides.py']) {
    const p = path.join(lang, 'tools', file);
    if (fs.existsSync(p)) std['tools/' + file] = fs.readFileSync(p, 'utf8');
  }
  const javaBridge = path.join(lang, 'bridges/java/Bridge.java');
  if (fs.existsSync(javaBridge)) std['bridges/java/Bridge.java'] = fs.readFileSync(javaBridge, 'utf8');
  const read = (f) => fs.readFileSync(path.join(lite, f), 'utf8');
  const parts = [
    `'use strict';`,
    `(function () {\n${read('shim.js')}\n})();`,
    `globalThis.__loadPath = function () { const module = { exports: {} }; (function (module, exports) {\n${read('vendor/node-path.js')}\n})(module, module.exports); return module.exports; };`,
    `var STD = ${JSON.stringify(std)};`,
    `var MODS = ${JSON.stringify(Object.fromEntries(Object.keys(mods).map((id, i) => [id, i])))};`,
    `var LITE_BUILD = ${JSON.stringify(createHash('sha256').update(JSON.stringify(mods) + JSON.stringify(std) + read('shim.js') + read('boot.js')).digest('hex').slice(0, 16))};`,
    `(function () {\n${read('boot.js')}\n})();`,
  ];
  return { source: parts.join('\n'), modules: Object.keys(mods).length, mods };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(path.join(lang, 'dist/src/cli.js'))) execFileSync(process.execPath, [path.join(lang, 'node_modules/typescript/bin/tsc'), '-p', path.join(lang, 'tsconfig.json')], { stdio: 'inherit' });
  const q = quickjsSource();
  const { source, modules, mods } = liteBundle();
  const bundleJs = path.join(outDir, 'bundle.js');
  fs.writeFileSync(bundleJs, source);
  // ---------- 2. qjsc (a host tool, always built for this machine) ----------
  const qjsc = path.join(cacheDir, process.platform === 'win32' ? 'qjsc.exe' : 'qjsc');
  const libSrc = ['dtoa.c', 'libregexp.c', 'libunicode.c', 'quickjs.c', 'quickjs-libc.c'].map((f) => path.join(q, f));
  if (!fs.existsSync(qjsc)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    execFileSync(process.env.HOSTCC ?? 'cc', ['-O2', '-D_GNU_SOURCE', '-w', `-I${q}`, '-o', qjsc, ...libSrc, path.join(q, 'qjsc.c'), '-lm', '-lpthread'], { stdio: 'inherit' });
  }
  // -s strips the function sources (Function.prototype.toString) but keeps line info for stack traces.
  const bundleC = path.join(outDir, 'bundle.c');
  execFileSync(qjsc, ['-s', '-C', '-N', 'qjsc_bundle', '-n', 'mycel-lite', '-o', bundleC, bundleJs], { stdio: 'inherit' });
  // Each module is its own bytecode blob, read on its first require (lite/host.c loadModule): a run whose compile is
  // cached never instantiates the lexer, parser, checker or code generator.
  const modDir = path.join(outDir, 'mods');
  fs.rmSync(modDir, { recursive: true, force: true });
  fs.mkdirSync(modDir, { recursive: true });
  const blobs = Object.entries(mods).map(([id, code], i) => {
    const js = path.join(modDir, `${i}.js`), bin = path.join(modDir, `${i}.bin`);
    fs.writeFileSync(js, `(function (module, exports, require, __dirname, __filename) {\n${code}\n})`);
    execFileSync(qjsc, ['-s', '-C', '-b', '-n', id, '-o', bin, js], { stdio: 'inherit' });
    return fs.readFileSync(bin);
  });
  const modsC = path.join(outDir, 'mods.c');
  fs.writeFileSync(modsC, '#include <stdint.h>\n' + blobs.map((b, i) => `static const uint8_t m${i}[${b.length}] = {${[...b].join(',')}};`).join('\n') +
    `\nconst uint8_t *const lite_mods[] = {${blobs.map((_, i) => `m${i}`).join(',')}};\nconst uint32_t lite_mod_sizes[] = {${blobs.map((b) => b.length).join(',')}};\nconst uint32_t lite_mod_count = ${blobs.length};\n`);
  // ---------- 3. the executable ----------
  const target = typeof args.target === 'string' ? args.target : undefined;
  const windows = target ? /windows|mingw/.test(target) : process.platform === 'win32';
  const darwin = target ? /darwin|macos/.test(target) : process.platform === 'darwin';
  const linux = target ? /linux/.test(target) : process.platform === 'linux';
  const out = typeof args.out === 'string' ? args.out : path.join(outDir, windows ? 'mycel.exe' : 'mycel');
  const cc = typeof args.cc === 'string' ? args.cc : process.env.CC ?? 'cc';
  const opt = typeof args.opt === 'string' ? args.opt : '-O2';
  // the runtime compiles a patched quickjs.c (lite/qjs-patches.mjs: fast paths for Mycel's BigInt Ints, Map hash)
  const patched = path.join(outDir, 'quickjs-lite.c');
  const patchOnly = typeof args.patches === 'string' ? args.patches.split(',') : undefined;
  fs.writeFileSync(patched, args.patches === 'none' ? fs.readFileSync(path.join(q, 'quickjs.c'), 'utf8') : patchQuickjs(fs.readFileSync(path.join(q, 'quickjs.c'), 'utf8'), patchOnly));
  const runtimeSrc = libSrc.map((f) => (path.basename(f) === 'quickjs.c' ? patched : f));
  const flags = [opt, '-D_GNU_SOURCE', '-w', `-ffile-prefix-map=${lang}=.`, `-I${q}`, ...(target ? ['-target', target] : []), '-o', out, path.join(lite, 'host.c'), bundleC, modsC, ...runtimeSrc];
  if (windows) flags.push('-DWIN32_LEAN_AND_MEAN', '-D_WIN32_WINNT=0x0601', '-lbcrypt', '-lws2_32', '-Wl,--stack,8388608');
  else flags.push('-lm', '-lpthread');
  if (darwin) flags.push('-Wl,-dead_strip', '-Wl,-stack_size,0x1000000');
  if (linux && !args['no-strip']) flags.push('-Wl,-s');
  execFileSync(cc, flags, { stdio: 'inherit' });
  if (darwin && !args['no-strip']) {
    execFileSync('strip', ['-x', out]);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--identifier', 'xyz.ol1x.mycel', out]);
  }
  console.log(`lite: ${modules} modules, bundle ${fs.statSync(bundleJs).size} B js -> ${out} ${fs.statSync(out).size} B`);
}
