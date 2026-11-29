// Cross-build either Linux ELF (or both) with the same Node release and SEA settings as Windows.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { bundle } from './bundle.mjs';
import { checkArtifact } from './check-artifact.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lang = path.dirname(here);
const nodeVersion = '24.13.0';
// Marco Ippolito, from nodejs/release-keys. Match build-windows.mjs.
const signer = 'CC68F5A3106FF448322E48ED27F5E38D5B0A215F';
const machines = { x64: 62, arm64: 183 };
const selected = process.argv.slice(2);
const arches = selected.length ? selected : Object.keys(machines);
if (new Set(arches).size !== arches.length || arches.some(arch => !Object.hasOwn(machines, arch))) {
  throw new Error('Usage: node lang/release/build-linux.mjs [x64] [arm64]');
}
if (process.version !== 'v' + nodeVersion) throw new Error('Build with Node ' + nodeVersion);

const parent = path.join(here, 'work/linux');
fs.mkdirSync(parent, { recursive: true });
// Build in a fresh directory so a failed run cannot stamp a partial executable as ready to package.
const work = fs.mkdtempSync(path.join(parent, 'build-'));
const run = (cmd, args, cwd = work) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const install = cwd => run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--cache', path.join(parent, 'npm-cache')], cwd);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

const tools = path.join(work, 'tools');
fs.mkdirSync(tools);
fs.writeFileSync(path.join(tools, 'package.json'), JSON.stringify({ private: true, dependencies: { openpgp: '6.3.2', postject: '1.0.0-alpha.6' } }));
install(tools);
const pgp = await import(pathToFileURL(path.join(tools, 'node_modules/openpgp/dist/node/openpgp.mjs')));
const base = `https://nodejs.org/download/release/v${nodeVersion}/`;
const [cleartext, unsigned, armoredKey] = await Promise.all([
  download(base + 'SHASUMS256.txt.asc'),
  download(base + 'SHASUMS256.txt'),
  download(`https://raw.githubusercontent.com/nodejs/release-keys/HEAD/keys/${signer}.asc`),
]);
const key = await pgp.readKey({ armoredKey: armoredKey.toString('utf8') });
if (key.getFingerprint().toUpperCase() !== signer) throw new Error('Unexpected Node release signing key fingerprint');
const message = await pgp.readCleartextMessage({ cleartextMessage: cleartext.toString('utf8') });
const verified = await pgp.verify({ message, verificationKeys: key });
if (verified.signatures.length !== 1) throw new Error('Expected exactly one release signature');
await verified.signatures[0].verified;
const normalize = s => s.replace(/\r\n/g, '\n').trimEnd();
if (normalize(verified.data) !== normalize(unsigned.toString('utf8'))) throw new Error('Unsigned checksum file differs from signed data');
const checksums = new Map(normalize(verified.data).split('\n').map(line => {
  const [hash, filename] = line.trim().split(/\s+/);
  return [filename, hash];
}));
console.log(`Verified Node release signature ${signer}`);

const compiler = path.join(work, 'compiler');
fs.mkdirSync(compiler);
for (const name of ['src', 'std', 'lsp', 'tools', 'bridges', 'package.json', 'tsconfig.json']) {
  fs.cpSync(path.join(lang, name), path.join(compiler, name), { recursive: true });
}
install(compiler);
run('npm', ['run', 'build'], compiler);
const script = path.join(work, 'mycel.cjs');
fs.writeFileSync(script, bundle(compiler));
checkArtifact(script);
const config = { main: 'mycel.cjs', output: 'mycel.blob', disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false, execArgvExtension: 'none' };
fs.writeFileSync(path.join(work, 'sea-config.json'), JSON.stringify(config));
run(process.execPath, ['--experimental-sea-config', 'sea-config.json']);
const blob = path.join(work, config.output);
const blobBytes = fs.readFileSync(blob);
const fuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

for (const arch of arches) {
  const nodeDir = `node-v${nodeVersion}-linux-${arch}`;
  const archive = nodeDir + '.tar.gz';
  const expected = checksums.get(archive);
  if (!/^[a-f0-9]{64}$/.test(expected ?? '')) throw new Error(`Signed checksum for ${archive} missing`);
  const bytes = await download(base + archive);
  if (sha(bytes) !== expected) throw new Error(`${archive}: Node SHA-256 mismatch`);
  console.log(`Verified ${archive} SHA-256 ${expected}`);
  fs.writeFileSync(path.join(work, archive), bytes);
  run('tar', ['-xzf', archive, `${nodeDir}/bin/node`, `${nodeDir}/LICENSE`]);
  const binary = path.join(work, nodeDir, 'bin/node');
  run(process.execPath, [path.join(tools, 'node_modules/postject/dist/cli.js'), binary, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', fuse]);
  const elf = fs.readFileSync(binary);
  if (!elf.subarray(0, 6).equals(Buffer.from([0x7f, 69, 76, 70, 2, 1])) || elf.readUInt16LE(18) !== machines[arch]) {
    throw new Error(`Expected a 64-bit little-endian Linux ${arch} ELF`);
  }
  if (!elf.includes(blobBytes) || !elf.includes(Buffer.from(fuse + ':1'))) throw new Error(`${arch}: SEA injection missing`);
  checkArtifact(binary);
  const receipt = { arch, nodeVersion, signer, nodeSha256: expected, binarySha256: sha(elf), blobSha256: sha(blobBytes), work: path.basename(work) };
  const pending = path.join(work, `${arch}.json`);
  fs.writeFileSync(pending, JSON.stringify(receipt, null, 2) + '\n');
  fs.renameSync(pending, path.join(parent, `${arch}.json`));
  console.log(`Built Linux ${arch} SEA: ${binary}`);
}
