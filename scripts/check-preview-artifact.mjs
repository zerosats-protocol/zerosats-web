import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const outputDirectory = resolve('dist-preview');
const assetDirectory = resolve(outputDirectory, 'assets');
const indexHtml = await readFile(resolve(outputDirectory, 'index.html'), 'utf8');
const assetFiles = await readdir(assetDirectory);
const javascriptFiles = assetFiles.filter((filename) => filename.endsWith('.js')).sort();
const scriptTag = indexHtml.match(/<script\b[^>]*src=["'][^"']+["'][^>]*>/iu)?.[0] ?? '';
async function readOutputFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const fileContents = await Promise.all(entries.map(async (entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? readOutputFiles(path) : readFile(path, 'utf8');
  }));
  return fileContents.flat();
}
const previewContents = (await readOutputFiles(outputDirectory)).join('\n');

assert.doesNotMatch(indexHtml, /\btype\s*=\s*["']module["']/iu);
assert.doesNotMatch(indexHtml, /\bcrossorigin\b/iu);
assert.match(scriptTag, /\bdefer\b/iu);
assert.equal(javascriptFiles.length, 1);

const [bundleFile] = javascriptFiles;
const javascript = await readFile(resolve(assetDirectory, bundleFile), 'utf8');
assert.ok(indexHtml.includes(`./assets/${bundleFile}`));
assert.doesNotMatch(javascript, /\bimport\s*\(/u);
assert.ok(javascript.includes('data-demo-stage-switch'));
assert.ok(javascript.includes('data-doc-id='));
// The documentation text may name the libraries it credits (the prior-art chapter does): only code is checked.
const javascriptWithoutDocumentText = javascript.replace(/<article data-doc-id=[\s\S]*?<\/article>/gu, '');
assert.doesNotMatch(javascriptWithoutDocumentText, /markdown-it|katex/iu);
assert.doesNotMatch(previewContents.replace(/<article data-doc-id=[\s\S]*?<\/article>/gu, ''), /circomlibjs|blake-hash/iu);

console.log(`Preview artifact checks passed: ${bundleFile} is the only JavaScript bundle.`);
