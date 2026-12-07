import { expect, type Page } from '@playwright/test';
import { ACTIVE_DEMO_ADDRESS } from '../../../src/node/network';
import {
  MAX_MINT_SHARES_PER_TX,
  MIN_BUY_TOTAL_SATS,
  MIN_LOT_PRICE_SATS,
  VOUCHERS_PER_MINT,
  ZSAT_PER_SHARE,
} from 'zerosats-validator/consensus';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { GENESIS_RULE_VERSION, minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';
import { getMintPricing } from '../../../src/mint/pricing';
import { minimumStandardLotZsat, splitIntoStandardLots } from '../../../src/market/list-lot-limits';
import { getMintProgress } from '../../../src/node/mint-progress';
import { mockSnapshots } from '../../../src/api/mock-snapshots';
import { getMarketOpeningPrice } from '../../../src/market/opening-price';
import { keepMockE2eDisconnectedFromRegtest } from '../mock-regtest-fixture';

export {
  ACTIVE_DEMO_ADDRESS,
  ATOMIC_PER_ZSAT,
  getMarketOpeningPrice,
  getMintPricing,
  getMintProgress,
  MAX_MINT_SHARES_PER_TX,
  MIN_BUY_TOTAL_SATS,
  MIN_LOT_PRICE_SATS,
  mockSnapshots,
  VOUCHERS_PER_MINT,
  ZSAT_PER_SHARE,
};

export async function setupFullPathPage(page: Page): Promise<void> {
  await keepMockE2eDisconnectedFromRegtest(page);
}

export type MockControls = {
  setAvailableZsat(amountZsat: string): void;
  clearExampleListings(): Promise<void>;
  setDemoRaceMode(mode: 'random' | 'disabled' | 'forced'): void;
  switchWallet(walletId: string): void;
  getWalletId(): string;
  getSnapshot(): { height: number };
  getBalance(): Promise<{ availableZsat: string; pendingZsat: string; voucherCount: string }>;
  getMyListings(): Promise<Array<{
    id: string;
    amountAtomic: string;
    lotCount: number;
    status: string;
  }>>;
};

export async function waitForControls(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean((window as unknown as Window & {
    __zsatMockControls?: MockControls;
  }).__zsatMockControls));
}

export async function clearExamplesAndDisableRace(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const controls = (window as unknown as Window & { __zsatMockControls: MockControls })
      .__zsatMockControls;
    await controls.clearExampleListings();
    controls.setDemoRaceMode('disabled');
  });
}

export async function getSnapshotHeight(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as Window & {
    __zsatMockControls: MockControls;
  }).__zsatMockControls.getSnapshot().height);
}

export async function getWalletId(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as Window & {
    __zsatMockControls: MockControls;
  }).__zsatMockControls.getWalletId());
}

export async function switchWallet(page: Page, walletId: string): Promise<void> {
  await page.evaluate((id) => (window as unknown as Window & {
    __zsatMockControls: MockControls;
  }).__zsatMockControls.switchWallet(id), walletId);
}

export async function setAvailableZsat(page: Page, amountZsat: string): Promise<void> {
  await page.evaluate((amount) => (window as unknown as Window & {
    __zsatMockControls: MockControls;
  }).__zsatMockControls.setAvailableZsat(amount), amountZsat);
}

export async function getMyListings(page: Page): Promise<Awaited<ReturnType<MockControls['getMyListings']>>> {
  return page.evaluate(() => (window as unknown as Window & {
    __zsatMockControls: MockControls;
  }).__zsatMockControls.getMyListings());
}

export async function getMockBalance(page: Page) {
  return page.evaluate(() => (window as unknown as Window & {
    __zsatMockControls: MockControls;
  }).__zsatMockControls.getBalance());
}

export async function expectBalance(page: Page, expected: {
  availableZsat: bigint;
  pendingZsat: bigint;
  voucherCount: bigint;
}): Promise<void> {
  await expect.poll(() => getMockBalance(page), { timeout: 15_000 }).toEqual({
    availableZsat: expected.availableZsat.toString(),
    pendingZsat: expected.pendingZsat.toString(),
    voucherCount: expected.voucherCount.toString(),
  });
}

