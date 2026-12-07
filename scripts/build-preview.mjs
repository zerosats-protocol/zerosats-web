import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const result = spawnSync(process.execPath, ['scripts/build.mjs', 'dist-preview'], {
  cwd: process.cwd(),
  stdio: 'inherit',
  env: {
    ...process.env,
    ZSAT_ROUTER_MODE: 'hash',
    VITE_ZSAT_NETWORK: process.env.VITE_ZSAT_NETWORK ?? 'regtest',
  },
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const fontCheck = spawnSync(process.execPath, ['scripts/check-preview-fonts.mjs'], {
  cwd: process.cwd(),
  stdio: 'inherit',
  env: process.env,
});

if (fontCheck.status !== 0) {
  process.exit(fontCheck.status ?? 1);
}

const artifactCheck = spawnSync(process.execPath, ['scripts/check-preview-artifact.mjs'], {
  cwd: process.cwd(),
  stdio: 'inherit',
  env: process.env,
});

if (artifactCheck.status !== 0) {
  process.exit(artifactCheck.status ?? 1);
}
