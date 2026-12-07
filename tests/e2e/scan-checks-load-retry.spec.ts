import { expect, test } from '@playwright/test';
import { setupMarketPage } from './helpers/market-spec-helpers';

// The /notes/scan checks are a chunk loaded on demand (node-client-validation.ts loadScanChecks). If its first request
// fails, the next scan must be able to load it without the page being reloaded: some browsers have kept a failed
// dynamic import failed until the page closed. This runs the page's own loader in Chromium, with the chunk's first
// request failing (the network, or an HTTP error) and the next one let through. Chromium 156 fetches it again.
for (const failure of ['network', 'http 503'] as const) {
  test(`the scan checks load after a failed first request (${failure}), without a page reload`, async ({ page }) => {
    await setupMarketPage(page);
    let requests = 0;
    await page.route('**/src/api/node-scan-validation.ts*', async (route) => {
      requests += 1;
      if (requests > 1) await route.continue();
      else if (failure === 'network') await route.abort('internetdisconnected');
      else await route.fulfill({ status: 503, body: 'unavailable' });
    });
    await page.goto('/en');
    // The dev server's own module for node-client-validation.ts, whose loadScanChecks imports the checks chunk.
    const outcome = await page.evaluate(async (moduleUrl) => {
      const validation = await import(/* @vite-ignore */ moduleUrl);
      const attempt = () => validation.loadScanChecks().then((checks: { validateNotes?: unknown }) =>
        typeof checks.validateNotes, (error: unknown) => `failed: ${String(error)}`);
      return { first: await attempt(), second: await attempt() };
    }, '/src/api/node-client-validation.ts');
    expect(outcome.first).toMatch(/^failed: /);
    expect(outcome.second).toBe('function');
    expect(requests).toBe(2);
  });
}
