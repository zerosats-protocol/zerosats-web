import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { protocolDestinations } from 'zerosats-validator/consensus/browser';
import { REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet, type TaprootTestWallet } from './helpers/taproot-test-wallet';
import { REGTEST_STAKE_BUYER_SEED, REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { confirmAndMine, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { mineTransactions, parentsFirst } from './helpers/regtest-chain';
import { connectAcknowledgingBackup } from './backup-prompt';

// Validator 550bff7b1 on a real chain: a MINT whose referral does not hold where it confirms buys only what the
// treasury received. The page stops what it can see before sending (facts changed while the wallet signed, another
// MINT of this wallet in flight to another referrer), and reports the one it cannot: the same wallet in two browsers.
test.skip(process.env.ZSAT_E2E_MINT_REFERRAL_MODE !== 'btc-10pct',
  'needs the regtest node started with ZSAT_E2E_MINT_REFERRAL_MODE=btc-10pct');

const TREASURY = String(protocolDestinations('regtest').treasuryScriptHex);
const CONTINUE = 'Continue without a referral (treasury receives all)';

test('a btc-10pct MINT whose referral no longer holds is stopped before sending, or reported', async (
  { browser, request },
) => {
  test.setTimeout(40 * 60_000);
  const seeds = [REGTEST_STAKE_SELLER_SEED, REGTEST_STAKE_BUYER_SEED, new Uint8Array(32).fill(33),
    new Uint8Array(32).fill(34), new Uint8Array(32).fill(35)];
  const wallets = await Promise.all(seeds.map((seed) => createTaprootTestWallet(seed)));
  for (const wallet of wallets) {
    const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, { data: { address: wallet.address,
      outputs: [3_000_000, 3_000_000, 3_000_000, 300_000, 300_000, 300_000] } });
    expect(funded.ok()).toBe(true);
  }
  const codeA = await registeredReferrer(browser, request, wallets[0]);
  const codeB = await registeredReferrer(browser, request, wallets[1]);

  // While one browser's wallet window is open, the same wallet's MINT to another referrer confirms and binds the
  // payer address: the signed MINT is not sent.
  const held = await openWallet(browser, wallets[2]);
  await reviewMintWithCode(held, codeB);
  await confirmSignature(held);
  await expect(dialogAlert(held)).toContainText('This mint pays 10,000 sats');
  await expect(held.locator('.transaction-dialog')).toContainText(
    'you receive only about 9,000 ZSAT (90%), and the bitcoin paid is not returned');
  await holdSigning(held);
  await confirmSignature(held);
  await expect.poll(() => held.evaluate(() => (window as unknown as { zsatSigning?: boolean }).zsatSigning))
    .toBe(true);
  const binding = await openWallet(browser, wallets[2]);
  await reviewMintWithCode(binding, codeA);
  await confirmSignature(binding);
  await expect(dialogAlert(binding)).toContainText('This mint pays 10,000 sats', { timeout: 60_000 });
  await confirmSignature(binding);
  await inMempool(binding);
  await mine(request);
  await inBlock(binding);
  expect(await binding.locator('.transaction-status').textContent()).not.toContain('The referral did not hold');
  const beforeRelease = await mempool(request);
  await held.evaluate(() => (window as unknown as { zsatRelease: () => void }).zsatRelease());
  await expect(dialogAlert(held)).toContainText('changed while your wallet was signing. Nothing was sent.',
    { timeout: 90_000 });
  expect(await mempool(request)).toEqual(beforeRelease);

  // Confirmed again, the dialog names the referrer the address is bound to; the user mints without one instead.
  await confirmSignature(held);
  await expect(dialogAlert(held)).toContainText('already bound to a referrer', { timeout: 60_000 });
  await held.getByRole('button', { name: CONTINUE }).click();
  await expect(held.locator('.transaction-dialog')).toContainText('This mint pays no referrer');
  await confirmSignature(held);
  await inMempool(held);
  const withoutReferral = await mempool(request);
  expect(await treasurySats(request, withoutReferral)).toEqual([100_000n]);
  await mine(request);
  await inBlock(held);
  expect(await held.locator('.transaction-status').textContent()).not.toContain('The referral did not hold');

  // In one browser, a second MINT to another referrer waits for the first.
  const first = await openWallet(browser, wallets[3]);
  await reviewMintWithCode(first, codeA);
  await confirmSignature(first);
  await expect(dialogAlert(first)).toContainText('This mint pays 10,000 sats', { timeout: 60_000 });
  await confirmSignature(first);
  await inMempool(first);
  await first.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await reviewMintWithCode(first, codeB);
  await confirmSignature(first);
  await expect(dialogAlert(first)).toContainText('pays a different referrer has not confirmed yet', { timeout: 60_000 });
  await expect(first.getByRole('button', { name: CONTINUE })).toBeVisible();
  await first.getByRole('button', { name: 'Back', exact: true }).click();

  // Another browser has no record of it. Both confirm in one block: one binds the payer, the other buys 9,000 ZSAT.
  const second = await openWallet(browser, wallets[3]);
  await reviewMintWithCode(second, codeB);
  await confirmSignature(second);
  await expect(dialogAlert(second)).toContainText('This mint pays 10,000 sats', { timeout: 60_000 });
  await confirmSignature(second);
  await inMempool(second);
  expect(await treasurySats(request, await mempool(request))).toEqual([90_000n, 90_000n]);
  await mine(request);
  const told = (page: Page) => page.getByText(/The referral did not hold when this mint confirmed\./u);
  await expect.poll(async () => await told(first).count() > 0 || await told(second).count() > 0,
    { timeout: 120_000 }).toBe(true);
  const short = await told(first).count() > 0 ? first : second;
  const other = short === first ? second : first;
  await expect(told(short).first()).toContainText('You received 9,000 ZSAT, 1,000 ZSAT less than confirmed.');
  // The notice outlives the five seconds a confirmed status stays. After a MINT the site opens the wallet panel, which
  // keeps it, as the mint page does, until it is closed.
  await short.waitForTimeout(6_000);
  await expect(short.locator('.transaction-status')).toContainText('The referral did not hold');
  await short.getByRole('button', { name: 'Dismiss transaction status' }).click();
  const kept = short.locator('#wallet-account-panel .mint-shortfall');
  await expect(kept).toContainText('9,000 ZSAT', { timeout: 60_000 });
  await short.keyboard.press('Escape');
  await short.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Mint', exact: true })
    .click();
  await expect(short.locator('main .mint-shortfall')).toContainText('9,000 ZSAT', { timeout: 60_000 });
  await short.locator('.wallet-account-trigger').click();
  await kept.getByRole('button', { name: 'Close' }).click();
  await expect(short.locator('.mint-shortfall')).toHaveCount(0);
  await expect(told(other)).toHaveCount(0);
  for (const page of [held, binding, first, second]) await page.context().close();

  // The page is closed while its MINT waits, and the other browser's MINT comes first in the block: opened again, the
  // page has no status of that MINT, and the wallet panel says what it bought.
  const waitingBefore = await mempool(request);
  const closed = await openWallet(browser, wallets[4]);
  await sendMintWithCode(closed, codeA);
  const closedTxids = (await mempool(request)).filter((txid) => !waitingBefore.includes(txid));
  const context = closed.context();
  await closed.close();
  const winner = await openWallet(browser, wallets[4]);
  await sendMintWithCode(winner, codeB);
  const winnerTxids = (await mempool(request)).filter((txid) => ![...waitingBefore, ...closedTxids].includes(txid));
  expect(await treasurySats(request, [...closedTxids, ...winnerTxids])).toEqual([90_000n, 90_000n]);
  await mineTransactions(request, [...await parentsFirst(request, winnerTxids),
    ...await parentsFirst(request, closedTxids)]);
  await inBlock(winner);
  await expect(told(winner)).toHaveCount(0);
  const reopened = await openWallet(browser, wallets[4], context);
  await expect(reopened.locator('.transaction-status')).toHaveCount(0);
  await reopened.locator('.wallet-account-trigger').click();
  const notice = reopened.locator('#wallet-account-panel .mint-shortfall');
  await expect(notice).toContainText('You received 9,000 ZSAT, 1,000 ZSAT less than confirmed.', { timeout: 60_000 });
  // Still there after another visit, until it is closed.
  await reopened.close();
  const again = await openWallet(browser, wallets[4], context);
  await again.locator('.wallet-account-trigger').click();
  await again.locator('#wallet-account-panel .mint-shortfall').getByRole('button', { name: 'Close' }).click();
  await expect(again.locator('.mint-shortfall')).toHaveCount(0);
  for (const open of [context, winner.context()]) await open.close();
});

const dialogAlert = (page: Page) => page.locator('.transaction-dialog [role="alert"]');
const confirmSignature = (page: Page) => page.getByRole('button', { name: 'Confirm signature' }).click();
const inMempool = (page: Page) => expect(page.locator('.transaction-status li.current'))
  .toHaveText('In mempool', { timeout: 90_000 });

// The step list names "Confirmed" from the start; only the completed step says the node has the block.
const inBlock = (page: Page) => expect(page.locator('.transaction-status li.complete')
  .filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 90_000 });