export async function expectConfirmed(
  page: Page,
  heightBefore: number,
  kind: 'mint' | 'claim' | 'transfer' | 'list' | 'buy' | 'cancel',
): Promise<void> {
  const transactionStatus = page.locator('.transaction-status');
  await page.waitForFunction((expectedKind) => {
    const statusElement = document.querySelector('.transaction-status');
    const txid = statusElement?.querySelector('[data-txid]')?.getAttribute('data-txid');
    return statusElement?.classList.contains('failed')
      || txid?.startsWith(`mock-${expectedKind}-`);
  }, kind, { timeout: 15_000 });
  const failedStatus = page.locator('.transaction-status.failed');
  if (await failedStatus.count()) {
    const failureCode = await failedStatus.locator('code').allTextContents();
    expect(failureCode, `Mock ${kind} transaction failed: ${failureCode.join(', ') || (await failedStatus.innerText())}`)
      .toEqual([]);
  }
  await expect(transactionStatus.locator('[data-txid]'))
    .toHaveAttribute('data-txid', new RegExp(`^mock-${kind}-`), { timeout: 15_000 });
  // A completed step carries a check mark before its label ("✓ Confirmed").
  await expect(transactionStatus.locator('ol li').filter({ hasText: /Confirmed$/ }))
    .toHaveClass(/complete/, { timeout: 15_000 });
  const statusBlockText = await transactionStatus.locator('span').filter({ hasText: /^Block #/ }).textContent();
  const statusHeightMatch = statusBlockText?.match(/^Block #([\d,]+)$/);
  if (!statusHeightMatch) {
    throw new Error(`Mock ${kind} confirmation did not show a block height: ${statusBlockText}`);
  }
  const confirmedHeight = Number(statusHeightMatch[1].replaceAll(',', ''));
  expect(Number.isSafeInteger(confirmedHeight)).toBe(true);
  expect(confirmedHeight).toBeGreaterThan(heightBefore);
  await expect(transactionStatus)
    .toContainText(`Block #${confirmedHeight.toLocaleString('en-US')}`, { timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as Window & {
    __zsatMockControls: MockControls;
  }).__zsatMockControls.getSnapshot().height), { timeout: 15_000 })
    .toBeGreaterThanOrEqual(confirmedHeight);
}

export async function confirmTransactionSummary(
  page: Page,
  operation: 'Mint' | 'Claim' | 'Transfer' | 'List' | 'Buy' | 'Cancel' | 'Privacy voucher purchase',
): Promise<void> {
  const summaryDialog = page.getByRole('dialog');
  await expect(summaryDialog.getByRole('heading', {
    name: 'Sign before proceeding',
    exact: true,
  })).toBeVisible({ timeout: 15_000 });
  await expect(summaryDialog).toContainText(`Operation: ${operation}`);
  await summaryDialog.getByRole('button', {
    name: 'Confirm signature',
    exact: true,
  }).click();
}

export async function setStage(page: Page, stage: 'mint' | 'premarket' | 'market'): Promise<void> {
  await page.getByLabel('Mock network stage', { exact: true }).selectOption(stage);
}

export async function navigate(page: Page, pageName: 'Mint' | 'Trade' | 'Transfer'): Promise<void> {
  await page.getByRole('navigation', { name: 'Mobile navigation', exact: true })
    .getByRole('link', { name: pageName, exact: true })
    .click();
}

// Listings use standard lot sizes (f3). Lots of 2 x 10^n ZSAT keep two equal lots apart (4 x 10^n is not a standard
// size), so a BUY of either one leaves the same amount listed.
export function getMinimumListingAmounts(priceSatsPerZsat: number, lotCount: number): {
  amountPerLotZsat: bigint;
  listingAmountZsat: bigint;
} {
  const minimumLotZsat = minimumStandardLotZsat(priceSatsPerZsat,
    minLotPriceSatsForRuleVersion(GENESIS_RULE_VERSION));
  let amountPerLotZsat = 2n;
  while (amountPerLotZsat < minimumLotZsat) amountPerLotZsat *= 10n;
  const listingAmountZsat = amountPerLotZsat * BigInt(lotCount);
  const split = splitIntoStandardLots(listingAmountZsat, minimumLotZsat);
  if (split.remainderZsat !== 0n || split.lotsZsat.length !== lotCount
    || split.lotsZsat.some((lotZsat) => lotZsat !== amountPerLotZsat)) {
    throw new Error(`${lotCount} lots of ${amountPerLotZsat} ZSAT do not list as equal standard lots`);
  }
  return { amountPerLotZsat, listingAmountZsat };
}
