import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve, relative, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkEntryGzipBudget } from './entry-gzip-budget.mjs';
import { REQUIRED_VALIDATOR_COMMIT, assertValidatorCommit, assertValidatorExports } from './validator-exports.mjs';
const configuredNetwork = process.env.VITE_ZSAT_NETWORK;
if (!['mainnet', 'signet', 'regtest', 'rehearsal'].includes(configuredNetwork)) {
  throw new TypeError('Production build requires VITE_ZSAT_NETWORK (mainnet, signet, regtest or rehearsal).');
}
// The rehearsal has no built-in origin: without one its wallet never opens (src/node/official-origin.ts).
if (configuredNetwork === 'rehearsal' && !process.env.ZSAT_EXTRA_SIGNET_ORIGINS?.trim()) {
  throw new TypeError('A rehearsal build requires ZSAT_EXTRA_SIGNET_ORIGINS, the origin of its own site.');
}
await assertValidatorExports();
if (configuredNetwork === 'regtest' && !process.env.WEB_VALIDATOR_REF) {
  console.warn('WEB_VALIDATOR_REF is unset; skipping validator commit check for regtest build.');
} else {
  await assertValidatorCommit({ requiredRef: REQUIRED_VALIDATOR_COMMIT });
}

const root = process.cwd();
const outDir = resolve(process.argv[2] ?? 'dist');
const hash = createHash('sha256');
async function filesIn(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) files.push(...await filesIn(path));
    else files.push(path);
  }
  return files;
}
const inputs = [...await filesIn(resolve(root, 'src')), ...await filesIn(resolve(root, 'public')),
  resolve(root, 'index.html'), resolve(root, 'vite.config.ts'), resolve(root, 'package.json'),
  resolve(root, 'package-lock.json'), resolve(root, 'scripts/build.mjs'),
  resolve(root, 'scripts/entry-gzip-budget.mjs'), resolve(root, 'scripts/validator-exports.mjs')];
for (const path of inputs.sort()) {
  hash.update(relative(root, path).replaceAll('\\', '/'));
  hash.update('\0');
  hash.update(await readFile(path));
  hash.update('\0');
}
const buildHash = hash.digest('hex');
const result = spawnSync(process.execPath, [
  'node_modules/vite/bin/vite.js',
  'build',
  '--outDir',
  relative(root, outDir),
], {
  cwd: root, stdio: 'inherit', env: { ...process.env },
});
if (result.status !== 0) process.exit(result.status ?? 1);

if (process.env.ZSAT_ROUTER_MODE === 'hash') {
  const indexPath = join(outDir, 'index.html');
  const indexHtml = await readFile(indexPath, 'utf8');
  const classicIndexHtml = indexHtml
    .replaceAll(' type="module"', '')
    .replaceAll(' crossorigin', '')
    .replace(/<script src=(['"][^'"]+['"])(\s*)><\/script>/g, '<script defer src=$1$2></script>');
  await writeFile(indexPath, classicIndexHtml);
}

if (process.env.ZSAT_ROUTER_MODE !== 'hash') {
  await checkEntryGzipBudget(outDir);
}

const artifactHash = createHash('sha256');
async function outputFiles(folder) {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) files.push(...await outputFiles(path));
    else if (entry.name !== 'build-hash.json') files.push(path);
  }
  return files;
}
let builtFiles = (await outputFiles(outDir)).sort();
const forbiddenProductionMarkers = process.env.ZSAT_ROUTER_MODE === 'hash'
  ? []
  : [
    '__zsatMockControls',
    'installMockDevelopmentControls',
    'simulateSelectedLotRace',
    'demo-example-listing-',
    'data-demo-stage-switch',
    // Regtest plugin and runtime literals that survive minification (independent review W7).
    'loopback requests only',
    'unknown regtest API route',
    'derivationSignature',
  ];
