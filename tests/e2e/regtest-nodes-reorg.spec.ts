import { expect, test, type Page } from '@playwright/test';
import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/consensus/params';
import { deriveSpendKeyIdentity } from 'zerosats-validator/market-settlement-browser';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { mempoolTxids, mineBlocks, reorg } from './helpers/regtest-chain';
import { claimAll, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { availableAtomicBalance } from './helpers/wallet-panel-balance';
import { connectAcknowledgingBackup } from './backup-prompt';

// E6 (E6-REORG-SCENARIOS-20261212.md, cases 1 and 3 to 7): blocks with this wallet's transactions are replaced by empty
// ones, and the transactions confirm again later. The page must go back with the chain, and count nothing twice.
const MINTED = 9_000n * ATOMIC_PER_ZSAT;
const SENT = 10n * ATOMIC_PER_ZSAT;
// More than the wallet scan's rollback window (REORG_WINDOW_BLOCKS, 32).
const DEEP_REORG_BLOCKS = 40;

test('the wallet follows reorgs that drop its MINT, CLAIM and TRANSFER', async ({ page, request }) => {
  test.setTimeout(90 * 60_000);
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(61));
  const receiver = await createTaprootTestWallet(new Uint8Array(32).fill(62));
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: [5_000_000, 300_000, 300_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
    hideMempoolSpent: true });
  const broadcasts: string[] = []; // the raw transactions the node took
  page.on('response', (response) => {
    if (new URL(response.url()).pathname === '/relay/tx' && response.ok()) {
      broadcasts.push(response.request().postData()!);
    }
  });
  await connect(page);

  await test.step('case 1: a MINT', async () => {
    await mintShares(page, 1, 1);
    await expectClaimRecords(page, 1);
    await reorg(request, 1);
    await expectClaimRecords(page, 0);
    await mineBlocks(request, 1);
    await expectClaimRecords(page, 1);
  });

  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);

  await test.step('case 3: a CLAIM', async () => {
    await claimAll(page);
    await expectAvailable(page, MINTED);
    await reorg(request, 1);
    await expectAvailable(page, 0n);
    await expectClaimRecords(page, 1);
    await mineBlocks(request, 1);
    await expectAvailable(page, MINTED);
    await expectClaimRecords(page, 0);
  });

  const receiverAddress = await zsatAddress(receiver);
  let transferTransactions: string[] = [];
  await test.step('cases 4 and 6: a TRANSFER, with a reload while it is dropped', async () => {
    const before = broadcasts.length;
    await fillSemiTransfer(page, receiverAddress, '10');
    await page.getByRole('button', { name: 'Sign and send transfer' }).click();
    await page.getByRole('button', { name: 'Confirm signature' }).click();
    await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 });
    await mineBlocks(request, 1);
    // The step list names "Confirmed" from the start; only the current step says that the page saw the block.
    await expect(page.locator('.transaction-status li.current')).toContainText('Confirmed', { timeout: 2 * 60_000 });
    transferTransactions = broadcasts.slice(before);
    await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
    await expectAvailable(page, MINTED - SENT);
    await reorg(request, 1);
    await expectAvailable(page, MINTED);
    await connect(page);
    await expectAvailable(page, MINTED);
  });

  await test.step('case 5: the note of the dropped TRANSFER is not spent a second time', async () => {
    expect(await mempoolTxids(request)).not.toHaveLength(0);
    const before = broadcasts.length;
    await fillSemiTransfer(page, receiverAddress, '5');
    const send = page.getByRole('button', { name: 'Sign and send transfer' });
    if (await send.isEnabled()) {
      await send.click();
      const confirm = page.getByRole('button', { name: 'Confirm signature' });
      if (await confirm.isVisible({ timeout: 10_000 }).catch(() => false)) await confirm.click();
      const sent = page.locator('.transaction-status li.current').filter({ hasText: /In mempool|Confirmed/ });
      await expect(page.locator('.transaction-status.failed').or(sent)).toBeVisible({ timeout: 2 * 60_000 });
    }
    expect(broadcasts.length, 'a second spend of the note reached the network').toBe(before);
  });

  await test.step('case 7: the TRANSFER confirms, then a reorg deeper than the rollback window', async () => {
    await mineBlocks(request, 1);
    await expectAvailable(page, MINTED - SENT);
    await mineBlocks(request, DEEP_REORG_BLOCKS);
    await expectAvailable(page, MINTED - SENT);
    await reorg(request, DEEP_REORG_BLOCKS);
    await expectAvailable(page, MINTED - SENT);
    await reorg(request, DEEP_REORG_BLOCKS + 2);
    await expectAvailable(page, MINTED);
    // Core puts nothing back in the mempool when it disconnects more than 10 blocks: the transactions are sent again.
    expect(transferTransactions).toHaveLength(2);
    for (const data of transferTransactions) {
      const headers = { 'content-type': 'text/plain' };
      expect((await request.post(`${REGTEST_NODE_URL}/relay/tx`, { headers, data })).ok()).toBe(true);
    }
    await mineBlocks(request, 1);
    await expectAvailable(page, MINTED - SENT);
  });
});

async function connect(page: Page) {
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
}

async function expectAvailable(page: Page, atomic: bigint) {
  await expect.poll(async () => BigInt(await availableAtomicBalance(page)), { timeout: 3 * 60_000 }).toBe(atomic);
}

// Moves to the claim page inside the page, so the scan in memory is kept (a reload would scan from the start).
async function expectClaimRecords(page: Page, count: number) {
  await page.evaluate(() => {
    if (location.pathname === '/en/claim') return;
    history.pushState(null, '', '/en/claim');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.claim-state-card')).toBeVisible();
  await expect(page.locator('.claim-record-list li')).toHaveCount(count, { timeout: 3 * 60_000 });
}

async function zsatAddress(wallet: Awaited<ReturnType<typeof createTaprootTestWallet>>): Promise<string> {
  const signature = await wallet.signMessage(buildDerivationMessage({ network: 'regtest', purpose: 'spend-key-v1' }));
  const keys = await deriveSpendKeys({ signature });
  return (await deriveSpendKeyIdentity({ spendSecret: keys.spendSecret, viewPk: keys.viewPk, network: 'regtest' }))
    .address;
}

async function fillSemiTransfer(page: Page, recipient: string, amount: string) {
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await page.getByLabel('Recipient address').fill(recipient);
  await page.getByLabel('Amount').fill(amount);
  const semi = page.locator('input[name="privacy-payment-mode"][value="semi"]');
  if (!await semi.isVisible()) await page.locator('.advanced-privacy-mode summary').click();
  await semi.check();
}
