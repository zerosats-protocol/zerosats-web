import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const fontAssetDirectory = resolve('src/fonts/assets');
const previewAssetDirectory = resolve('dist-preview/assets');
const allowedPrefixes = ['jetbrains-', 'noto-sans-', 'titillium-', 'zh-cn-'];
const expectedFontFiles = (await readdir(fontAssetDirectory))
  .filter((filename) => allowedPrefixes.some((prefix) => filename.startsWith(prefix)))
  .sort();
const actualFontFiles = (await readdir(previewAssetDirectory))
  .filter((filename) => filename.endsWith('.woff2'))
  .map((filename) => filename.replace(/-[A-Za-z0-9_-]{8}\.woff2$/, '.woff2'))
  .sort();

assert.deepEqual(actualFontFiles, expectedFontFiles);
console.log(`Preview font list passed: ${actualFontFiles.join(', ')}`);