for (const path of builtFiles.filter((filePath) => /\.(js|html|css)$/.test(filePath))) {
  const source = await readFile(path, 'utf8');
  const forbiddenMarker = forbiddenProductionMarkers.find((marker) => source.includes(marker));
  if (forbiddenMarker) {
    throw new Error(`Production artifact contains development-only marker: ${forbiddenMarker}`);
  }
}
if (process.env.ZSAT_ROUTER_MODE === 'hash') {
  const previewHeadersPath = join(outDir, '_headers');
  try {
    await unlink(previewHeadersPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  builtFiles = (await outputFiles(outDir)).sort();
  if (builtFiles.includes(previewHeadersPath)) {
    throw new Error('Preview artifact must not contain Netlify _headers.');
  }
}
if (process.env.ZSAT_ROUTER_MODE === 'hash') {
  const javascript = (await Promise.all(builtFiles
    .filter((filePath) => filePath.endsWith('.js'))
    .map((filePath) => readFile(filePath, 'utf8')))).join('\n');
  if (!javascript.includes('data-demo-stage-switch')) {
    throw new Error('Preview artifact is missing the demo stage switch.');
  }
} else {
  const assetDirectory = join(outDir, 'assets');
  const javascriptFiles = builtFiles.filter((filePath) => filePath.endsWith('.js'));
  const javascript = (await Promise.all(javascriptFiles.map((filePath) => readFile(filePath, 'utf8'))))
    .join('\n');
  const indexHtml = await readFile(join(outDir, 'index.html'), 'utf8');
  const entryAssetPath = /<script[^>]+src=["']([^"']+)["']/u.exec(indexHtml)?.[1];
  if (!entryAssetPath) throw new Error('Production artifact is missing its JavaScript entry point.');
  const entryFileName = entryAssetPath.split('/').at(-1);
  const entryPath = join(assetDirectory, entryFileName);
  const entrySource = await readFile(entryPath, 'utf8');
  if (entrySource.includes('<article data-doc-id=')) {
    throw new Error('Production entry bundle must not contain documentation HTML.');
  }
  // One chunk per chapter and documentation language: the languages are the folders of content/docs.
  const documentLanguages = (await readdir(join(root, 'content', 'docs'), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory());
  const chapterIds = ['abstract', 'principles', 'guide', 'design', 'minting', 'market', 'nodes', 'vouchers', 'risks',
    'reference', 'prior-art'];
  for (const chapterPrefix of chapterIds) {
    // Chapter chunks are named <chapter>-<8-character hash>.js; other modules such as market-policy or
    // market-settlement-browser share the prefix but not this exact shape.
    const chapterChunkName = new RegExp(`^${chapterPrefix}-[A-Za-z0-9_-]{8}\\.js$`, 'u');
    const chapterChunks = javascriptFiles.filter((filePath) => (
      chapterChunkName.test(filePath.slice(assetDirectory.length + 1))
    ));
    if (chapterChunks.length !== documentLanguages.length) {
      throw new Error(`Production must contain one ${chapterPrefix} chunk for each supported language.`);
    }
  }
  // The documentation's text may name the libraries it credits (the prior-art chapter does); only code outside the
  // chapter chunks counts as runtime code.
  const isChapterChunk = (filePath) => chapterIds.some((chapterId) => new RegExp(
    `^${chapterId}-[A-Za-z0-9_-]{8}\\.js$`, 'u').test(filePath.slice(assetDirectory.length + 1)));
  const runtimeJavascript = (await Promise.all(javascriptFiles.filter((filePath) => !isChapterChunk(filePath))
    .map((filePath) => readFile(filePath, 'utf8')))).join('\n');
  if (/markdown-it|katex/iu.test(runtimeJavascript)) {
    throw new Error('Production JavaScript contains markdown-it or KaTeX runtime code.');
  }
}
for (const path of builtFiles) {
  artifactHash.update(relative(outDir, path).replaceAll('\\', '/'));
  artifactHash.update('\0');
  artifactHash.update(await readFile(path));
  artifactHash.update('\0');
}
const digest = artifactHash.digest('hex');
await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, 'build-hash.json'), `${JSON.stringify({ artifactHash: digest, sourceHash: buildHash }, null, 2)}\n`);
console.log(`Build source hash: ${buildHash}`);
console.log(`Artifact tree hash: ${digest}`);
