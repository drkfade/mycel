'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { build } = require('./compiler.cjs');

const root = path.resolve(__dirname, '../..');
const mycel = path.join(root, 'lang/bin/mycel');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mycel-native-test-'));
const asan = process.env.OLX_NATIVE_ASAN === '1';
const run = (cmd, args, cwd) => cp.spawnSync(cmd, args, { encoding: 'utf8', cwd, timeout: 15000 });

try {
  const inlineCases = [
    ['arithmetic', 'fn add(x: Int, y: Int) -> Int { return x + y }\nprint(add(20, 22))\n'],
    ['branch', 'fn f(n: Int) -> Int { if n < 2 { return 10 } else { return n * 3 } }\nprint(f(5))\n'],
    ['bool', 'print(2 < 3 and true)\n'],
    ['string', 'let s = "hello"\nprint(f"{s.upper()} {s.length}")\n'],
    ['list_map', 'let xs = [1, 2, 3].map((x) => x * 2)\nlet m = {"a": 1}\nprint(xs, m.getOr("b", 99))\n'],
    ['m3_round4', 'let total = 42\nshow total\nlet xs = [10, 20, 30]\nxs.swap(0, 2)\nxs.swap()\nprint(xs, (1, "a").swap(), 20%, 10 *% 200)\n'],
    ['m4_ranges', '# mycel: ranges=inclusive\nlet neg = (-2..100).toArray()\nprint(neg.length, neg[0], neg[-1])\nlet h = (1..100).toArray()\nprint(h.length, h[0], h[-1])\nlet xs = ["a", "b", "c"]\nfor i in xs.indices { write(f"{i}:{xs[i]} ") }\nprint("")\nprint((5..1).toArray(), (1..3).reversed(), 9 in 1..9, 10 in 1..9)\nlet w = when 9 { 1..9 => "in", _ => "out" }\nprint(w)\n'],
    ['fibonacci', fs.readFileSync(path.join(root, 'lang/bench/native/fib.myc'), 'utf8')],
  ];
  for (const [name, source] of inlineCases) {
    const file = path.join(dir, `${name}.myc`);
    const exe = path.join(dir, name);
    fs.writeFileSync(file, source);
    build(file, exe, { asan });
    const j = run(mycel, ['run', file], dir);
    const a = run(exe, [], dir);
    assert.equal(j.status, 0, j.stderr);
    assert.equal(a.status, 0, a.stderr);
    assert.equal(a.stdout, j.stdout, name);
  }

  // Overflow check
  const ovFile = path.join(dir, 'overflow.myc');
  fs.writeFileSync(ovFile, 'print(9223372036854775807 + 1)');
  build(ovFile, path.join(dir, 'overflow'), { asan });
  const ov = run(path.join(dir, 'overflow'), [], dir);
  assert.notEqual(ov.status, 0);
  assert.match(ov.stderr, /integer overflow/);

  // Differential check across tour + core samples
  const diffFiles = [
    ...fs.readdirSync(path.join(root, 'lang/examples/tour'))
      .filter(x => x.endsWith('.olx') && !['06_async.olx', '12_select.olx'].includes(x))
      .sort()
      .map(x => path.join(root, 'lang/examples/tour', x)),
    ...fs.readdirSync(path.join(root, 'lang/learn/samples'))
      .filter(x => x.endsWith('.myc') && x !== '15_web.myc')
      .sort()
      .map(x => path.join(root, 'lang/learn/samples', x)),
  ];

  let passed = 0;
  for (let i = 0; i < diffFiles.length; i++) {
    const file = diffFiles[i];
    const exe = path.join(dir, `diff_${i}`);
    const wJs = path.join(dir, `wjs_${i}`);
    const wNat = path.join(dir, `wnat_${i}`);
    fs.mkdirSync(wJs, { recursive: true });
    fs.mkdirSync(wNat, { recursive: true });
    build(file, exe, { asan });
    const j = run(mycel, ['run', file], wJs);
    const a = run(exe, [], wNat);
    assert.equal(j.status, 0, `${file}: ${j.stderr}`);
    assert.equal(a.status, 0, `${file}: ${a.stderr}`);
    assert.equal(a.stdout, j.stdout, path.relative(root, file));
    passed++;
  }
  console.log(`native checks: ${inlineCases.length} inline + ${passed} differential cases + overflow passed${asan ? ' (ASan)' : ''}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
