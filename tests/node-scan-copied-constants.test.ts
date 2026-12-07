import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAX_SCAN_RESPONSE_BYTES } from '../src/api/node-price-body';
import { SCAN_PAGE_BYTE_BUDGET } from '../src/api/node-scan-validation';
import { validator } from '../src/server/regtest-paths';

// Two node constants the page copies because browser code cannot import them yet. They must equal the pinned
// validator's own values (reached through node_modules/zerosats-validator, as the E2E harness does); when the validator
// exports them, the copies give way to imports.
const nodeModule = (file: string) => import(/* @vite-ignore */ pathToFileURL(join(realpathSync(validator), file)).href);

describe('node constants copied into the page', () => {
  it('equal the pinned validator', async () => {
    expect(SCAN_PAGE_BYTE_BUDGET).toBe((await nodeModule('node-api/views.mjs')).SCAN_PAGE_BYTE_BUDGET);
    expect(MAX_SCAN_RESPONSE_BYTES).toBe((await nodeModule('node-api/server.mjs')).MAX_SNAPSHOT_RESPONSE_BYTES);
  });
});
