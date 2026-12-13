// Makes the light runtime the default `mycel` in a staged release directory (M9):
//   <dir>/mycel[.exe]       -> renamed to mycel-node[.exe] (the Node SEA: every command, --npm, LSP, isolation...)
//   lite/out/mycel[.exe]    -> copied to <dir>/mycel[.exe] (runs `mycel run` / `myc file.myc`, hands the rest to mycel-node)
// myc / ply links or .cmd shims that point at `mycel` keep working unchanged. Run it on the staged bin directory of the
// tarball (work/tarball/mycel-<v>/bin), the .pkg root (usr/local/bin) or the Windows ZIP folder, before archiving.
//
//   node lang/lite/stage.mjs <bin-dir> [--lite=<light binary>] [--undo]
//
// --undo restores the Node binary as `mycel` (the rollback). Nothing outside <bin-dir> is touched.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
if (!dir) { console.error('usage: node lang/lite/stage.mjs <bin-dir> [--lite=<binary>] [--undo]'); process.exit(2); }
const exe = fs.existsSync(path.join(dir, 'mycel.exe')) || fs.existsSync(path.join(dir, 'mycel-node.exe')) ? '.exe' : '';
const mycel = path.join(dir, 'mycel' + exe), node = path.join(dir, 'mycel-node' + exe);
const isLite = (f) => fs.existsSync(f) && fs.readFileSync(f).includes(Buffer.from('mycel-lite'));

if (args.includes('--undo')) {
  if (!fs.existsSync(node)) { console.error(`${node} not found: nothing to undo`); process.exit(1); }
  if (fs.existsSync(mycel) && !isLite(mycel)) { console.error(`${mycel} is not the light runtime; refusing to overwrite it`); process.exit(1); }
  fs.rmSync(mycel, { force: true });
  fs.renameSync(node, mycel);
  console.log(`restored the Node CLI as ${mycel}`);
  process.exit(0);
}
const lite = opt('lite') ?? path.join(here, 'out', 'mycel' + exe);
if (!isLite(lite)) { console.error(`${lite} is not a light runtime build (node lang/lite/build.mjs)`); process.exit(1); }
if (isLite(mycel)) { console.error(`${mycel} is already the light runtime`); process.exit(1); }
if (!fs.existsSync(mycel)) { console.error(`${mycel} not found`); process.exit(1); }
if (fs.existsSync(node)) { console.error(`${node} already exists; refusing to overwrite it`); process.exit(1); }
fs.renameSync(mycel, node);
fs.copyFileSync(lite, mycel);
fs.chmodSync(mycel, 0o755);
console.log(`${mycel}: light runtime (${fs.statSync(mycel).size} B); ${node}: Node CLI (${fs.statSync(node).size} B)`);