async function sendMintWithCode(page: Page, code: string) {
  await reviewMintWithCode(page, code);
  await confirmSignature(page);
  await expect(dialogAlert(page)).toContainText('This mint pays 10,000 sats', { timeout: 60_000 });
  await confirmSignature(page);
  await inMempool(page);
}

// In a given context the page finds what an earlier one stored.
async function openWallet(browser: Browser, wallet: TaprootTestWallet, context?: BrowserContext): Promise<Page> {
  const page = await (context ?? await browser.newContext()).newPage();
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
    hideMempoolSpent: true });
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  return page;
}

// Mints one share and registers the wallet's address for referral payments; returns the wallet's referral code.
async function registeredReferrer(browser: Browser, request: APIRequestContext, wallet: TaprootTestWallet) {
  const page = await openWallet(browser, wallet);
  await mintShares(page, 1, 1);
  await page.keyboard.press('Escape');
  await page.locator('footer').getByRole('button', { name: /Referral/ }).click();
  const codeValue = page.locator('.referral-code-value strong').first();
  await expect(codeValue).toHaveText(/^\S+1\S+$/, { timeout: 60_000 });
  const code = (await codeValue.textContent())?.trim() ?? '';
  await page.locator('.referral-payout .wallet-referrer-payout')
    .getByRole('button', { name: 'Register payout address to enable referrals' }).click({ timeout: 120_000 });
  await confirmAndMine(page, request);
  await page.context().close();
  return code;
}

