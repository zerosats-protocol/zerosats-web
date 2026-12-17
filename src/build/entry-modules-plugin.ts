// What the first page load takes from the validator, read from the bundle itself: every module rendered into the entry
// file or a file it imports statically. The build stops when one that only a node or a connected wallet needs is there,
// and prints the list, so the validator's own guard (test/website-entry-modules.test.mjs) can be kept in step.
import { existsSync, realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

// Paths from the validator's repository root.
export const LATER_VALIDATOR_MODULES = [
  'packages/zsat-core/src/params/launch-phase.mjs',
  'packages/zsat-core/src/params/mainnet-launch-guard.mjs',
  'packages/zsat-core/src/params/rule-versions.mjs',
  'packages/zsat-core/src/params/upgrade-rule-hashes.mjs',
  'packages/zsat-core/src/params/verification-key-files.mjs',
  'e2e1/wallet-api/wallet-network-rules.mjs',
] as const;

type EntryChunk = {
  type: 'chunk'; isEntry: boolean; imports: string[]; modules: Record<string, { renderedLength: number }>;
};
export type EntryBundle = Record<string, EntryChunk | { type: 'asset' }>;
type EntryModule = { path: string; renderedLength: number };

// Modules whose code the bundler dropped entirely (renderedLength 0) are not loaded.
export function firstLoadValidatorModules(bundle: EntryBundle, validatorRoot: string): EntryModule[] {
  const queue = Object.keys(bundle).filter((name) => {
    const file = bundle[name];
    return file?.type === 'chunk' && file.isEntry;
  });
  if (queue.length === 0) throw new Error('The build has no entry file to check.');
  const found = new Map<string, number>();
  const seen = new Set<string>();
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    const file = bundle[name];
    if (seen.has(name) || file?.type !== 'chunk') continue;
    seen.add(name);
    queue.push(...file.imports);
    for (const [id, { renderedLength }] of Object.entries(file.modules)) {
      const path = relative(validatorRoot, id.split('?')[0]!).split(sep).join('/');
      const isDependency = path.split('/').includes('node_modules');
      if (renderedLength > 0 && id.startsWith('/') && !path.startsWith('../') && !isDependency) {
        found.set(path, renderedLength);
      }
    }
  }
  return [...found].map(([path, renderedLength]) => ({ path, renderedLength }))
    .sort((left, right) => right.renderedLength - left.renderedLength);
}

export function assertFirstLoadModules(modules: readonly EntryModule[]): void {
  // An empty list means the paths were not recognised, not that the page needs nothing from the validator.
  if (modules.length === 0) throw new Error('The entry file check found no validator module.');
  const early = LATER_VALIDATOR_MODULES.filter((path) => modules.some((module) => module.path === path));
  if (early.length > 0) throw new Error(`The first page load contains ${early.join(', ')}.`);
}

export function createEntryModulesPlugin(): Plugin {
  const validatorRoot = join(realpathSync('node_modules/zerosats-validator'), '..');
  return {
    name: 'zerosats-entry-modules',
    apply: 'build',
    buildStart() {
      // A module that moved would pass the check under its old name.
      const missing = LATER_VALIDATOR_MODULES.filter((path) => !existsSync(join(validatorRoot, path)));
      if (missing.length > 0) {
        throw new Error(`The entry file check names modules that are gone: ${missing.join(', ')}.`);
      }
    },
    generateBundle(_options, bundle) {
      const modules = firstLoadValidatorModules(bundle as unknown as EntryBundle, validatorRoot);
      console.log(`Validator modules in the first page load (${modules.length}):`);
      for (const { path, renderedLength } of modules) console.log(`  ${renderedLength} ${path}`);
      assertFirstLoadModules(modules);
    },
  };
}
