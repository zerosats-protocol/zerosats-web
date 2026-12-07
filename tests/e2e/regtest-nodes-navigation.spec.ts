import { expect, test, type Page } from '@playwright/test';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { connectAcknowledgingBackup } from './backup-prompt';

const routes = [
  { label: 'Mint', path: '/en/mint', heading: 'Mint ZSAT' },
  { label: 'Trade', path: '/en/market', heading: 'Market' },
  { label: 'Transfer', path: '/en/transfer', heading: 'Transfer' },
] as const;

async function clickEveryNavigationItem(page: Page, navigationName: string, panelOpen: boolean) {
  const navigation = page.getByRole('navigation', { name: navigationName });
  for (const route of routes) {
    if (panelOpen) {
      await page.locator('.wallet-account-trigger').click();
      await expect(page.locator('.wallet-account-trigger')).toHaveAttribute('aria-expanded', 'true');
    }
    await navigation.getByRole('link', { name: route.label, exact: true }).click();
    await expect(page).toHaveURL(route.path);
    await expect(page.locator('main .page-heading h1')).toHaveText(route.heading);
    await expect(page.getByRole('button', { name: 'Connect wallet', exact: true })).toHaveCount(0);
    if (panelOpen) {
      await expect(page.locator('.wallet-account-trigger')).toHaveAttribute('aria-expanded', 'false');
    }
  }
}

test('regtest nodes navigation works at desktop and phone widths with the wallet panel open',
  async ({ page }) => {
    await page.route(`${REGTEST_NODE_URL}/mint/stage`, async (route) => {
      const response = await route.fetch();
      const stage = await response.json();
      await route.fulfill({ response, json: { ...stage, mintCloseHeight: 2_000_000_000, soldShares: 0 } });
    });
    const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(31));
    await injectTaprootTestWallet(page, wallet, {
      provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
    });
    await page.goto('/en/transfer');
    await connectAcknowledgingBackup(page);
    await expect(page.locator('.wallet-account-trigger')).toHaveAttribute('aria-expanded', 'true');
    await page.locator('.wallet-account-trigger').click();

    for (const [width, height, navigationName] of [
      [1280, 900, 'Main navigation'],
      [390, 844, 'Mobile navigation'],
    ] as const) {
      await page.setViewportSize({ width, height });
      const navigation = page.getByRole('navigation', { name: navigationName });
      await expect(navigation.getByRole('link')).toHaveCount(3);
      await clickEveryNavigationItem(page, navigationName, false);
      await clickEveryNavigationItem(page, navigationName, true);
    }
  });

test('mint shows Review mint after navigating during wallet connection', async ({ page }) => {
  await page.route(`${REGTEST_NODE_URL}/mint/stage`, async (route) => {
    const response = await route.fetch();
    const stage = await response.json();
    await route.fulfill({ response, json: { ...stage, mintCloseHeight: 2_000_000_000, soldShares: 0 } });
  });
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(32));
  await injectTaprootTestWallet(page, wallet, {
    provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Mint', exact: true }).click();
  await expect(page).toHaveURL('/en/mint');
  await expect(page.getByRole('button', { name: 'Review mint', exact: true })).toBeVisible();
});
