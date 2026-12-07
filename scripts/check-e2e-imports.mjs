import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const projectRoot = process.cwd();
const sourceExtensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

export async function findVirtualImportChains(e2eRoot, sourceRoot) {
  const resolvedE2eRoot = path.resolve(e2eRoot);
  const resolvedSourceRoot = path.resolve(sourceRoot);
  const displayRoot = commonDirectory(resolvedE2eRoot, resolvedSourceRoot);
  const entryFiles = await collectSourceFiles(resolvedE2eRoot);
  const reportedChains = new Set();
  const violations = [];

  async function visitFile(filePath, importChain, activeFiles) {
    const absoluteFile = path.resolve(filePath);
    if (activeFiles.has(absoluteFile)) {
      return;
    }

    const nextActiveFiles = new Set(activeFiles);
    nextActiveFiles.add(absoluteFile);
    const sourceText = await readFile(absoluteFile, 'utf8');
    const sourceFile = ts.createSourceFile(
      absoluteFile,
      sourceText,
      ts.ScriptTarget.Latest,
      true,
      scriptKindFor(absoluteFile),
    );

    for (const moduleSpecifier of collectModuleSpecifiers(sourceFile)) {
      if (moduleSpecifier.startsWith('virtual:')) {
        const chain = [...importChain, `'${moduleSpecifier}'`];
        const formattedChain = chain.map((entry) => displayPath(entry, displayRoot)).join(' → ');
        if (!reportedChains.has(formattedChain)) {
          reportedChains.add(formattedChain);
          violations.push(formattedChain);
        }
        continue;
      }

      if (!moduleSpecifier.startsWith('.')) {
        continue;
      }

      const importedFile = await resolveLocalImport(absoluteFile, moduleSpecifier);
      if (!importedFile) {
        throw new Error(`Cannot resolve local import '${moduleSpecifier}' from ${displayPath(absoluteFile)}.`);
      }

      if (isWithin(importedFile, resolvedE2eRoot) || isWithin(importedFile, resolvedSourceRoot)) {
        await visitFile(importedFile, [...importChain, importedFile], nextActiveFiles);
      }
    }
  }

  for (const entryFile of entryFiles) {
    await visitFile(entryFile, [entryFile], new Set());
  }

  return violations;
}

async function collectSourceFiles(folder) {
  const foundFiles = [];
  const entries = await readdir(folder, { withFileTypes: true });

  for (const entry of entries) {
    const entryPath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      foundFiles.push(...await collectSourceFiles(entryPath));
    } else if (sourceExtensions.includes(path.extname(entry.name))) {
      foundFiles.push(entryPath);
    }
  }

  return foundFiles;
}

function collectModuleSpecifiers(sourceFile) {
  // Static analysis cannot resolve computed import() paths or imports assembled at runtime.
  const moduleSpecifiers = [];

  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      if (ts.isStringLiteralLike(node.moduleSpecifier)) {
        moduleSpecifiers.push(node.moduleSpecifier.text);
      }
    } else if (ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length === 1
      && ts.isStringLiteralLike(node.arguments[0])) {
      moduleSpecifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return moduleSpecifiers;
}

async function resolveLocalImport(importerPath, moduleSpecifier) {
  const basePath = path.resolve(path.dirname(importerPath), moduleSpecifier);
  const candidates = [basePath, ...sourceExtensions.map((extension) => `${basePath}${extension}`)];

  for (const extension of sourceExtensions) {
    candidates.push(path.join(basePath, `index${extension}`));
  }

  for (const candidate of candidates) {
    try {
      if ((await stat(candidate)).isFile()) {
        return candidate;
      }
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') {
        throw error;
      }
    }
  }

  return null;
}

function isWithin(filePath, rootPath) {
  const relativePath = path.relative(rootPath, filePath);
  return relativePath === '' || (!relativePath.startsWith(`..${path.sep}`) && relativePath !== '..');
}

function commonDirectory(firstPath, secondPath) {
  const firstParts = path.resolve(firstPath).split(path.sep);
  const secondParts = path.resolve(secondPath).split(path.sep);
  const sharedParts = [];

  for (let index = 0; index < Math.min(firstParts.length, secondParts.length); index += 1) {
    if (firstParts[index] !== secondParts[index]) {
      break;
    }
    sharedParts.push(firstParts[index]);
  }

  return sharedParts.join(path.sep) || path.sep;
}

function scriptKindFor(filePath) {
  return filePath.endsWith('.tsx') || filePath.endsWith('.jsx')
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS;
}

function displayPath(filePath, displayRoot) {
  if (filePath.startsWith("'virtual:")) {
    return filePath;
  }
  return path.relative(displayRoot, filePath) || '.';
}

function runPlaywrightList() {
  const result = spawnSync('npx', ['playwright', 'test', '--list'], {
    cwd: projectRoot,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `npx playwright test --list failed with exit code ${result.status}.\n${result.stdout}${result.stderr}`,
    );
  }

  const output = `${result.stdout}${result.stderr}`;
  const totalMatch = output.match(/Total: (\d+) tests(?: in \d+ files)?\s*$/);
  if (!totalMatch) {
    throw new Error(`Playwright listing did not end with 'Total: N tests'.\n${output}`);
  }

  return Number(totalMatch[1]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  try {
    const e2eRoot = path.join(projectRoot, 'tests/e2e');
    const sourceRoot = path.join(projectRoot, 'src');
    const violations = await findVirtualImportChains(e2eRoot, sourceRoot);
    if (violations.length > 0) {
      console.error(`Reachable virtual imports found:\n${violations.join('\n')}`);
      process.exitCode = 1;
    } else if (process.argv.includes('--list')) {
      // The slower step (it loads every spec with the Node loader) runs only on request: npm run check:e2e-load.
      const testCount = runPlaywrightList();
      console.log(`E2E load check OK: 0 virtual imports; Playwright listed ${testCount} tests.`);
    } else {
      console.log('E2E import check OK: 0 virtual imports (literal static imports only).');
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
