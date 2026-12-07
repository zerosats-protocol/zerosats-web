import { expect, test } from '@playwright/test';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { claimAll, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { connectAcknowledgingBackup } from './backup-prompt';

// Screenshots of the wallet panel and the referral page at desktop and phone width, for design review. The output
// directory comes from PANEL_SHOTS_DIR and the file names from PANEL_SHOTS_LABEL (before / after).
const directory = process.env.PANEL_SHOTS_DIR ?? 'reports/wallet-panel';
const label = process.env.PANEL_SHOTS_LABEL ?? 'shot';
const SIZES = [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const;

test('captures the wallet panel and the referral page with several unregistered referral identities', async (
  { browser, request },
) => {
  test.setTimeout(60 * 60_000);
  const wallet = await createTaprootTestWallet(REGTEST_STAKE_SELLER_SEED);
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: [20_000_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  const context = await browser.newContext();
  const page = await context.newPage();
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await mintShares(page, 3, 1);
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await claimAll(page);
  await page.waitForTimeout(8_000);

  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await expect(page.locator('#wallet-account-panel')).toContainText('ZSAT', { timeout: 60_000 });
  await page.waitForTimeout(6_000);
  for (const [name, size] of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${directory}/${label}-panel-${name}.png` });
  }
  await trigger.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('footer').getByRole('button', { name: /Referral/ }).click();
  await expect(page.locator('.referral-code-value strong')).toContainText(/zref1/, { timeout: 60_000 });
  await page.waitForTimeout(6_000);
  for (const [name, size] of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${directory}/${label}-referral-${name}.png`, fullPage: true });
  }
  await context.close();
});
