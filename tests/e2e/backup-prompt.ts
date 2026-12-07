import type { Page } from '@playwright/test';

// Clicks the header's "Connect wallet", then accepts the first-time backup prompt if this address has not
// acknowledged it yet. A page such as /transfer can also show its own connect prompt (WalletConnectPrompt) once its
// data has loaded; whether it is up at the click is a race, and two matches fail Playwright's strict mode.
export async function connectAcknowledgingBackup(page: Page): Promise<void> {
  await page.getByRole('banner').getByRole('button', { name: 'Connect wallet', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Back up your Bitcoin wallet first' });
  try {
    await dialog.waitFor({ state: 'visible', timeout: 5_000 });
  } catch {
    return;
  }
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.waitFor({ state: 'hidden' });
}
