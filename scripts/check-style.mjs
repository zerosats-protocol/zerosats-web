import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';

const sourceRoot = path.resolve('src');
const sourceExtensions = new Set(['.ts', '.tsx']);
const issues = [];

async function sourceFiles(folder) {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const filePath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      files.push(...await sourceFiles(filePath));
      continue;
    }
    if (!sourceExtensions.has(path.extname(entry.name))) continue;
    files.push(filePath);
  }
  return files;
}

function report(filePath, lineNumber, message) {
  issues.push(`${path.relative(process.cwd(), filePath)}:${lineNumber}: ${message}`);
}

function checkStatements(sourceFile, filePath) {
  function checkList(statements) {
    const statementLines = new Set();
    for (const statement of statements) {
      const lineNumber = sourceFile.getLineAndCharacterOfPosition(statement.getStart(sourceFile)).line + 1;
      if (statementLines.has(lineNumber)) {
        report(filePath, lineNumber, 'multiple statements share one line');
      }
      statementLines.add(lineNumber);
    }
  }
  function visit(node) {
    if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node)) checkList(node.statements);
    if (ts.isCaseClause(node) || ts.isDefaultClause(node)) checkList(node.statements);
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
}

for (const filePath of await sourceFiles(sourceRoot)) {
  const sourceText = await readFile(filePath, 'utf8');
  const lines = sourceText.split(/\r?\n/);
  if (lines.length - (lines.at(-1) === '' ? 1 : 0) > 300) {
    report(filePath, 301, 'file exceeds 300 lines');
  }
  lines.forEach((line, index) => {
    if (line.length > 120) report(filePath, index + 1, 'line exceeds 120 characters');
  });
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  checkStatements(sourceFile, filePath);
}

if (issues.length > 0) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Style check passed for ${await sourceFiles(sourceRoot).then((files) => files.length)} files.`);
}
