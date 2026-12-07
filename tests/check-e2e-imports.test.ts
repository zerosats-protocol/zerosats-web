import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findVirtualImportChains } from '../scripts/check-e2e-imports.mjs';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('E2E import graph check', () => {
  it('reports the full chain when an E2E spec reaches a virtual import', async () => {
    const fixtureRoot = await createFixtureRoot();
    const e2eRoot = path.join(fixtureRoot, 'tests/e2e');
    const sourceRoot = path.join(fixtureRoot, 'src');
    await mkdir(e2eRoot, { recursive: true });
    await mkdir(sourceRoot, { recursive: true });
    await writeFile(path.join(e2eRoot, 'flow.spec.ts'), "import './helper';\n");
    await writeFile(path.join(e2eRoot, 'helper.ts'), "import '../../src/bridge';\n");
    await writeFile(path.join(sourceRoot, 'bridge.ts'), "export { value } from 'virtual:x';\n");

    await expect(findVirtualImportChains(e2eRoot, sourceRoot)).resolves.toContain(
      "tests/e2e/flow.spec.ts → tests/e2e/helper.ts → src/bridge.ts → 'virtual:x'",
    );
  });

  it('passes for a clean static import tree', async () => {
    const fixtureRoot = await createFixtureRoot();
    const e2eRoot = path.join(fixtureRoot, 'tests/e2e');
    const sourceRoot = path.join(fixtureRoot, 'src');
    await mkdir(e2eRoot, { recursive: true });
    await mkdir(sourceRoot, { recursive: true });
    await writeFile(path.join(e2eRoot, 'flow.spec.ts'), "import './helper';\n");
    await writeFile(path.join(e2eRoot, 'helper.ts'), "import '../../src/bridge';\n");
    await writeFile(path.join(sourceRoot, 'bridge.ts'), 'export const value = 1;\n');

    await expect(findVirtualImportChains(e2eRoot, sourceRoot)).resolves.toEqual([]);
  });
});

async function createFixtureRoot(): Promise<string> {
  const fixtureRoot = await mkdtemp(path.join(os.tmpdir(), 'zerosats-e2e-imports-'));
  temporaryDirectories.push(fixtureRoot);
  return fixtureRoot;
}
