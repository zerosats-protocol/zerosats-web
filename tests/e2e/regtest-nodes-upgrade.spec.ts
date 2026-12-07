import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { REGTEST_NODE_URL as NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import { deriveSpendKeyIdentity } from 'zerosats-validator/market-settlement-browser';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/consensus/params';
import { marketParameters } from '../../src/node/network-params';
import { REGTEST_STAKE_BUYER_SEED, REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { mineToMarketOpening, waitForAutomaticDigest } from './helpers/automatic-node-digest';
import { claimAll, confirmAndMine, mintShares, mineToHeight } from './helpers/regtest-nodes-flow-helpers';
import { connectAcknowledgingBackup } from './backup-prompt';
import {
  buyOneLot, cancelLots, expectNotice, goTo, listAtCurrentPrice, mineIntoQuietPeriod, mineThroughActivation,
  mineToLockIn, nodeStatus, signalUpgrade, transferZsat,
} from './helpers/regtest-upgrade-flow';

// The v3 release (CTO 2026-11-26): the site, against a real node of validator 4c4694322, trades before, during and
// after two rule upgrades on one regtest chain, v1 → v2 → v3, through the node's own signalling on the normal lane.
// The v3 proposal opens as soon as v2 locks in (the "overlapping" order of the validator session's guide), so both
// activations come within about 3,200 blocks. The node's own stake is the only stake: the normal lane needs 90% of
// the active stakes, so a second stake that does not signal would fail the proposal.
// At each activation: two listings of one lot each made before H; the notice "rules vN take effect at block #H"; in
// the quiet period LIST, BUY and TRANSFER are refused before anything is signed while CANCEL of one lot goes through;
// from H,
// the other lot has expired, leaves the order book and its seller cancels it for the full amount; then LIST, BUY and
// TRANSFER under the new version. Long: the mint window, the market opening and the upgrades are about 17,000 blocks.
test.describe.configure({ mode: 'serial' });

// The panel shows the balance it last loaded until its opening effect starts a new load (Preact runs effects in a
// timeout after the next frame): read before then, run 4 took a balance from before a LIST. Waiting past that frame
// leaves the loading placeholder, then the new balance.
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

async function zsatAddress(seed: Uint8Array): Promise<string> {
  const wallet = await createTaprootTestWallet(seed);
  const keys = await deriveSpendKeys({ signature: await wallet.signMessage(buildDerivationMessage({
    network: 'regtest', purpose: 'spend-key-v1' })) });
  return (await deriveSpendKeyIdentity({ spendSecret: keys.spendSecret, viewPk: keys.viewPk, network: 'regtest' }))
    .address;
}

// The node's own STAKE (its signing key), the only stake on the chain, and its first mined DIGEST.
async function stakeTheNode(page: Page, request: APIRequestContext) {
  await goTo(page, 'Transfer');
  await page.getByRole('button', { name: /Run a node/ }).click();
  const keys = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/node-public-key`)).json() as {
    publicKey: string; relayPayoutAddress: string };
  await page.getByLabel('Node public key').fill(keys.publicKey);
  await page.locator('.node-payout-preview').getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByLabel('Bitcoin payout address').fill(keys.relayPayoutAddress);
  await page.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(page, request);
  const stakes = (await (await request.get(`${NODE_URL}/status-view`)).json()).nodes.stakes as
    Array<{ stakeTxid: string }>;
  expect(stakes).toHaveLength(1);
  await waitForAutomaticDigest(request, stakes[0].stakeTxid);
  await expect.poll(async () => {
    await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
    const view = await (await request.get(`${NODE_URL}/status-view`)).json() as {
      nodes: { digests: Array<{ stakeTxid: string }> } };
    return view.nodes.digests.some((digest) => digest.stakeTxid === stakes[0].stakeTxid);
  }, { timeout: 2 * 60_000, message: 'the STAKE has no mined DIGEST' }).toBe(true);
}

// The ZSAT of the seller's lots that a rule upgrade expired, from the node's status view.
async function expiredZsat(request: APIRequestContext): Promise<bigint> {
  const listings = (await (await request.get(`${NODE_URL}/status-view`)).json()).market.listings as
    Array<{ lots: Array<{ status: string; valueAtomic: string }> }>;
  return listings.flatMap((listing) => listing.lots).filter((lot) => lot.status === 'upgrade_expired')
    .reduce((sum, lot) => sum + BigInt(lot.valueAtomic) / ATOMIC_PER_ZSAT, 0n);
}

// The quiet period before an activation: the notice says so; LIST, BUY and TRANSFER are refused before anything is
// signed; CANCEL of one lot goes through. The other lot stays open, to expire at H.
async function quietPeriodChecks(seller: Page, buyer: Page, request: APIRequestContext, version: number, H: number,
  recipient: string) {
  await expectNotice(seller, new RegExp(`Rules v${version} take effect at block #${H.toLocaleString('en')}`));
  await expectNotice(seller, /Listing, buying and transfers are paused until the new rules take effect/);
  await listAtCurrentPrice(seller, request, 'quiet');
  await buyOneLot(buyer, request, 'quiet');
  await transferZsat(seller, request, recipient, 25n, 'quiet');
  const before = await balance(seller);
  await cancelLots(seller, request, 1);
  await expect.poll(async () => (await balance(seller)) - before, { timeout: 2 * 60_000 }).toBeGreaterThan(0n);
  expect((await nodeStatus(request)).upgrade.quietPeriod).toBe(true);
}

// From the activation of `version`: the lot listed before H has expired, is out of the order book and its seller
// cancels it for the full amount; then LIST, a BUY of that lot and a TRANSFER under the new rules.
async function afterActivation(seller: Page, buyer: Page, request: APIRequestContext, version: number, H: number,
  recipient: string) {
  await mineThroughActivation(request, version, H);
  const expired = await expiredZsat(request);
  expect(expired, `ZSAT of the lots v${version} expired`).toBeGreaterThan(0n);
  await goTo(buyer, 'Trade');
  await buyer.getByRole('tab', { name: 'Buy', exact: true }).click();
  await expect(buyer.locator('.market-lot-list input[type="checkbox"]')).toHaveCount(0, { timeout: 2 * 60_000 });
  await goTo(seller, 'Trade');
  await seller.getByRole('tab', { name: 'My trades', exact: true }).click();
  await expect(seller.getByText('Expired by the rule upgrade · cancel to get it back').first())
    .toBeVisible({ timeout: 2 * 60_000 });
  const beforeCancel = await balance(seller);
  await cancelLots(seller, request, 'all');
  await expectBalance(seller, beforeCancel + expired);
  const listed = await listAtCurrentPrice(seller, request);
  await expectBalance(seller, beforeCancel + expired - listed);
  const buyerBefore = await balance(buyer);
  const offered = await buyOneLot(buyer, request);
  await expect.poll(async () => offered.includes((await balance(buyer)) - buyerBefore), { timeout: 2 * 60_000 })
    .toBe(true);
  await transferZsat(seller, request, recipient, 25n);
  await expectBalance(seller, beforeCancel + expired - listed - 25n);
}

test('trades before, in the quiet period of and after the rule v2 and v3 upgrades', async ({ browser, request }) => {
  test.setTimeout(5 * 60 * 60_000);
  const startedAt = Date.now();
  const log = async (what: string) => console.info(`${what} at block ${(await nodeStatus(request)).height}, `
    + `after ${Math.round((Date.now() - startedAt) / 60_000)} min`);
  const seller = await openWallet(browser, request, REGTEST_STAKE_SELLER_SEED);
  const buyer = await openWallet(browser, request, REGTEST_STAKE_BUYER_SEED);
  const buyerAddress = await zsatAddress(REGTEST_STAKE_BUYER_SEED);
  // Three MINTs of 20 shares: the smallest lot grows as the price falls over the thousands of blocks without buyers.
  await mintShares(seller, 3);
  await mintShares(buyer, 1);
  await mineToHeight(request, (await (await request.get(`${NODE_URL}/mint/stage`)).json()).mintCloseHeight as number);
  await claimAll(seller);
  await claimAll(buyer);
  await stakeTheNode(seller, request);
  const market = marketParameters('regtest') as unknown as { openFallbackDelayBlocks: number;
    marketWarmupBlocks: number };
  await mineToMarketOpening(request, (await nodeStatus(request)).height + market.openFallbackDelayBlocks
    + market.marketWarmupBlocks);
  await goTo(seller, 'Trade');
  await expect(seller.locator('.market-stage-label')).toHaveText('Market is open', { timeout: 2 * 60_000 });
  await log('market open');

  // Before v2, under rule version 1: two listings, one to cancel in the quiet period and one to expire at H.
  await listAtCurrentPrice(seller, request);
  await listAtCurrentPrice(seller, request);
  const v2 = await signalUpgrade(request, 2);
  await log(`v2 signalling (H ${v2.H})`);
  await mineToLockIn(request, v2);
  // Overlapping order: v3 opens as soon as v2 is locked in, and locks in before v2's H.
  const v3 = await signalUpgrade(request, 3);
  await log(`v2 locked in; v3 signalling (H ${v3.H})`);
  await mineToLockIn(request, v3);
  await log('v3 locked in');
  expect((await nodeStatus(request)).ruleVersion).toBe(1);
  await expectNotice(seller, new RegExp(`Rules v2 take effect at block #${v2.H.toLocaleString('en')}`));

  await mineIntoQuietPeriod(request, v2.H);
  await quietPeriodChecks(seller, buyer, request, 2, v2.H, buyerAddress);
  await log('v2 quiet period checked');
  await afterActivation(seller, buyer, request, 2, v2.H, buyerAddress);
  await expectNotice(seller, new RegExp(`Rules v3 take effect at block #${v3.H.toLocaleString('en')}`));
  await log('v2 active and traded');
  // Two listings under v2: one to cancel in the v3 quiet period and one to expire at v3's H.
  await listAtCurrentPrice(seller, request);
  await listAtCurrentPrice(seller, request);

  await mineIntoQuietPeriod(request, v3.H);
  await quietPeriodChecks(seller, buyer, request, 3, v3.H, buyerAddress);
  await log('v3 quiet period checked');
  await afterActivation(seller, buyer, request, 3, v3.H, buyerAddress);
  await expectNotice(seller, null);
  await log('v3 active and traded');
});
