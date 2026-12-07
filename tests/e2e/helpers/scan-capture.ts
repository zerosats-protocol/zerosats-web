import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

// Test-only evidence for the STAKE change balance: every /notes/scan answer the page read, the wallet's stored view
// key indexes (public numbers) and whether the unrecognized-records warning shows. No seed or secret is written.
export const STAKE_CHANGE_FIXTURE_DIRECTORY = '/tmp/zs-stake-change-fixture';

// The answers are taken in a route: the test fetches each /notes/scan request itself, keeps the body and hands the
// page the same answer (status, headers and bytes), which the page then reads and checks as always. Reading them from
// the response event (the debugging protocol's copy of the body) failed now and then once the page read scan answers
// as a stream (7939fa1): "No data found for resource" for an answer the page had read in full, which ended the test
// (scan-pages run, 2026-11-26, Chromium 156).
export async function captureNoteScans(page: Page) {
  const answers: unknown[] = [];
  await page.route((url) => url.pathname.endsWith('/notes/scan'), async (route) => {
    let response;
    try {
      response = await route.fetch();
    } catch {
      await route.abort('failed').catch(() => undefined);
      return;
    }
    const body = await response.body();
    if (response.ok()) answers.push({ url: route.request().url(), body: JSON.parse(body.toString('utf8')) });
    await route.fulfill({ response, body });
  });
  return {
    answers() {
      return [...answers];
    },
    async save(label: string) {
      const viewKeyIndexes = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
        .filter((key) => key.startsWith('zsat:view-key-indexes'))
        .map((key) => [key, localStorage.getItem(key)])));
      const warningShown = await page.getByText(/Some records could not be recognized/).count() > 0;
      await mkdir(STAKE_CHANGE_FIXTURE_DIRECTORY, { recursive: true });
      await writeFile(join(STAKE_CHANGE_FIXTURE_DIRECTORY, `${label}.json`),
        JSON.stringify({ viewKeyIndexes, warningShown, noteScans: answers }, null, 1));
    },
  };
}
