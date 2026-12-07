import { expect, test } from '@playwright/test';

test('compiled footer displays the deterministic artifact hash', async ({ page }) => {
  await page.goto('/en');
  const manifestResponse = await page.request.get('/build-hash.json');
  expect(manifestResponse.ok()).toBeTruthy();
  const manifest = await manifestResponse.json() as { artifactHash: string; sourceHash: string };
  expect(manifest.artifactHash).toMatch(/^[a-f0-9]{64}$/);
  expect(manifest.sourceHash).toMatch(/^[a-f0-9]{64}$/);
  await expect(page.locator('.hash-button code')).toContainText(manifest.artifactHash.slice(0, 12));
});

test('compiled static page has no external dependencies', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) external.push(request.url());
  });
  for (const path of ['/en', '/zh-CN/transfer', '/ja/docs', '/ko/settings']) await page.goto(path);
  expect(external).toEqual([]);
});
