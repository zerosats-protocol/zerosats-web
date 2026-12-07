import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';

export const DOCUMENTS_DIRECTORY = 'content/docs';

export type GitRunner = (args: readonly string[], cwd: string) => string;

const runGit: GitRunner = (args, cwd) => execFileSync('git', [...args], { cwd, encoding: 'utf8' });

// The date shown on every documentation page: the commit date of the last commit that touched the documents. The
// build must run in the project's own git checkout. Without a .git of its own (a git archive export), git would climb
// to an enclosing repository and return that repository's date, which makes the same source build to different
// artifacts depending on where it sits. So the git top-level directory has to be the project root.
export function readDocumentCommitDate(root: string, git: GitRunner = runGit): string {
  let topLevel: string;
  try {
    topLevel = git(['rev-parse', '--show-toplevel'], root).trim();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read the documentation commit date: ${root} is not inside a git checkout (${reason})`);
  }
  if (realpathSync(topLevel) !== realpathSync(root)) {
    throw new Error(
      `Cannot read the documentation commit date: the git top-level directory is ${topLevel}, not the project root `
      + `${path.resolve(root)}. Build from a git checkout of the project (a detached worktree), not from an export.`,
    );
  }
  const commitDate = git(['log', '-1', '--format=%cs', '--', DOCUMENTS_DIRECTORY], root).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(commitDate)) {
    throw new Error(`Git returned an invalid documentation commit date: ${commitDate || '(empty output)'}`);
  }
  return commitDate;
}
