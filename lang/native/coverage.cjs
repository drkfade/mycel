'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const { build } = require('./compiler.cjs');

const root = path.resolve(__dirname, '..');
const mycel = path.join(root, 'bin/mycel');

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const programs = [];
// 1. examples/tour/*.olx
for (const f of walk(path.join(root, 'examples/tour')).filter(x => x.endsWith('.olx')).sort()) {
  programs.push({ group: 'tour', file: f, cwd: path.dirname(f) });
}
// 2. examples projects
for (const proj of ['calc', 'todo', 'api', 'notes', 'tensor/tiny_gpt']) {
  const dir = path.join(root, 'examples', proj);
  const mainOlx = path.join(dir, 'src/main.olx');
  const mainMyc = path.join(dir, 'src/main.myc');
  const f = fs.existsSync(mainOlx) ? mainOlx : mainMyc;
  if (fs.existsSync(f)) programs.push({ group: 'examples', file: f, cwd: dir });
}
// 3. learn/samples/*.myc
for (const f of fs.readdirSync(path.join(root, 'learn/samples')).filter(x => x.endsWith('.myc')).sort()) {
  programs.push({ group: 'learn-core', file: path.join(root, 'learn/samples', f), cwd: path.join(root, 'learn/samples') });
}
// 4. learn/samples/ai/*.myc
for (const f of fs.readdirSync(path.join(root, 'learn/samples/ai')).filter(x => x.endsWith('.myc')).sort()) {
  programs.push({ group: 'learn-ai', file: path.join(root, 'learn/samples/ai', f), cwd: path.join(root, 'learn/samples/ai') });
}
// 5. learn/samples/switch/*/*.myc (excluding 05_habit_* which are intentional error examples)
for (const f of walk(path.join(root, 'learn/samples/switch')).filter(x => x.endsWith('.myc') && !path.basename(x).startsWith('05_habit_')).sort()) {
  programs.push({ group: 'learn-switch', file: f, cwd: path.dirname(f) });
}

const asan = process.env.OLX_NATIVE_ASAN === '1';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mycel-cov-'));
let pass = 0, buildFail = 0, cFail = 0, runFail = 0, diffFail = 0, jsFail = 0;
const failures = [];

try {
  for (let i = 0; i < programs.length; i++) {
    const { group, file, cwd } = programs[i];
    const rel = path.relative(root, file);
    const workJs = path.join(dir, `js_${i}`);
    const workNat = path.join(dir, `nat_${i}`);
    fs.mkdirSync(workJs, { recursive: true });
    fs.mkdirSync(workNat, { recursive: true });

    const j = cp.spawnSync(mycel, ['run', file], { cwd: group === 'examples' ? cwd : workJs, encoding: 'utf8', timeout: 5000 });
    if (j.status !== 0) {
      jsFail++;
      failures.push({ rel, stage: 'js-run', msg: (j.stderr || j.stdout || '').trim().split('\n')[0] });
      continue;
    }

    const exe = path.join(dir, `app_${i}`);
    try {
      build(file, exe, { asan });
    } catch (e) {
      const msg = e.message || String(e);
      if (msg.startsWith('C compiler failed:')) {
        cFail++;
        const line = msg.split('\n').find(l => /error:/.test(l)) || msg.split('\n')[1] || msg;
        failures.push({ rel, stage: 'c-compile', msg: line.trim() });
      } else {
        buildFail++;
        failures.push({ rel, stage: 'lower', msg: msg.split('\n')[0].trim() });
      }
      continue;
    }

    const n = cp.spawnSync(exe, [], { cwd: group === 'examples' ? cwd : workNat, encoding: 'utf8', timeout: 5000 });
    if (n.status !== 0) {
      runFail++;
      failures.push({ rel, stage: 'native-run', msg: `exit=${n.status} ${(n.stderr || '').trim().split('\n')[0]}` });
      continue;
    }
    if (n.stdout !== j.stdout) {
      diffFail++;
      failures.push({ rel, stage: 'diff', msg: `native=${JSON.stringify(n.stdout.slice(0, 80))} vs js=${JSON.stringify(j.stdout.slice(0, 80))}` });
      continue;
    }
    pass++;
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`TOTAL=${programs.length} PASS=${pass} JS_FAIL=${jsFail} LOWER_FAIL=${buildFail} C_FAIL=${cFail} RUN_FAIL=${runFail} DIFF_FAIL=${diffFail}`);
for (const f of failures) {
  console.log(`[${f.stage}] ${f.rel}: ${f.msg}`);
}