async function reviewMintWithCode(page: Page, code: string) {
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Mint', exact: true })
    .click();
  await page.locator('#mint-units').fill('1');
  if (!await page.locator('#referral-code').isVisible()) await page.locator('.referral-code-input summary').click();
  await page.locator('#referral-code').fill(code);
  // A page that has just minted is still in review, with the new code.
  const review = page.getByRole('button', { name: 'Review mint' });
  if (await review.isVisible()) await review.click();
  await page.getByRole('button', { name: 'Sign and send the mint transaction' }).click();
  await expect(page.locator('.transaction-dialog')).toContainText('You receive');
}

// Keeps the wallet's signing window open until zsatRelease is called.
const holdSigning = (page: Page) => page.evaluate(() => {
  type Sign = (...args: unknown[]) => Promise<unknown>;
  const target = window as unknown as { unisat: { signPsbt: Sign; signPsbts: Sign }; zsatSigning: boolean;
    zsatRelease: () => void };
  const released = new Promise<void>((resolve) => { target.zsatRelease = resolve; });
  for (const name of ['signPsbt', 'signPsbts'] as const) {
    const sign = target.unisat[name];
    target.unisat[name] = async (...args) => {
      target.zsatSigning = true;
      await released;
      return sign(...args);
    };
  }
});

async function mempool(request: APIRequestContext): Promise<string[]> {
  const { txids } = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/mempool`)).json() as { txids: string[] };
  return [...txids].sort();
}

async function mine(request: APIRequestContext) {
  expect((await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } })).ok()).toBe(true);
}

// What each MINT among these transactions pays the treasury.
async function treasurySats(request: APIRequestContext, txids: readonly string[]): Promise<bigint[]> {
  const amounts: bigint[] = [];
  for (const txid of txids) {
    const transaction = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/raw-tx?txid=${txid}`)).json() as {
      vout: Array<{ value: number; scriptPubKey: { hex: string } }> };
    for (const { value, scriptPubKey } of transaction.vout) {
      if (scriptPubKey.hex === TREASURY) amounts.push(BigInt(Math.round(value * 100_000_000)));
    }
  }
  return amounts;
}
