import { expect, test } from '@playwright/test';
import { REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';

test('the backup prompt blocks the first connection until ticked, then never returns for that address', async ({ page }) => {
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(23));
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await page.goto('/en/transfer');
  const dialog = page.getByRole('dialog', { name: 'Back up your Bitcoin wallet first' });
  const trigger = page.locator('.wallet-account-trigger');
  // After a cancel a notice offers a second Connect button, so the header trigger is the one to use.
  const connect = trigger;

  await connect.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Taproot');
  await expect(dialog).toContainText(wallet.address);
  await expect(dialog.getByRole('checkbox')).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Continue' })).toBeDisabled();
  // The page behind the dialog is unreachable while it is open.
  await expect(page.locator('main.main-content')).toHaveAttribute('inert', '');

  // Escape cancels: nothing is derived, the wallet stays disconnected and the page is usable again.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('main.main-content')).not.toHaveAttribute('inert', '');
  await expect(trigger).toHaveText('Connect wallet');
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('backupAcknowledged'))))
    .toEqual([]);

  // The prompt returns; ticking enables Continue, and only a flag is stored.
  await connect.click();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(trigger).toContainText(wallet.address.slice(0, 6));
  const stored = await page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.includes('backupAcknowledged')));
  expect(stored).toEqual([[`zerosats.backupAcknowledged.regtest.${wallet.address.toLowerCase()}`, '1']]);

  // After a reload the same address connects without the prompt.
  await page.reload();
  await connect.click();
  await expect(trigger).toContainText(wallet.address.slice(0, 6));
  await expect(dialog).toHaveCount(0);
});
