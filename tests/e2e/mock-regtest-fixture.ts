import type { Page } from '@playwright/test';

export async function keepMockE2eDisconnectedFromRegtest(page: Page): Promise<void> {
  await page.route('**/api/regtest/status', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      connected: false,
      address: null,
      secondAddress: null,
      height: 0,
      mintStartHeight: null,
      mintEndHeight: null,
      mintEnded: false,
      pending: 0,
      available: 0,
    }),
  }));
  await page.route('**/api/regtest/connect', (route) => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'local regtest wallet is unavailable in mock E2E' }),
  }));
}
