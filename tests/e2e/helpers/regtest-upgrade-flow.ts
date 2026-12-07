import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { REGTEST_NODE_URL as NODE_URL, REGTEST_WALLET_HELPER_URL } from './regtest-nodes-ports';
import { mineToMarketOpening } from './automatic-node-digest';
import { confirmAndMine } from './regtest-nodes-flow-helpers';
import { minimumStandardLotZsat } from '../../../src/market/list-lot-limits';
import { ATOMIC_PER_ZSAT, minLotPriceSatsForRuleVersion } from 'zerosats-validator/consensus/params';

// The rule upgrade E2E (regtest-nodes-upgrade.spec.ts) drives the node's own signalling (ZSAT_DIGEST_UPGRADE_SIGNAL)
// through validator 4c4694322's normal lane, as the validator session's guide (2026-11-25) describes. Rule hashes stay
// in the E2E server: this file only ever names a lane and a version.

type Proposal = { V: number; H: number; status: string; windowEndHeight: number; channel: string };
type NodeStatus = {
  height: number;
  ruleVersion: number;
  upgrade: { status: string; runningVersion: number; quietPeriod: boolean;
    lockedUpgrade: { V: number; H: number } | null; proposals: Proposal[] };
  digest: { state: string; pendingTxid: string | null; lastError: string | null;
    upgradeSignal?: { state: string; reason?: string } };
};

export async function nodeStatus(request: APIRequestContext): Promise<NodeStatus> {
  return await (await request.get(`${NODE_URL}/status`)).json() as NodeStatus;
}

