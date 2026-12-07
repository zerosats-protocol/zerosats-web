import { readdir, readFile } from 'node:fs/promises';
import { basename, join, resolve, relative } from 'node:path';

const forbiddenTerms = [
  'regtest-plugin',
  'regtest-runtime',
  'seedHexFromSignature',
  '/api/regtest',
];
// The mock wallet's development controls exist only in demo builds (dev server, single-file preview); a production
// build (dist) must not carry them.
const productionOnlyForbiddenTerms = [
  '__zsatMockControls',
  'setAvailableZsat',
  'setVoucherCount',
  'testMintStartHeight',
  'replayMintBlocksWithTestConfiguration',
];
const DEMO_OUTPUT_DIRECTORY = 'dist-preview';
const outputDirectories = process.argv.slice(2).length > 0
  ? process.argv.slice(2).map((outputDirectory) => resolve(outputDirectory))
  : [resolve('dist'), resolve('dist-preview')];
const matches = [];

for (const outputDirectory of outputDirectories) {
  const demoBuild = basename(outputDirectory) === DEMO_OUTPUT_DIRECTORY;
  await scanDirectory(outputDirectory, demoBuild ? forbiddenTerms : [...forbiddenTerms, ...productionOnlyForbiddenTerms]);
}

if (matches.length > 0) {
  console.error('Regtest-only material found in build artifacts:');
  for (const match of matches) {
    console.error(`${match.filePath}: ${match.term}`);
  }
  process.exitCode = 1;
} else {
  console.log(`No regtest-only markers found in ${outputDirectories.map((path) => relative(process.cwd(), path)).join(', ')}.`);
}

async function scanDirectory(directoryPath, terms) {
  const entries = await readdir(directoryPath, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      await scanDirectory(entryPath, terms);
      continue;
    }
    const contents = await readFile(entryPath);
    const artifactText = contents.toString('utf8');
    for (const term of terms) {
      if (artifactText.includes(term)) {
        matches.push({ filePath: relative(process.cwd(), entryPath), term });
      }
    }
  }
}
