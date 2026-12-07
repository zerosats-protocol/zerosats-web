import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readDocumentCommitDate } from '../src/docs/document-commit-date';

const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];

function git(cwd: string, args: string[], date?: string) {
  execFileSync('git', [...identity, ...args], {
    cwd, encoding: 'utf8',
    env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) },
  });
}

// A repository whose documents were last committed on 2026-11-10 and whose newest commit (other files) is later.
function makeRepository(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'docs-date-')));
  git(root, ['init', '-q']);
  mkdirSync(join(root, 'content/docs/en'), { recursive: true });
  writeFileSync(join(root, 'content/docs/en/05-market.md'), 'market\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'docs'], '2026-11-10T12:00:00Z');
  writeFileSync(join(root, 'other.txt'), 'later\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'other'], '2026-12-25T12:00:00Z');
  return root;
}

describe('documentation commit date', () => {
  it('is the date of the last commit that touched the documents, not of the newest commit', () => {
    expect(readDocumentCommitDate(makeRepository())).toBe('2026-11-10');
  });

  it('refuses a directory that only sits inside another git checkout', () => {
    const outer = makeRepository();
    const inner = join(outer, 'exported');
    mkdirSync(join(inner, 'content/docs'), { recursive: true });
    expect(() => readDocumentCommitDate(inner)).toThrow(/not the project root/);
  });

  it('refuses a directory that is not in a git checkout at all', () => {
    const bare = realpathSync(mkdtempSync(join(tmpdir(), 'docs-nogit-')));
    expect(() => readDocumentCommitDate(bare)).toThrow(/not inside a git checkout/);
  });

  it('refuses a checkout whose documents were never committed', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'docs-empty-')));
    git(root, ['init', '-q']);
    writeFileSync(join(root, 'readme.txt'), 'x\n');
    git(root, ['add', '.']);
    git(root, ['commit', '-q', '-m', 'first'], '2026-11-10T12:00:00Z');
    expect(() => readDocumentCommitDate(root)).toThrow(/invalid documentation commit date: \(empty output\)/);
  });

  it('rejects a date that is not YYYY-MM-DD', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'docs-stub-')));
    expect(() => readDocumentCommitDate(root, (args) => (args[0] === 'rev-parse' ? root : 'yesterday')))
      .toThrow(/invalid documentation commit date: yesterday/);
  });
});
