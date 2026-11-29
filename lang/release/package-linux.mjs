import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { checkArtifact } from './check-artifact.mjs';
import { checkReleaseLicense } from './license.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const work = path.join(here, 'work/linux');
const dist = path.join(here, 'dist');
const version = JSON.parse(fs.readFileSync(path.join(here, '../package.json'), 'utf8')).version;
const targets = ['x64', 'arm64'];
const root = `mycel-${version}`;
const archiveName = arch => `${root}-linux-${arch}.tar.gz`;
if (process.argv[2] === '--list') {
  console.log(targets.map(archiveName).join('\n'));
  process.exit(0);
}
const arches = process.argv.length > 2 ? process.argv.slice(2) : targets;
if (arches.some(arch => !targets.includes(arch))) throw new Error('Usage: node lang/release/package-linux.mjs [x64] [arm64]');
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
checkReleaseLicense();
fs.mkdirSync(dist, { recursive: true });
for (const arch of arches) {
  const receipt = JSON.parse(fs.readFileSync(path.join(work, `${arch}.json`), 'utf8'));
  const build = path.join(work, receipt.work);
  const compilerVersion = JSON.parse(fs.readFileSync(path.join(build, 'compiler/package.json'), 'utf8')).version;
  if (compilerVersion !== version) throw new Error(`${arch}: rebuild for ${version} before packaging`);
  const nodeDir = path.join(build, `node-v${receipt.nodeVersion}-linux-${arch}`);
  const binary = path.join(nodeDir, 'bin/node');
  if (receipt.arch !== arch || sha(binary) !== receipt.binarySha256) throw new Error(`${arch}: executable does not match verified build receipt`);
  const staging = fs.mkdtempSync(path.join(work, 'package-'));
  const stage = path.join(staging, root);
  fs.mkdirSync(path.join(stage, 'bin'), { recursive: true });
  const installed = path.join(stage, 'bin/mycel');
  fs.copyFileSync(binary, installed);
  fs.chmodSync(installed, 0o755);
  for (const name of ['myc', 'ply']) fs.symlinkSync('mycel', path.join(stage, 'bin', name));
  fs.cpSync(path.join(build, 'compiler/std'), path.join(stage, 'std'), { recursive: true });
  fs.copyFileSync(path.join(here, 'LICENSE.txt'), path.join(stage, 'LICENSE.txt'));
  fs.copyFileSync(path.join(nodeDir, 'LICENSE'), path.join(stage, 'NODE-LICENSE.txt'));
  const archive = archiveName(arch);
  const packaged = path.join(staging, archive);
  execFileSync('tar', ['-czf', packaged, '-C', staging, root], { env: { ...process.env, COPYFILE_DISABLE: '1' }, stdio: 'inherit' });
  checkArtifact(packaged);
  const hash = sha(packaged);
  fs.renameSync(packaged, path.join(dist, archive));
  fs.writeFileSync(path.join(dist, archive + '.sha256'), `${hash}  ${archive}\n`);
  console.log(`${hash}  ${archive}`);
}
