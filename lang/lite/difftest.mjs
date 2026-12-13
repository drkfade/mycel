// Light-vs-Node output diff over every example and learn sample (M9). Each program runs twice, through the Node CLI
// (bin/mycel) and through the light runtime (lite/out/mycel), in fresh scratch directories with empty stdin; stdout
// the exit code and stderr must match exactly, on a cold and on a warm compile cache. Programs the light runtime hands to Node are counted separately (their
// output still has to match). With --rss, macOS /usr/bin/time -l peak RSS and wall time are recorded too.
//
//   node lang/lite/difftest.mjs [--rss] [--json=<file>] [--only=<substring>]
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const lang = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const nodeCli = path.join(lang, 'bin/mycel');
const liteCli = process.env.MYCEL_LITE_BIN ?? path.join(lang, 'lite/out', process.platform === 'win32' ? 'mycel.exe' : 'mycel');

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
export function samples() {
  const list = [];
  for (const f of walk(path.join(lang, 'examples/tour')).filter((x) => /\.(olx|myc)$/.test(x)).sort()) list.push({ group: 'tour', file: f });
  for (const proj of ['calc', 'todo', 'api', 'notes', 'guestbook', 'tensor/tiny_gpt']) {
    const dir = path.join(lang, 'examples', proj);
    const f = ['src/main.myc', 'src/main.olx'].map((x) => path.join(dir, x)).find((x) => fs.existsSync(x));
    if (f) list.push({ group: 'examples', file: f, cwd: dir });
  }
  for (const sub of ['', 'ai']) {
    const dir = path.join(lang, 'learn/samples', sub);
    for (const f of fs.readdirSync(dir).filter((x) => /\.(myc|olx)$/.test(x)).sort()) list.push({ group: sub ? 'learn-ai' : 'learn', file: path.join(dir, f) });
  }
  for (const f of walk(path.join(lang, 'learn/samples/switch')).filter((x) => /\.(myc|olx)$/.test(x)).sort()) list.push({ group: 'learn-switch', file: f });
  return list;
}

