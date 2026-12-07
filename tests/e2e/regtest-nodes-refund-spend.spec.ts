import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { REGTEST_NODE_URL as NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import { deriveSpendKeyIdentity } from 'zerosats-validator/market-settlement-browser';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/consensus/params';
import { marketParameters } from '../../src/node/network-params';
import { REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { mineToMarketOpening, waitForAutomaticDigest } from './helpers/automatic-node-digest';
import { claimAll, confirmAndMine, mintShares, mineToHeight } from './helpers/regtest-nodes-flow-helpers';
import { unstakeNode } from './helpers/regtest-node-unstake';
import { connectAcknowledgingBackup } from './backup-prompt';
import { walletStorageKey } from '../../src/wallet/view-key-indexes';
import { cancelLots, goTo, nodeStatus, smallestLotZsat, transferZsat } from './helpers/regtest-upgrade-flow';
import { expectMyTradesSteady } from './helpers/my-trades-steady';

// Signet 2026-11-28 (wallet 2 showed 28,750 ZSAT and could not list 5,000): the ZSAT a CANCEL gives back and the ZSAT
// an UNSTAKE releases belong to seed refund identities, which no spend could use. Wallet C holds only two refunds and
// 100 ZSAT of change, and lists from one refund and transfers the other; wallet E stakes, unstakes and then transfers
// the released ZSAT. Every step is confirmed on chain and the balance follows it.
// Both wallets start with view key indexes 1-24 recorded as used, as after a dozen transfers, so their refund and
// release identities are 25 and above: past the 1-20 the validator's scanner derives by itself (Fable review
// 2026-11-28, M2).
const REFUND_WALLET_SEED = new Uint8Array(32).fill(41);
const UNSTAKE_WALLET_SEED = new Uint8Array(32).fill(43);

// The panel shows the balance it last loaded until its opening effect starts a new load (Preact runs effects in a
// timeout after the next frame), so the read waits past that frame.
async function balance(page: Page): Promise<bigint> {
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(() =>
    setTimeout(resolve)))));
  const show = page.getByRole('button', { name: 'Show balance' });
  if (await show.count()) await show.click();
  const shown = page.locator('#wallet-account-panel .wallet-balance-main');
  await expect(shown).toHaveText(/^[\d,]+ ZSAT$/, { timeout: 90_000 });
  const value = BigInt(((await shown.textContent()) ?? '').replace(/[^0-9]/g, ''));
  await trigger.click();
  return value;
}

async function expectBalance(page: Page, expected: bigint) {
  await expect.poll(() => balance(page), { timeout: 2 * 60_000 }).toBe(expected);
}

async function openWallet(browser: Browser, request: APIRequestContext, seed: Uint8Array): Promise<Page> {
  const wallet = await createTaprootTestWallet(seed);
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`,
    { data: { address: wallet.address, outputs: [9_000_000, 300_000, 300_000, 300_000, 300_000] } });
  expect(funded.ok()).toBe(true);
  const page = await (await browser.newContext()).newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') console.info(`page console error: ${message.text()}`);
  });
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  return page;
}

async function zsatIdentity(seed: Uint8Array): Promise<{ ownerPk: string; address: string }> {
  const wallet = await createTaprootTestWallet(seed);
  const keys = await deriveSpendKeys({ signature: await wallet.signMessage(buildDerivationMessage({
    network: 'regtest', purpose: 'spend-key-v1' })) });
  const identity = await deriveSpendKeyIdentity({ spendSecret: keys.spendSecret, viewPk: keys.viewPk,
    network: 'regtest' });
  return { ownerPk: String(identity.ownerPk), address: identity.address };
}

async function zsatAddress(seed: Uint8Array): Promise<string> {
  return (await zsatIdentity(seed)).address;
}

// Records view key indexes 1 through `last` as used in the page's own record (view-key-indexes.ts), under the key the
// page derives for this wallet.
async function recordUsedViewKeyIndexes(page: Page, seed: Uint8Array, last: number) {
  const storageKey = await walletStorageKey('zsat:view-key-indexes', 'regtest', { ownerPk:
    (await zsatIdentity(seed)).ownerPk });
  const indexes = Array.from({ length: last }, (_, offset) => offset + 1);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [storageKey, JSON.stringify(indexes)]);
}

async function stakes(request: APIRequestContext): Promise<Array<{ stakeTxid: string }>> {
  return (await (await request.get(`${NODE_URL}/status-view`)).json()).nodes.stakes as Array<{ stakeTxid: string }>;
}

// STAKE of the node's key with the page's default amount, the minimum stake; the node's own STAKE also pays out to
// the node's relay address. Returns the new STAKE's txid.
async function stakeNode(page: Page, request: APIRequestContext, nodePayout = false): Promise<string> {
  const before = new Set((await stakes(request)).map((stake) => stake.stakeTxid));
  await goTo(page, 'Transfer');
  await page.getByRole('button', { name: /Run a node/ }).click();
  const keys = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/node-public-key`)).json() as {
    publicKey: string; relayPayoutAddress: string };
  await page.getByLabel('Node public key').fill(keys.publicKey);
  if (nodePayout) {
    await page.locator('.node-payout-preview').getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByLabel('Bitcoin payout address').fill(keys.relayPayoutAddress);
  }
  await page.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(page, request);
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  const added = (await stakes(request)).find((stake) => !before.has(stake.stakeTxid));
  expect(added, 'the STAKE is in the status view').toBeDefined();
  return added!.stakeTxid;
}

