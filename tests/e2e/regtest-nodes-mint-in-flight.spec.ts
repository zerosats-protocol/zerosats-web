import { expect, test, type Page } from '@playwright/test';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { mempoolTxids, mineTransactions, parentsFirst, reorg } from './helpers/regtest-chain';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { connectAcknowledgingBackup } from './backup-prompt';

// E4: a page reloaded while a MINT waits for its block must not build the next MINT on the same one-time key. The two
// then confirm in the other order, and one is lost and confirmed again in a reorg: both must show, each once.
test('two MINTs in flight across a reload use two keys, and both show in any order of confirmation', async ({
  page, request,
}) => {
  test.setTimeout(20 * 60_000);
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(51));
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: [5_000_000, 300_000, 5_000_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
    hideMempoolSpent: true });

  await connect(page);
  await sendMint(page);
  const firstMint = await mempoolTxids(request);
  await connect(page);
  await sendMint(page);
  const secondMint = (await mempoolTxids(request)).filter((txid) => !firstMint.includes(txid));
  expect(firstMint.length).toBeGreaterThan(0);
  expect(secondMint.length).toBe(firstMint.length);

  const second = await mineTransactions(request, await parentsFirst(request, secondMint));
  await expectPendingMints(page, 1);
  const first = await mineTransactions(request, await parentsFirst(request, firstMint));
  await expectPendingMints(page, 2);
  const keys = [...await mintKeysAt(request, second.tipHeight), ...await mintKeysAt(request, first.tipHeight)];
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(2);

  await reorg(request, 1);
  await expectPendingMints(page, 1);
  await mineTransactions(request, await parentsFirst(request, firstMint));
  await expectPendingMints(page, 2);
  await connect(page);
  await expectPendingMints(page, 2);
});

async function connect(page: Page) {
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
}

async function sendMint(page: Page) {
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Mint', exact: true })
    .click();
  await page.locator('#mint-units').fill('1');
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Sign and send the mint transaction' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
}

// The wallet panel's pending amount: 9,000 ZSAT a share.
async function expectPendingMints(page: Page, count: number) {
  const trigger = page.locator('.site-header .wallet-account-trigger');
  await expect(async () => {
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
    const show = page.getByRole('button', { name: 'Show balance', exact: true });
    if (await show.count()) await show.click();
    await expect(page.locator('#wallet-account-panel'))
      .toContainText(`${(9_000 * count).toLocaleString('en-US')} ZSAT`, { timeout: 5_000 });
  }).toPass({ timeout: 2 * 60_000 });
}

async function mintKeysAt(request: import('@playwright/test').APIRequestContext, height: number): Promise<string[]> {
  const scan = await (await request.get(`${REGTEST_NODE_URL}/notes/scan?fromHeight=${height}`)).json() as {
    blocks: Array<{ height: number; mints?: Array<{ buyerPk: string }> }>;
  };
  return scan.blocks.filter((block) => block.height === height)
    .flatMap((block) => (block.mints ?? []).map((mint) => mint.buyerPk));
}
