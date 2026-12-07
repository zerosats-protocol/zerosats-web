import { expect, test } from '@playwright/test';
import { REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { connectAcknowledgingBackup } from './backup-prompt';

test('locked and unavailable wallet lookups keep the session across SPA navigation', async ({ page }) => {
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(17));
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('.wallet-account-trigger')).toContainText(wallet.address.slice(0, 6));

  await page.locator('.mobile-tabs a[href="/en/market"]').click();
  await page.locator('.mobile-tabs a[href="/en/transfer"]').click();
  await page.locator('.site-footer button').filter({ hasText: 'Run a node' }).click();
  await page.locator('.site-footer button').filter({ hasText: 'Referral' }).click();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });

  await page.evaluate(() => {
    const walletApi = window.unisat as typeof window.unisat & {
      accountControl: { accounts: string[] | null; failNextLookup: boolean; stallNextLookup: boolean };
    };
    walletApi.accountControl.failNextLookup = true;
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('.wallet-account-trigger')).toContainText(wallet.address.slice(0, 6));
  await expect(page.getByText('Reconnect wallet')).toHaveCount(0);

  await page.evaluate(() => {
    const walletApi = window.unisat as typeof window.unisat & {
      accountControl: { accounts: string[] | null; failNextLookup: boolean; stallNextLookup: boolean };
    };
    walletApi.accountControl.stallNextLookup = true;
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForTimeout(5_100);
  await expect(page.locator('.wallet-account-trigger')).toContainText(wallet.address.slice(0, 6));

  await page.evaluate(() => {
    const walletApi = window.unisat as typeof window.unisat & {
      accountControl: { accounts: string[] | null; failNextLookup: boolean; stallNextLookup: boolean };
    };
    walletApi.accountControl.accounts = [];
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.getByText('Wallet locked. Unlock it when you need to sign.')).toBeVisible();
  await expect(page.locator('.wallet-account-trigger')).toContainText(wallet.address.slice(0, 6));

  await page.evaluate(() => {
    const walletApi = window.unisat as typeof window.unisat & {
      accountControl: { accounts: string[] | null; failNextLookup: boolean; stallNextLookup: boolean };
    };
    walletApi.accountControl.accounts = ['another-account'];
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.getByText('Your wallet switched to another account. Switch back or reconnect.')).toBeVisible();
});
