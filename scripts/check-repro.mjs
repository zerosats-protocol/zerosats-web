import { createHash } from 'node:crypto';
import { readdir, readFile, rm } from 'node:fs/promises';
import { resolve, relative, join } from 'node:path';
import { spawnSync } from 'node:child_process';

async function hashTree(folder) {
  const hash = createHash('sha256');
  const files = [];
  async function visit(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.name !== 'build-hash.json') files.push(path);
    }
  }
  await visit(folder);
  for (const path of files.sort()) {
    hash.update(relative(folder, path).replaceAll('\\', '/'));
    hash.update('\0');
    hash.update(await readFile(path));
    hash.update('\0');
  }
  return hash.digest('hex');
}
const root = process.cwd();
const a = resolve(root, '.repro-a');
const b = resolve(root, '.repro-b');
try {
  for (const output of [a, b]) {
    await rm(output, { recursive: true, force: true });
    const result = spawnSync(process.execPath, ['scripts/build.mjs', relative(root, output)], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, VITE_ZSAT_NETWORK: process.env.VITE_ZSAT_NETWORK ?? 'regtest' },
    });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  const first = await hashTree(a);
  const second = await hashTree(b);
  const manifestA = JSON.parse(await readFile(join(a, 'build-hash.json'), 'utf8'));
  const manifestB = JSON.parse(await readFile(join(b, 'build-hash.json'), 'utf8'));
  console.log(`Build A artifact SHA-256: ${first}`);
  console.log(`Build B artifact SHA-256: ${second}`);
  console.log(`Footer hash A: ${manifestA.artifactHash}`);
  console.log(`Footer hash B: ${manifestB.artifactHash}`);
  if (first !== second || manifestA.artifactHash !== first || manifestB.artifactHash !== second) {
    console.error('Reproducibility check failed: output tree hashes differ.');
    process.exitCode = 1;
  } else {
    console.log('Reproducibility check passed.');
  }
} finally {
  await rm(a, { recursive: true, force: true });
  await rm(b, { recursive: true, force: true });
}
