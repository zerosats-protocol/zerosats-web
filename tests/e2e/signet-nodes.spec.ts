import { expect, test } from '@playwright/test';

// Same build as deploy/vps (signet, nodes mode). The configured node is unreachable here, so every page must show
// its offline state instead of throwing.
for (const route of ['/en', '/en/transfer', '/en/claim', '/en/status', '/en/market']) {
  test(`signet nodes build renders ${route} without page errors while the node is unreachable`, async ({ page }) => {
    // The node address never answers: the page says it is connecting at once, then shows the offline state after the
    // first-contact timeouts (6 s, one retry: about 13 s).
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(route);
    await expect(page.locator('main.main-content')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Connecting to nodes…' })).toBeVisible();
    await expect(page.getByText('Node data is temporarily unavailable.').first()).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('Connecting to nodes…')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
}

test('signet nodes build reads balances by local scanning once a wallet is connected', async ({ page }) => {
  await page.goto('/en/transfer');
  await expect(page.locator('main.main-content')).toBeVisible();
  // Balances come from scanning /notes/scan in the browser (08r); the old "waiting for a validator update" notice is
  // gone, and the scan-failure notice appears only after a connected wallet's scan fails.
  await expect(page.getByText(/waiting for a validator update/)).toHaveCount(0);
  await expect(page.getByText('Your balance and claimable records could not be read from the nodes. Try again in a moment.'))
    .toHaveCount(0);
});

// A node that follows Bitcoin but whose mint has not started reports syncing with progress; the page must say when
// minting starts (from the validator's parameters), keep the Mint entry and not call it syncing. The build's node is
// 203.0.113.7:8443, which this test answers.
test('signet nodes build says when minting starts while a caught-up node waits, and keeps the Mint entry', async ({ page }) => {
  const nodeTip = 330_404;
  await page.route('https://203.0.113.7:8443/**', (route) => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' },
    body: JSON.stringify({
      syncing: true,
      progress: { syncing: true, initialblockdownload: false, blocks: nodeTip, headers: nodeTip, requiredStartHeight: 330_980 },
      digest: { state: 'waiting' },
    }),
  }));
  await page.goto('/en/mint');
  const waiting = page.getByRole('status').filter({ hasText: 'waiting for minting to start at block 330980' });
  await expect(waiting).toBeVisible({ timeout: 25_000 });
  await expect(waiting).toContainText(`${330_980 - (nodeTip + 1)} blocks to go`);
  await expect(page.getByText('Node is syncing with Bitcoin')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Mint', exact: true }))
    .toBeVisible();
});

// The homepage while a caught-up node waits: the orbit with the node's tip and one node, the line saying when minting
// starts and the static mint facts; no sample figures. HOME_WAITING_SHOTS_DIR saves desktop and phone screenshots.
test('signet nodes build draws the homepage readout while a caught-up node waits', async ({ page }) => {
  const nodeTip = 330_404;
  await page.route('https://203.0.113.7:8443/**', (route) => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' },
    body: JSON.stringify({
      syncing: true,
      progress: { syncing: true, initialblockdownload: false, blocks: nodeTip, headers: nodeTip, requiredStartHeight: 330_980 },
      digest: { state: 'waiting' },
    }),
  }));
  await page.goto('/en');
  const readout = page.locator('.home-readout');
  await expect(readout).toBeVisible({ timeout: 25_000 });
  await expect(readout.locator('li')).toHaveText(['Block 330,404', 'Nodes 1']);
  await expect(page.locator('.hero-waiting')).toContainText('waiting for minting to start at block 330980');
  await expect(page.locator('.hero-waiting')).toContainText(`${330_980 - (nodeTip + 1)} blocks to go`);
  await expect(page.locator('.hero-schedule')).toContainText('21 stages');
  await expect(page.locator('.hero-schedule')).toContainText('sats per ZSAT');
  await expect(page.getByRole('button', { name: /Mint/ }).first()).toBeVisible();
  await expect(page.getByText('Node is syncing with Bitcoin')).toHaveCount(0);
  await expect(page.getByText('Node data is temporarily unavailable.')).toHaveCount(0);
  // The prior-art line sits below the hero, on this waiting-state homepage too.
  await expect(page.locator('.home-tribute a')).toHaveText('Prior art →');
  await expect(page.locator('footer')).toContainText('Waiting for mint start');
  await expect(page.locator('footer')).not.toContainText('Offline');
  const directory = process.env.HOME_WAITING_SHOTS_DIR;
  if (directory) {
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: `${directory}/home-waiting-mobile.png`, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${directory}/home-waiting-desktop.png`, fullPage: true });
  }
});

// As a real node answers before its start: /status says it waits, and every other path is 503 NODE_SYNCING. On the
// preview site /params came before /status, and the page said "syncing" and "Offline" (2026-12-17).
test('signet nodes build shows the wait when /params answers before /status', async ({ page }) => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const progress = { initialblockdownload: false, blocks: 330_404, headers: 330_404, requiredStartHeight: 330_980 };
  const answered: string[] = [];
  await page.route('https://203.0.113.7:8443/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/status') await new Promise((resolve) => setTimeout(resolve, 800));
    answered.push(pathname);
    await route.fulfill(pathname === '/status'
      ? { status: 200, headers, json: { syncing: true, progress } }
      : { status: 503, headers, json: { error: { code: 'NODE_SYNCING', message: 'syncing' } } });
  });
  await page.goto('/en/mint');
  await expect(page.getByRole('status').filter({ hasText: 'waiting for minting to start at block 330980' }))
    .toBeVisible({ timeout: 25_000 });
  expect(answered.indexOf('/params')).toBeGreaterThanOrEqual(0);
  expect(answered.indexOf('/params')).toBeLessThan(answered.indexOf('/status'));
  await expect(page.locator('footer')).toContainText('Waiting for mint start');
  await expect(page.locator('footer')).not.toContainText('Offline');
  await expect(page.getByText('Node is syncing with Bitcoin')).toHaveCount(0);

  // The status page says it once, in the line above the page, and not that its data is unavailable.
  await page.goto('/en/status');
  await expect(page.getByText('waiting for minting to start at block 330980')).toHaveCount(1, { timeout: 25_000 });
  await expect(page.locator('.status-loading')).toHaveCount(0);
  await expect(page.locator('.status-data-error')).toHaveCount(0);
  await expect(page.getByText('Node data is temporarily unavailable.')).toHaveCount(0);
  await expect(page.locator('footer')).toContainText('Waiting for mint start');
});
