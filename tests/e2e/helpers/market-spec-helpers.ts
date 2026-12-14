import { expect, type Page } from '@playwright/test';
import {
  MIN_LOT_PRICE_SATS,
  NETWORK_MARKET_PARAMETERS,
  ATOMIC_PER_ZSAT,
  ZSAT_PER_SHARE,
} from 'zerosats-validator/consensus';
import { GENESIS_RULE_VERSION, minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';
import { nextTick } from 'zerosats-validator/price-ticks';
import { minimumStandardLotZsat } from '../../../src/market/list-lot-limits';
import { mintParameters } from '../../../src/node/network-params';
import { keepMockE2eDisconnectedFromRegtest } from '../mock-regtest-fixture';

export {
  ATOMIC_PER_ZSAT,
  MIN_LOT_PRICE_SATS,
  mintParameters,
  NETWORK_MARKET_PARAMETERS,
  nextTick,
  ZSAT_PER_SHARE,
};

// Ladder prices are matched exactly: a substring match for 42 would also hit 420 or 142.
export function exactPrice(price: number | bigint): RegExp {
  return new RegExp(`^${price.toLocaleString('en-US')}$`);
}

export async function setupMarketPage(page: Page): Promise<void> {
  await keepMockE2eDisconnectedFromRegtest(page);
}

export async function openMarket(page: Page, keepExampleListings = false): Promise<number> {
  await page.goto('/en/market');
  await setDemoRaceMode(page, 'disabled');
  if (!keepExampleListings) await clearExampleListings(page);
  const availableZsat = ZSAT_PER_SHARE * BigInt(mintParameters('regtest').totalShares);
  await seedMockAvailableZsat(page, availableZsat.toString());
  // These specs are about listing and buying, not the payment choice: enough vouchers for full privacy.
  await seedMockVoucherCount(page, '100');
  await page.getByLabel('Mock network stage').selectOption('market');
  await expect(page.getByRole('heading', { name: 'Price ladder' })).toBeVisible();
  const currentPriceText = await page.locator('.market-ladder tbody tr.current')
    .locator('.market-ladder-price').textContent();
  return Number(currentPriceText?.replaceAll(',', ''));
}

export async function setDemoRaceMode(page: Page, mode: 'random' | 'disabled' | 'forced'): Promise<void> {
  await page.waitForFunction(() => Boolean((window as unknown as {
    __zsatMockControls?: unknown;
  }).__zsatMockControls));
  await page.evaluate((raceMode) => (window as unknown as {
    __zsatMockControls: { setDemoRaceMode: (value: typeof raceMode) => void };
  }).__zsatMockControls.setDemoRaceMode(raceMode), mode);
}

type ExampleLot = { id: string; priceSatsPerZsat: number; amountAtomic: string };

export function readExampleLots(page: Page): Promise<ExampleLot[]> {
  return page.evaluate(() => (window as unknown as {
    __zsatMockControls: { getExampleLots: () => ExampleLot[] };
  }).__zsatMockControls.getExampleLots());
}

// The example lots are loaded after the page opens.
export async function loadedExampleLots(page: Page): Promise<ExampleLot[]> {
  await expect.poll(async () => (await readExampleLots(page)).length).toBeGreaterThan(0);
  return readExampleLots(page);
}

export async function clearExampleListings(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as {
    __zsatMockControls: { clearExampleListings: () => Promise<void> };
  }).__zsatMockControls.clearExampleListings());
}

// A listing takes only standard lot sizes (list-lot-limits.ts): the smallest one is listed in full as one lot.
export function smallestListingZsat(priceSatsPerZsat: number): number {
  return Number(minimumStandardLotZsat(priceSatsPerZsat, minLotPriceSatsForRuleVersion(GENESIS_RULE_VERSION)));
}

export async function addListing(page: Page, priceSatsPerZsat: number): Promise<number> {
  const availableBeforeListing = BigInt(await getAvailableZsat(page));
  const amountZsat = smallestListingZsat(priceSatsPerZsat);
  const row = page.locator('.market-ladder tbody tr').filter({
    has: page.locator('.market-ladder-price', { hasText: exactPrice(priceSatsPerZsat) }),
  }).first();
  await row.locator('.market-ladder-actions button').first().click();
  await page.getByLabel('ZSAT to list').fill(String(amountZsat));
  await page.getByRole('button', { name: 'Submit listing' }).click();
  await expect(page.getByRole('dialog')).toContainText('Irreversible');
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expectConfirmedTransaction(page);
  await expectAvailableZsat(page, availableBeforeListing - BigInt(amountZsat));
  return amountZsat;
}

export async function beginClickCount(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as Window & { marketClickCount?: number }).marketClickCount = 0;
    const counterWindow = window as Window & { marketClickCountInstalled?: boolean };
    if (counterWindow.marketClickCountInstalled) return;
    counterWindow.marketClickCountInstalled = true;
    document.addEventListener('click', () => {
      const counterWindow = window as Window & { marketClickCount?: number };
      counterWindow.marketClickCount = (counterWindow.marketClickCount ?? 0) + 1;
    }, true);
  });
}

export async function getClickCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as Window & { marketClickCount?: number }).marketClickCount ?? 0);
}

export async function seedMockAvailableZsat(page: Page, amountZsat: string): Promise<void> {
  await page.waitForFunction(() => Boolean((window as unknown as {
    __zsatMockControls?: { setAvailableZsat: (amount: string) => void };
  }).__zsatMockControls));
  await page.evaluate((amount) => (window as unknown as {
    __zsatMockControls: { setAvailableZsat: (value: string) => void };
  }).__zsatMockControls.setAvailableZsat(amount), amountZsat);
}

export async function seedMockVoucherCount(page: Page, count: string): Promise<void> {
  await page.evaluate((value) => (window as unknown as {
    __zsatMockControls: { setVoucherCount: (vouchers: string) => void };
  }).__zsatMockControls.setVoucherCount(value), count);
}

export async function simulateSelectedLotRace(page: Page, priceSatsPerZsat: number): Promise<void> {
  const lotWasTaken = await page.evaluate((price) => (window as unknown as {
    __zsatMockControls: { simulateSelectedLotRace: (value: number) => boolean };
  }).__zsatMockControls.simulateSelectedLotRace(price), priceSatsPerZsat);
  expect(lotWasTaken).toBe(true);
}

export async function getAvailableZsat(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as {
    __zsatMockControls: { getAvailableZsat: () => Promise<string> };
  }).__zsatMockControls.getAvailableZsat());
}

export async function expectAvailableZsat(page: Page, expectedZsat: bigint): Promise<void> {
  await expect.poll(() => getAvailableZsat(page), { timeout: 15_000 })
    .toBe(expectedZsat.toString());
}

export async function getConfirmedTransactionCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as {
    __zsatMockControls: { getConfirmedTransactionCount: () => Promise<number> };
  }).__zsatMockControls.getConfirmedTransactionCount());
}

export async function activateByKeyboard(locator: ReturnType<Page['locator']>): Promise<void> {
  await locator.focus();
  await locator.press('Enter');
}

export async function expectConfirmedTransaction(page: Page): Promise<void> {
  // The last step of the progress list is Confirmed (the list has three steps in the mock flow).
  await expect(page.locator('.transaction-status ol li').last())
    .toHaveClass(/complete/, { timeout: 15_000 });
}
