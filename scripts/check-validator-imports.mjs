import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';

const sourceRoot = path.resolve('src');
const sourceExtensions = new Set(['.ts', '.tsx']);
const violations = [];
const forbiddenNodeEntries = new Set([
  'zerosats-validator/wallet-api',
  'zerosats-validator/consensus',
]);
const dynamicOnlyBrowserEntries = new Set([
  'zerosats-validator/wallet-browser',
  'zerosats-validator/market-settlement-browser',
  'zerosats-validator/claim-owner-browser',
  'zerosats-validator/market-key-derivation-browser',
  // Light, but read only on demand (scan checks, market lots), not with the first page.
  'zerosats-validator/scan-digests',
]);

function forbiddenBrowserEntry(moduleSpecifier) {
  return forbiddenNodeEntries.has(moduleSpecifier)
    || (moduleSpecifier.startsWith('zerosats-validator/consensus/')
      && !['zerosats-validator/consensus/browser', 'zerosats-validator/consensus/params']
        .includes(moduleSpecifier));
}

async function collectSourceFiles(folder) {
  const files = [];
  const entries = await readdir(folder, { withFileTypes: true });

  for (const entry of entries) {
    const filePath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectSourceFiles(filePath));
      continue;
    }
    if (sourceExtensions.has(path.extname(entry.name))) {
      files.push(filePath);
    }
  }

  return files;
}

function containsValidatorSourcePath(sourceFile) {
  let foundReference = false;

  function visit(node) {
    if (ts.isStringLiteralLike(node) && /^\.\.?\/(?:.*\/)?zerosats_validator\//.test(node.text)) {
      foundReference = true;
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return foundReference;
}

for (const filePath of await collectSourceFiles(sourceRoot)) {
  const relativePath = path.relative(process.cwd(), filePath);
  const sourceText = await readFile(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  if (!relativePath.startsWith(`src${path.sep}server${path.sep}`)) {
    function checkImport(node) {
      const moduleSpecifier = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        ? node.moduleSpecifier?.text
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]?.text
          : undefined;
      if (moduleSpecifier && forbiddenBrowserEntry(moduleSpecifier)) {
        violations.push(
          `${relativePath}: Node-only validator entry "${moduleSpecifier}" is forbidden outside `
          + 'src/server/; use a browser-safe validator entry.',
        );
      }
      if (moduleSpecifier && dynamicOnlyBrowserEntries.has(moduleSpecifier)
        && (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))) {
        violations.push(
          `${relativePath}: browser-only validator entry "${moduleSpecifier}" must use dynamic import().`,
        );
      }
      ts.forEachChild(node, checkImport);
    }
    checkImport(sourceFile);
  }
  if (!containsValidatorSourcePath(sourceFile)) {
    continue;
  }

  violations.push(`${relativePath}: validator source imports must use the public package entry point`);
}

if (violations.length > 0) {
  console.error(violations.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Validator import check passed for ${await collectSourceFiles(sourceRoot).then((files) => files.length)} files.`);
}
