import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertFirstLoadModules, firstLoadValidatorModules, LATER_VALIDATOR_MODULES, type EntryBundle,
} from '../src/build/entry-modules-plugin';

const ROOT = '/work/validator';
const chunk = (isEntry: boolean, imports: string[], modules: Record<string, number>) => ({
  type: 'chunk' as const, isEntry, imports,
  modules: Object.fromEntries(Object.entries(modules).map(([id, renderedLength]) => [id, { renderedLength }])),
});
const guard = `${ROOT}/packages/zsat-core/src/params/mainnet-launch-guard.mjs`;
const params = `${ROOT}/packages/zsat-core/src/params/consensus.mjs`;
const bundle = (guardFile: 'entry' | 'shared' | 'lazy', guardLength = 900): EntryBundle => ({
  'index.js': chunk(true, ['shared.js'], { '/work/web/src/main.tsx': 10, [params]: 500,
    [`${ROOT}/node_modules/@noble/hashes/utils.js`]: 70, ...(guardFile === 'entry' ? { [guard]: guardLength } : {}) }),
  'shared.js': chunk(false, [], guardFile === 'shared' ? { [guard]: guardLength } : {}),
  'wallet.js': chunk(false, ['index.js'], guardFile === 'lazy' ? { [guard]: guardLength } : {}),
  'index.css': { type: 'asset' },
});

describe('validator modules in the first page load', () => {
  it('lists the validator files of the entry and of what it imports statically, without dependencies', () => {
    expect(firstLoadValidatorModules(bundle('lazy'), ROOT))
      .toEqual([{ path: 'packages/zsat-core/src/params/consensus.mjs', renderedLength: 500 }]);
    expect(firstLoadValidatorModules(bundle('shared'), ROOT)[0]?.path).toContain('mainnet-launch-guard.mjs');
    expect(() => firstLoadValidatorModules({}, ROOT)).toThrow('no entry file');
  });

  it('refuses a launch check there, but not one loaded later or dropped by the bundler', () => {
    for (const file of ['entry', 'shared'] as const) {
      expect(() => assertFirstLoadModules(firstLoadValidatorModules(bundle(file), ROOT)))
        .toThrow('mainnet-launch-guard.mjs');
    }
    expect(() => assertFirstLoadModules(firstLoadValidatorModules(bundle('lazy'), ROOT))).not.toThrow();
    expect(() => assertFirstLoadModules(firstLoadValidatorModules(bundle('entry', 0), ROOT))).not.toThrow();
    expect(() => assertFirstLoadModules([])).toThrow('found no validator module');
  });

  it('names modules the linked validator has', () => {
    const root = join(realpathSync('node_modules/zerosats-validator'), '..');
    expect(LATER_VALIDATOR_MODULES.filter((path) => !existsSync(join(root, path)))).toEqual([]);
  });
});