// LIST of `zsat` as one lot at the current price (the ladder's first row), confirmed.
async function listZsat(page: Page, request: APIRequestContext, zsat: bigint) {
  await goTo(page, 'Trade');
  await page.getByRole('tab', { name: 'List', exact: true }).click();
  await page.locator('.market-ladder tbody tr').nth(0).getByRole('button', { name: 'List', exact: true }).click();
  await page.getByLabel('ZSAT to list').fill(zsat.toString());
  await page.getByRole('button', { name: 'Submit listing', exact: true }).click();
  await confirmAndMine(page, request);
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
}

test('spends the ZSAT a CANCEL gave back and the ZSAT an UNSTAKE released', async ({ browser, request }) => {
  test.setTimeout(3 * 60 * 60_000);
  const seller = await openWallet(browser, request, REGTEST_STAKE_SELLER_SEED);
  const sellerAddress = await zsatAddress(REGTEST_STAKE_SELLER_SEED);
  await mintShares(seller, 3);
  await mineToHeight(request, (await (await request.get(`${NODE_URL}/mint/stage`)).json()).mintCloseHeight as number);
  await claimAll(seller);
  // The node's own STAKE and its first mined DIGEST open the market after the fallback delay.
  const nodeStake = await stakeNode(seller, request, true);
  await waitForAutomaticDigest(request, nodeStake);
  await expect.poll(async () => {
    await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
    const view = await (await request.get(`${NODE_URL}/status-view`)).json() as {
      nodes: { digests: Array<{ stakeTxid: string }> } };
    return view.nodes.digests.some((digest) => digest.stakeTxid === nodeStake);
  }, { timeout: 2 * 60_000, message: 'the STAKE has no mined DIGEST' }).toBe(true);
  const market = marketParameters('regtest') as unknown as { openFallbackDelayBlocks: number;
    marketWarmupBlocks: number; minimumStakeAtomic: bigint };
  await mineToMarketOpening(request, (await nodeStatus(request)).height + market.openFallbackDelayBlocks
    + market.marketWarmupBlocks);
  await goTo(seller, 'Trade');
  await expect(seller.locator('.market-stage-label')).toHaveText('Market is open', { timeout: 2 * 60_000 });

  // C: two listings of twice the smallest lot, both cancelled, leave two refunds and 100 ZSAT of change.
  const refunds = await openWallet(browser, request, REFUND_WALLET_SEED);
  await recordUsedViewKeyIndexes(refunds, REFUND_WALLET_SEED, 24);
  const lot = await smallestLotZsat(request);
  const refundZsat = 2n * lot;
  await transferZsat(seller, request, await zsatAddress(REFUND_WALLET_SEED), 2n * refundZsat + 100n);
  await expectBalance(refunds, 2n * refundZsat + 100n);
  await listZsat(refunds, request, refundZsat);
  await listZsat(refunds, request, refundZsat);
  await expectBalance(refunds, 100n);
  await expectMyTradesSteady(refunds, 2);
  await cancelLots(refunds, request, 'all');
  await expectBalance(refunds, 2n * refundZsat + 100n);
  // LIST from a refund: the smallest lot now (the price may have moved) is more than the 100 ZSAT of change.
  const listedZsat = await smallestLotZsat(request);
  expect(listedZsat).toBeGreaterThan(100n);
  expect(listedZsat).toBeLessThanOrEqual(refundZsat);
  await listZsat(refunds, request, listedZsat);
  await expectBalance(refunds, 2n * refundZsat + 100n - listedZsat);
  // TRANSFER of the other refund in full: no other note holds that much.
  await transferZsat(refunds, request, sellerAddress, refundZsat);
  await expectBalance(refunds, refundZsat + 100n - listedZsat);

  // E: stakes the minimum from one note, unstakes, and transfers the released ZSAT.
  const unstaker = await openWallet(browser, request, UNSTAKE_WALLET_SEED);
  await recordUsedViewKeyIndexes(unstaker, UNSTAKE_WALLET_SEED, 24);
  const stakeZsat = market.minimumStakeAtomic / ATOMIC_PER_ZSAT;
  await transferZsat(seller, request, await zsatAddress(UNSTAKE_WALLET_SEED), stakeZsat + 100n);
  await expectBalance(unstaker, stakeZsat + 100n);
  const stakeTxid = await stakeNode(unstaker, request);
  await expectBalance(unstaker, 100n);
  await unstakeNode(unstaker, request, stakeTxid, `${(stakeZsat + 100n).toLocaleString('en-US')} ZSAT`);
  await transferZsat(unstaker, request, sellerAddress, stakeZsat);
  await expectBalance(unstaker, 100n);
});
