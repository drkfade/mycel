// Run the existing compiler suite in the private build snapshot, preserving repo examples/site.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const lang = path.dirname(here);
const compiler = path.join(here, 'work/compiler');
for (const name of ['tests', 'examples', 'bin', 'web', 'compare', 'packages', 'ai', 'bridges']) {
  const dest = path.join(compiler, name);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(path.join(lang, name), dest, { recursive: true });
}
fs.cpSync(path.join(lang, '../site/public/mycel/play'), path.join(here, 'work/site/public/mycel/play'), { recursive: true });
fs.rmSync(path.join(here, 'work/site/public/mycel/packages'), { recursive: true, force: true });
fs.cpSync(path.join(lang, '../site/public/mycel/packages'), path.join(here, 'work/site/public/mycel/packages'), { recursive: true });
// bridge_java.test.ts resolves fixtures at <snapshot root>/lang/bridges
fs.rmSync(path.join(here, 'work/lang/bridges'), { recursive: true, force: true });
fs.cpSync(path.join(lang, 'bridges'), path.join(here, 'work/lang/bridges'), { recursive: true });
// native/test.cjs resolves <snapshot root>/lang/{bin,bench,examples,learn}: mirror them (the compiled tree by symlink).
for (const name of ['bin', 'examples']) {
  const link = path.join(here, 'work/lang', name);
  fs.rmSync(link, { recursive: true, force: true });
  fs.symlinkSync(path.join(compiler, name), link);
}
for (const name of ['bench', 'learn']) {
  const dest = path.join(here, 'work/lang', name);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(path.join(lang, name), dest, { recursive: true });
}
execFileSync('npm', ['run', 'build'], { cwd: compiler, stdio: 'inherit' });
const home = path.join(here, 'work/regression-home'); fs.mkdirSync(home, { recursive: true });
// Run every unchanged test, including pre-existing fixture disagreements.
execFileSync(process.execPath, ['tests/run-built.mjs'], {
  cwd: compiler, env: { ...process.env, HOME: home }, stdio: 'inherit',
});
