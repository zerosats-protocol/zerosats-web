import { expect, type Page } from '@playwright/test';
import { ACTIVE_DEMO_ADDRESS } from '../../../src/node/network';
import { keepMockE2eDisconnectedFromRegtest } from '../mock-regtest-fixture';
import { mockSnapshots } from '../../../src/api/mock-snapshots';
import { marketParameters } from '../../../src/node/network-params';
import { ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';
import { getReferralRewardText } from '../../../src/mint/referral-reward-display';

const MIN_VALID_NODES_TO_OPEN = marketParameters().minimumNodes;

export { ACTIVE_DEMO_ADDRESS, mockSnapshots, MIN_VALID_NODES_TO_OPEN, ZSAT_PER_SHARE };

export const shareAmountText = ZSAT_PER_SHARE.toLocaleString('en');
export const referralRewardText = getReferralRewardText();

// Ladder prices are matched exactly: a substring match for 42 would also hit 420 or 142.
export function exactPrice(price: number | bigint): RegExp {
  return new RegExp(`^${price.toLocaleString('en-US')}$`);
}

export type MockSnapshotSummary = {
  height: number;
  observerNodeCount: number;
  stakedNodeCount: number;
  nodeCount: number;
  node: { matchingNodes: number; networkNodes: number };
};

export async function setupAppPage(page: Page): Promise<void> {
  await keepMockE2eDisconnectedFromRegtest(page);
}

export async function expectConfirmedMockTransaction(
  page: Page,
  txidPrefix: 'mock-transfer-' | 'mock-voucher-transfer-' | 'mock-mint-',
) {
  const status = page.locator('.transaction-status');
  await expect(status.locator('[data-txid]')).toHaveAttribute(
    'data-txid',
    new RegExp(`^${txidPrefix}`),
    { timeout: 8000 },
  );
  await expect(status.locator('li.complete').filter({ hasText: 'Confirmed' }))
    .toBeVisible({ timeout: 8000 });
}

export async function getMockSnapshot(page: Page): Promise<MockSnapshotSummary> {
  await page.waitForFunction(() => Boolean((window as unknown as Window & {
    __zsatMockControls?: { getSnapshot: () => MockSnapshotSummary };
  }).__zsatMockControls));
  return page.evaluate(() => (window as unknown as Window & {
    __zsatMockControls: { getSnapshot: () => MockSnapshotSummary };
  }).__zsatMockControls.getSnapshot());
}

export async function expectConfirmedMarketTransaction(page: Page): Promise<void> {
  // The last step is 'confirmed'; the proof step comes first and only exists for transactions that generate a proof,
  // so a market LIST or BUY has three steps and a proof transaction four.
  await expect(page.locator('.transaction-status ol li').last())
    .toHaveClass(/complete/, { timeout: 15_000 });
}

export async function connectMockWalletFromMint(page: Page): Promise<void> {
  const accountTrigger = page.locator('.site-header .wallet-account-trigger');
  await accountTrigger.click();
  await expect(accountTrigger).not.toHaveText('Connect wallet');
  await expect(accountTrigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  await expect(page).toHaveURL('/en/mint');
  await expect(page.getByRole('button', { name: 'Review mint', exact: true }))
    .toBeVisible();
}

export async function getMockAvailableZsat(page: Page): Promise<bigint> {
  const availableZsat = await page.evaluate(() => (window as unknown as {
    __zsatMockControls: { getAvailableZsat: () => Promise<string> };
  }).__zsatMockControls.getAvailableZsat());
  return BigInt(availableZsat);
}

export async function expectMockAvailableZsat(page: Page, expectedZsat: bigint): Promise<void> {
  await expect.poll(() => getMockAvailableZsat(page), { timeout: 15_000 })
    .toBe(expectedZsat);
}

export async function getHeroLineWidths(page: Page): Promise<number[]> {
  return page.locator('.home-hero-lines').evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines: Array<{ top: number; bottom: number; left: number; right: number }> = [];
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width <= 0 || rect.height <= 0) continue;
      const line = lines.find((candidate) => {
        const overlap = Math.min(candidate.bottom, rect.bottom) - Math.max(candidate.top, rect.top);
        return overlap >= Math.min(candidate.bottom - candidate.top, rect.height) * 0.5;
      });
      if (line) {
        line.top = Math.min(line.top, rect.top);
        line.bottom = Math.max(line.bottom, rect.bottom);
        line.left = Math.min(line.left, rect.left);
        line.right = Math.max(line.right, rect.right);
      } else {
        lines.push({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
      }
    }
    return lines.sort((first, second) => first.top - second.top)
      .map((line) => line.right - line.left);
  });
}

export async function waitForHeroFonts(page: Page): Promise<void> {
  await page.locator('.home-hero-title').waitFor({ state: 'visible' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => (
      requestAnimationFrame(() => resolve())
    )));
  });
}

export const languageNames = [
  ['zh-CN', '简体中文', '钱包'],
  ['zh-TW', '繁體中文', '錢包'],
  ['ko', '한국어', '지갑'],
  ['ja', '日本語', 'ウォレット'],
  ['vi', 'Tiếng Việt', 'Ví'],
  ['en', 'English', 'Wallet'],
] as const;
