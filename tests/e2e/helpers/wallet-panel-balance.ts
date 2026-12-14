import { expect, type Page } from '@playwright/test';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/consensus/params';

// The available ZSAT the open wallet panel shows, in atomic units.
export async function availableAtomicBalance(page: Page): Promise<string> {
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const showBalanceButton = page.getByRole('button', { name: 'Show balance', exact: true });
  if (await showBalanceButton.count()) await showBalanceButton.click();
  const balance = page.locator('#wallet-account-panel .wallet-balance-main');
  // The panel shows a dash until the wallet scan has loaded the balance.
  await expect(balance).toHaveText(/^[0-9][0-9,]*(\.[0-9]+)? ZSAT$/, { timeout: 60_000 });
  const displayedBalance = (await balance.innerText())
    .replace(/\s*ZSAT\s*$/, '')
    .replaceAll(',', '')
    .trim();
  const decimalPlaces = ATOMIC_PER_ZSAT.toString().length - 1;
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(displayedBalance);
  if (!match || (match[2]?.length ?? 0) > decimalPlaces) {
    throw new Error('Displayed available ZSAT balance has an invalid format.');
  }
  const fractionalPart = (match[2] ?? '').padEnd(decimalPlaces, '0');
  const atomicBalance = BigInt(match[1]) * ATOMIC_PER_ZSAT
    + BigInt(fractionalPart || '0');
  return atomicBalance.toString();
}