const timeOut = (stderr) => {
  const rss = /(\d+)\s+maximum resident set size/.exec(stderr);
  const real = /([\d.]+) real/.exec(stderr);
  return { rss: rss ? Number(rss[1]) : undefined, secs: real ? Number(real[1]) : undefined, stderr: stderr.replace(/^\s+[\d.]+ real[\s\S]*$/m, '') };
};
export function runOne(cli, file, cwd, { rss = false, env = {} } = {}) {
  const work = cwd ?? fs.mkdtempSync(path.join(os.tmpdir(), 'mycel-diff-'));
  const argv = rss && process.platform === 'darwin' ? ['/usr/bin/time', ['-l', cli, 'run', file]] : [cli, ['run', file]];
  const r = spawnSync(argv[0], argv[1], { cwd: work, encoding: 'utf8', timeout: 20000, input: '', env: { ...process.env, ...env } });
  // A timeout kills /usr/bin/time, not the program it started: a server sample would live on and hold
  // its port for the next run (EADDRINUSE). Stop that leftover child of ours by its exact command line.
  if (rss && r.signal) {
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    spawnSync('pkill', ['-TERM', '-f', `${esc(cli)} run ${esc(file)}$`]);
  }
  if (!cwd) fs.rmSync(work, { recursive: true, force: true });
  const t = rss ? timeOut(r.stderr ?? '') : { stderr: r.stderr ?? '' };
  return { status: r.status, signal: r.signal, stdout: r.stdout ?? '', ...t };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(liteCli)) { console.error(`no light runtime at ${liteCli}: node lang/lite/build.mjs`); process.exit(2); }
  const rows = [];
  let same = 0, diff = 0, handed = 0, warmHits = 0, noCache = 0;
  const warmMisses = [];
  // a private compile cache: the first light run fills it (cold), the second must read it (warm) and match too
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mycel-diff-cache-'));
  const env = { MYCEL_CACHE_DIR: cacheDir, MYCEL_NODE_CLI: nodeCli };
  const noteRe = /^note: .*running it on the full runtime \(Node\)\n/m;
  for (const s of samples()) {
    const rel = path.relative(lang, s.file);
    if (args.only && !rel.includes(args.only)) continue;
    const n = runOne(nodeCli, s.file, s.cwd, { rss: !!args.rss });
    // cold and warm share one working directory (it is part of the cache key), emptied in between, so
    // the warm run really reads what the cold run stored; the debug line tells us it did
    const work = s.cwd ?? fs.mkdtempSync(path.join(os.tmpdir(), 'mycel-diff-'));
    const dbg = { ...env, MYCEL_LITE_CACHE_DEBUG: '1' };
    const cold = runOne(liteCli, s.file, work, { rss: !!args.rss, env: dbg });
    if (!s.cwd) { fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work); }
    const warm = runOne(liteCli, s.file, work, { rss: !!args.rss, env: dbg });
    if (!s.cwd) fs.rmSync(work, { recursive: true, force: true });
    for (const r of [cold, warm]) { r.hit = /^lite cache: .* hit=true/m.test(r.stderr); r.stderr = r.stderr.replace(/^lite cache: .*\n/m, ''); }
    // only successful compiles are stored: a program that fails to compile (habit lessons) is expected to miss
    const compileError = /^error \[E\d+\]/m.test(cold.stderr);
    if (warm.hit) warmHits++; else if (compileError) noCache++; else if (!noteRe.test(cold.stderr)) warmMisses.push(rel);
    const fellBack = noteRe.test(cold.stderr);
    const problems = [];
    for (const [label, l] of [['cold', cold], ['warm', warm]]) {
      if (n.status !== l.status) problems.push(`${label} exit node=${n.status} lite=${l.status}`);
      if (n.stdout !== l.stdout) {
        const a = n.stdout.split('\n'), b = l.stdout.split('\n'), i = a.findIndex((x, k) => x !== b[k]);
        problems.push(`${label} stdout line ${i + 1}: node=${JSON.stringify(a[i]?.slice(0, 160))} lite=${JSON.stringify(b[i]?.slice(0, 160))}`);
      }
      // stderr carries compile errors, panics and their Mycel stack traces: it must match too (minus the hand-over note)
      const le = l.stderr.replace(noteRe, '');
      if (!args['no-stderr'] && n.stderr !== le) {
        const a = n.stderr.split('\n'), b = le.split('\n'), i = a.findIndex((x, k) => x !== b[k]);
        problems.push(`${label} stderr line ${i + 1}: node=${JSON.stringify(a[i]?.slice(0, 160))} lite=${JSON.stringify(b[i]?.slice(0, 160))}`);
      }
    }
    const ok = !problems.length;
    if (ok) same++; else diff++;
    if (fellBack) handed++;
    rows.push({ file: rel, group: s.group, ok, fellBack, status: [n.status, cold.status, warm.status], node: { rss: n.rss, secs: n.secs }, lite: { rss: cold.rss, secs: cold.secs }, liteWarm: { rss: warm.rss, secs: warm.secs, hit: warm.hit } });
    if (!ok) console.log(`DIFF ${rel}\n  ${problems.join('\n  ')}`);
    else if (args.verbose) console.log(`same ${rel}${fellBack ? ' (handed to Node)' : ''}`);
  }
  fs.rmSync(cacheDir, { recursive: true, force: true });
  if (warmMisses.length) console.log(`warm run did not use the compile cache (${warmMisses.length}): ${warmMisses.join(', ')}`);

  console.log(`TOTAL=${rows.length} SAME=${same} DIFF=${diff} HANDED_TO_NODE=${handed} WARM_CACHE_HITS=${warmHits} COMPILE_ERRORS_NOT_CACHED=${noCache}`);
  if (args.json) fs.writeFileSync(args.json, JSON.stringify(rows, null, 1));
  process.exit(diff || warmMisses.length ? 1 : 0);
}
