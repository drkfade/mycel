import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { checkArtifact } from './check-artifact.mjs';
import { checkReleaseLicense } from './license.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lang = path.dirname(here);
const work = path.join(here, 'work/linux');
const dist = path.join(here, 'dist');
const version = JSON.parse(fs.readFileSync(path.join(lang, 'package.json'), 'utf8')).version;
const targets = ['x64', 'arm64'];
const machines = { x64: 62, arm64: 183 };
const zigTargets = { x64: 'x86_64-linux-musl', arm64: 'aarch64-linux-musl' };
const root = `mycel-${version}`;
const archiveName = arch => `${root}-linux-${arch}.tar.gz`;
if (process.argv[2] === '--list') {
  console.log(targets.map(archiveName).join('\n'));
  process.exit(0);
}
const rawArgs = process.argv.slice(2);
const liteOverrides = {};
const archesArg = [];
for (const a of rawArgs) {
  const m = /^--lite-(x64|arm64)=(.+)$/.exec(a);
  if (m) liteOverrides[m[1]] = path.resolve(m[2]);
  else archesArg.push(a);
}
const arches = archesArg.length ? archesArg : targets;
if (arches.some(arch => !targets.includes(arch))) throw new Error('Usage: node lang/release/package-linux.mjs [x64] [arm64] [--lite-x64=<path>] [--lite-arm64=<path>]');
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function findZig() {
  if (process.env.ZIG && fs.existsSync(process.env.ZIG)) return process.env.ZIG;
  const w = spawnSync('which', ['zig'], { encoding: 'utf8' });
  if (w.status === 0 && w.stdout.trim()) return w.stdout.trim();
  return null;
}

function buildLiteLinux(arch) {
  const override = liteOverrides[arch] ?? process.env[`MYCEL_LITE_${arch.toUpperCase()}`];
  if (override) return path.resolve(override);
  if (fs.existsSync(path.join(lang, 'node_modules/typescript/bin/tsc'))) {
    execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'], { cwd: lang, stdio: 'inherit' });
  }
  const out = path.join(work, `lite-linux-${arch}`);
  if (process.platform === 'linux' && process.arch === arch) {
    execFileSync(process.execPath, [path.join(lang, 'lite/build.mjs'), `--out=${out}`], { cwd: lang, stdio: 'inherit' });
    return out;
  }
  const zig = findZig();
  if (!zig) throw new Error(`Cannot build Linux ${arch} light runtime on ${process.platform}-${process.arch}: install zig or pass ZIG=/path/to/zig or --lite-${arch}=<path>`);
  fs.mkdirSync(work, { recursive: true });
  const zigCc = path.join(work, 'zig-cc.sh');
  fs.writeFileSync(zigCc, `#!/bin/sh\nexec "${zig}" cc "$@"\n`, { mode: 0o755 });
  execFileSync(process.execPath, [path.join(lang, 'lite/build.mjs'), `--target=${zigTargets[arch]}`, `--cc=${zigCc}`, `--out=${out}`], { cwd: lang, stdio: 'inherit' });
  return out;
}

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
  const liteBinary = buildLiteLinux(arch);
  const elf = fs.readFileSync(liteBinary);
  if (!elf.subarray(0, 6).equals(Buffer.from([0x7f, 69, 76, 70, 2, 1])) || elf.readUInt16LE(18) !== machines[arch]) {
    throw new Error(`${arch}: expected a 64-bit little-endian Linux ${arch} ELF for light runtime (${liteBinary})`);
  }
  checkArtifact(liteBinary);
  const staging = fs.mkdtempSync(path.join(work, 'package-'));
  const stage = path.join(staging, root);
  const stageBin = path.join(stage, 'bin');
  fs.mkdirSync(stageBin, { recursive: true });
  const installed = path.join(stageBin, 'mycel');
  fs.copyFileSync(binary, installed);
  fs.chmodSync(installed, 0o755);
  for (const name of ['myc', 'ply']) fs.symlinkSync('mycel', path.join(stageBin, name));
  execFileSync(process.execPath, [path.join(lang, 'lite/stage.mjs'), stageBin, `--lite=${liteBinary}`], { cwd: lang, stdio: 'inherit' });
  checkArtifact(path.join(stageBin, 'mycel'));
  checkArtifact(path.join(stageBin, 'mycel-node'));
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