async function mineBlocks(request: APIRequestContext, blocks: number): Promise<number> {
  const response = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`, { data: { blocks },
    timeout: 31 * 60_000 });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).tipHeight as number;
}

// Mines to `targetHeight` in steps that keep the node's DIGESTs (and so its signal and its valid-node standing) fresh.
// It can end a block or two past the target when a DIGEST has to be mined.
export async function mineWithDigests(request: APIRequestContext, targetHeight: number): Promise<number> {
  await mineToMarketOpening(request, targetHeight);
  return (await nodeStatus(request)).height;
}

// Restarts the node signalling `normal:<version>` (same key, data directory and DIGEST state) and returns the
// proposal once it signals: the node opens it with a DIGEST that a block has to confirm.
export async function signalUpgrade(request: APIRequestContext, version: number): Promise<Proposal> {
  const started = Date.now();
  const restarted = await request.post(`${REGTEST_WALLET_HELPER_URL}/restart-node`,
    { data: { upgrade: { lane: 'normal', version } }, timeout: 35 * 60_000 });
  expect(restarted.ok(), await restarted.text()).toBe(true);
  console.info(`node restart to signal v${version} took ${Math.round((Date.now() - started) / 1000)} s`);
  let proposal: Proposal | undefined;
  await expect.poll(async () => {
    const status = await nodeStatus(request);
    proposal = status.upgrade.proposals.find((entry) => entry.V === version && entry.channel === 'normal');
    if (proposal?.status === 'SIGNALING') return 'signaling';
    if (status.digest.pendingTxid) await mineBlocks(request, 1);
    return `${status.digest.upgradeSignal?.state ?? 'no signal state'} ${status.digest.upgradeSignal?.reason ?? ''} `
      + `digest ${status.digest.state} ${status.digest.lastError ?? ''} proposal ${proposal?.status ?? 'none'}`;
  }, { timeout: 5 * 60_000, intervals: [2_000], message: `v${version} proposal did not start signalling` })
    .toBe('signaling');
  return proposal!;
}

export async function mineToLockIn(request: APIRequestContext, proposal: Proposal): Promise<void> {
  await mineWithDigests(request, proposal.windowEndHeight + 1);
  const locked = (await nodeStatus(request)).upgrade.proposals.find((entry) => entry.V === proposal.V
    && entry.H === proposal.H);
  expect(locked?.status, `v${proposal.V} after its window`).toBe('LOCKED_IN');
}

// Into the quiet period [H - 12, H) for the next block: the tip at H - 13 (a DIGEST may add a block or two).
export async function mineIntoQuietPeriod(request: APIRequestContext, activationHeight: number): Promise<void> {
  await mineWithDigests(request, activationHeight - 13);
  const status = await nodeStatus(request);
  expect(status.height).toBeLessThanOrEqual(activationHeight - 6);
  expect(status.upgrade.quietPeriod).toBe(true);
}

// Past H: the tip at H, so blocks from H on run the new rules and lots confirmed before H have expired.
export async function mineThroughActivation(request: APIRequestContext, version: number, activationHeight: number) {
  await mineWithDigests(request, activationHeight);
  const status = await nodeStatus(request);
  expect(status.height).toBeGreaterThanOrEqual(activationHeight);
  expect([status.ruleVersion, status.upgrade.quietPeriod, status.upgrade.status, status.upgrade.runningVersion])
    .toEqual([version, false, 'CURRENT', 3]);
}

export async function goTo(page: Page, link: 'Trade' | 'Transfer') {
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: link, exact: true })
    .click();
}

const QUIET_REFUSAL = 'Listing, buying and transfers are paused until then, so no transaction was created.';

// Ends the open transaction dialog: confirmed (mined), or refused for the quiet period before anything is signed.
async function finish(page: Page, request: APIRequestContext, expected: 'confirmed' | 'quiet') {
  if (expected === 'confirmed') {
    await confirmAndMine(page, request);
  } else {
    await page.getByRole('button', { name: 'Confirm signature' }).click();
    await expect(page.locator('.transaction-status')).toContainText(QUIET_REFUSAL, { timeout: 2 * 60_000 });
  }
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
}

// The smallest standard lot at the current price, as the page computes it. Over thousands of blocks without buyers
// the price falls, and the smallest lot grows with it.
export async function smallestLotZsat(request: APIRequestContext): Promise<bigint> {
  const price = (await (await request.get(`${NODE_URL}/market/price`)).json()).currentPrice as number;
  return minimumStandardLotZsat(price, minLotPriceSatsForRuleVersion((await nodeStatus(request)).ruleVersion));
}

// LIST of one smallest lot at the current price (the ladder's first row); confirmed, it waits until the node has the
// presignature. Returns the listed ZSAT.
export async function listAtCurrentPrice(page: Page, request: APIRequestContext,
  expected: 'confirmed' | 'quiet' = 'confirmed'): Promise<bigint> {
  const zsat = await smallestLotZsat(request);
  const before = new Set(await openListingIds(request));
  await goTo(page, 'Trade');
  await page.getByRole('tab', { name: 'List', exact: true }).click();
  await page.locator('.market-ladder tbody tr').nth(0).getByRole('button', { name: 'List', exact: true }).click();
  await page.getByLabel('ZSAT to list').fill(zsat.toString());
  await page.getByRole('button', { name: 'Submit listing', exact: true }).click();
  await finish(page, request, expected);
  if (expected === 'quiet') return zsat;
  let listingTxid: string | undefined;
  await expect.poll(async () => {
    listingTxid = (await openListingIds(request)).find((id) => !before.has(id));
    if (!listingTxid) return -1;
    return (await (await request.get(`${NODE_URL}/listings/${listingTxid}/presigs`)).json()).presigs.length;
  }, { timeout: 2 * 60_000, message: 'the LIST or its presignatures did not reach the node' })
    .toBeGreaterThan(0);
  return zsat;
}

async function openListingIds(request: APIRequestContext): Promise<string[]> {
  const lots = (await (await request.get(`${NODE_URL}/market/lots?limit=100`)).json()).lots as
    Array<{ listingTxid: string }>;
  return [...new Set(lots.map((lot) => lot.listingTxid))];
}

// BUY of the first lot offered at the selected price. Returns the ZSAT values of the open lots before it, one of
// which the BUY takes.
export async function buyOneLot(page: Page, request: APIRequestContext,
  expected: 'confirmed' | 'quiet' = 'confirmed'): Promise<bigint[]> {
  const lots = (await (await request.get(`${NODE_URL}/market/lots?limit=100`)).json()).lots as
    Array<{ valueAtomic: string }>;
  await goTo(page, 'Trade');
  await page.getByRole('tab', { name: 'Buy', exact: true }).click();
  const first = page.locator('.market-lot-list input[type="checkbox"]').first();
  await expect(first).toBeEnabled({ timeout: 2 * 60_000 });
  await first.check();
  await page.getByRole('button', { name: 'Buy selected lots', exact: true }).click();
  await finish(page, request, expected);
  return lots.map((lot) => BigInt(lot.valueAtomic) / ATOMIC_PER_ZSAT);
}

// CANCEL from My trades → Selling of the first `lots` lots the seller can cancel now, or of all of them.
export async function cancelLots(page: Page, request: APIRequestContext, lots: number | 'all'): Promise<number> {
  await goTo(page, 'Trade');
  await page.getByRole('tab', { name: 'My trades', exact: true }).click();
  const checkboxes = page.locator('[role="tabpanel"] .market-lot-list input[type="checkbox"]:enabled');
  await expect(checkboxes.first()).toBeVisible({ timeout: 2 * 60_000 });
  const count = lots === 'all' ? await checkboxes.count() : lots;
  for (let index = 0; index < count; index += 1) await checkboxes.nth(index).check();
  await page.getByRole('button', { name: new RegExp(`^Cancel ${count} lots?$`) }).click();
  await finish(page, request, 'confirmed');
  return count;
}

// A semi-private TRANSFER (the wallet pays the network fee).
export async function transferZsat(page: Page, request: APIRequestContext, recipient: string, zsat: bigint,
  expected: 'confirmed' | 'quiet' = 'confirmed') {
  await goTo(page, 'Transfer');
  await page.getByRole('tab', { name: 'ZSAT' }).click();
  await page.getByLabel('Recipient address').fill(recipient);
  await page.getByLabel('Amount').fill(zsat.toString());
  await page.locator('.advanced-privacy-mode summary').click();
  await page.locator('input[name="privacy-payment-mode"][value="semi"]').check();
  await page.getByRole('button', { name: 'Sign and send transfer' }).click();
  await finish(page, request, expected);
}

export async function expectNotice(page: Page, text: RegExp | null) {
  const notice = page.locator('.upgrade-notice');
  if (text === null) await expect(notice).toHaveCount(0, { timeout: 2 * 60_000 });
  else await expect(notice).toContainText(text, { timeout: 2 * 60_000 });
}
