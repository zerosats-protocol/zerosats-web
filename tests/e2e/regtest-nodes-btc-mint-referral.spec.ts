import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { bitcoinAddressToScriptHex, decodeReferralCode, protocolDestinations } from 'zerosats-validator/consensus/browser';
import { mintReferralSats } from 'zerosats-validator/consensus/params';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { REGTEST_STAKE_BUYER_SEED, REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { confirmAndMine, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { captureNoteScans } from './helpers/scan-capture';
import { connectAcknowledgingBackup } from './backup-prompt';

// The "btc-10pct" MINT referral (validator 5dad9c4d3, design DESIGN-MINT-REFERRAL-BTC-20261207) on a regtest node that
// runs it: start the node with ZSAT_E2E_MINT_REFERRAL_MODE=btc-10pct (src/server/regtest-paths.ts), project
// regtest-nodes-btc. A referrer mints, a minter with its code is told it pays nothing until the referrer registers a
// payout address, then a second minter pays the referrer 10% of the payment in the MINT itself.
test.skip(process.env.ZSAT_E2E_MINT_REFERRAL_MODE !== 'btc-10pct',
  'needs the regtest node started with ZSAT_E2E_MINT_REFERRAL_MODE=btc-10pct');

const THIRD_SEED = new Uint8Array(32).fill(33);
const SATS_PER_BTC = 100_000_000;
// One share at the first btc-10pct stage (design section 4): the MINT payment P of each MINT here.
const SHARE_PRICE_SATS = '100000';

type ScannedMint = {
  txid: string; buyerPk: string; totalPriceSats: string; referralSats?: string; referralPaidSats?: string;
  referrerPk?: string | null; allocatedAtomic?: string; referralPayoutScriptHex?: string | null; referralIgnoredReason?: string | null;
};

test('a btc-10pct MINT pays 10% to a registered referrer and nothing to one without a payout address', async (
  { browser, request },
) => {
  test.setTimeout(30 * 60_000);
  const referrerWallet = await createTaprootTestWallet(REGTEST_STAKE_SELLER_SEED);
  const earlyWallet = await createTaprootTestWallet(THIRD_SEED);
  const buyerWallet = await createTaprootTestWallet(REGTEST_STAKE_BUYER_SEED);
  for (const wallet of [referrerWallet, earlyWallet, buyerWallet]) {
    const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
      data: { address: wallet.address, outputs: [5_000_000, 300_000] },
    });
    expect(funded.ok()).toBe(true);
  }
  const status = await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json();
  expect(status.referralMode).toBe('btc-10pct');

  // The referrer mints one share: 10,000 ZSAT, all to the buyer, at the first stage's 100,000 sats.
  const referrer = await openWallet(browser, referrerWallet);
  // In-app navigation: a page load would drop the wallet session.
  await referrer.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Mint', exact: true }).click();
  await expect(referrer.locator('.mint-stage-card')).toContainText('100,000', { timeout: 60_000 });
  await mintShares(referrer, 1, 1);
  await referrer.keyboard.press('Escape');
  await referrer.locator('footer').getByRole('button', { name: /Referral/ }).click();
  const codeValue = referrer.locator('.referral-code-value strong').first();
  await expect(codeValue).toHaveText(/^\S+1\S+$/, { timeout: 60_000 });
  const referralCode = (await codeValue.textContent())?.trim() ?? '';
  const referrerPk = String(decodeReferralCode(referralCode, 'regtest').ownerPk);
  await expect(referrer.locator('.referral-page')).toContainText('To receive mint referrals: mint at least 1 share');

  // Before the referrer registers a payout address, a MINT with its code stops once to say the referral is not paid,
  // and on confirmation pays the whole payment to the treasury.
  const early = await openWallet(browser, earlyWallet);
  const earlyScans = await captureNoteScans(early);
  await reviewMintWithCode(early, referralCode);
  await early.getByRole('button', { name: 'Confirm signature' }).click();
  const unpaidNotice = early.locator('.transaction-dialog [role="alert"]');
  await expect(unpaidNotice).toContainText('has not registered a Bitcoin payout address yet', { timeout: 60_000 });
  await expect(unpaidNotice).toContainText('the whole payment goes to the project treasury');
  const earlyTxids = await signAndMine(early, request);
  const unpaid = await scannedMint(earlyScans, (mint) => earlyTxids.includes(mint.txid));
  // The builder writes no referrer into a MINT it does not pay (payload referrerPk "0", validator wallet-api/mint.mjs),
  // so the chain records no reason: NO_PAYOUT_SCRIPT is what the confirmation showed.
  expect(unpaid).toMatchObject({ totalPriceSats: SHARE_PRICE_SATS, referralPaidSats: '0', referrerPk: null,
    referralIgnoredReason: null });
  const unpaidOutputs = await transactionOutputs(request, unpaid.txid);
  const treasury = String(protocolDestinations('regtest').treasuryScriptHex);
  expect(unpaidOutputs.find((output) => output.scriptHex === treasury)?.sats).toBe(BigInt(SHARE_PRICE_SATS));
  // Nothing goes to the address the referrer registers below.
  const referrerScript = bitcoinAddressToScriptHex(referrerWallet.address, 'regtest');
  expect(unpaidOutputs.filter((output) => output.scriptHex === referrerScript)).toEqual([]);

  // The referrer registers its wallet address on the referral page; the page then shows it with the advice to use an
  // address that receives only referrals (no explorer link on regtest).
  const payoutPanel = referrer.locator('.referral-payout .wallet-referrer-payout');
  await payoutPanel.getByRole('button', { name: 'Register payout address to enable referrals' })
    .click({ timeout: 120_000 });
  await confirmAndMine(referrer, request);
  await referrer.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await expect.poll(async () => {
    const view = await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json();
    return (view.referrers as Array<[string, { payoutScriptHex?: string }]>)
      .find(([ownerPk]) => ownerPk === referrerPk)?.[1].payoutScriptHex;
  }, { timeout: 120_000 }).toBe(referrerScript);
  const payout = referrer.locator('.referral-btc-payout');
  // Shown shortened, with the whole address in its title.
  await expect(payout.locator('code')).toHaveAttribute('title', referrerWallet.address, { timeout: 60_000 });
  await expect(payout).toContainText('you can use an address that receives only referrals');
  await expect(payout.getByRole('link', { name: 'View on a block explorer' })).toHaveCount(0);

  // A MINT with the code now stops once to show the referrer's address and the 10%, and pays both in one transaction:
  // the treasury P - r and the referrer r.
  const buyer = await openWallet(browser, buyerWallet);
  const buyerScans = await captureNoteScans(buyer);
  await reviewMintWithCode(buyer, referralCode);
  await expect(buyer.locator('.mint-workspace')).toContainText('Referral split');
  await buyer.getByRole('button', { name: 'Confirm signature' }).click();
  const paidNotice = buyer.locator('.transaction-dialog [role="alert"]');
  await expect(paidNotice).toContainText(/This mint pays [\d,]+ sats \(10% of the payment\) to the referrer's address/,
    { timeout: 60_000 });
  await expect(paidNotice).toContainText(referrerWallet.address);
  // What the buyer receives, and the risk the buyer takes (validator 550bff7b1).
  await expect(buyer.locator('.transaction-dialog')).toContainText('you receive 10,000 ZSAT');
  await expect(buyer.locator('.transaction-dialog')).toContainText('you receive only about 9,000 ZSAT (90%)');
  // Its payments: the treasury's P - r and the referrer's r (twenty-fifth review L-4).
  const payments = buyer.locator('.transaction-dialog .transaction-output-row');
  await expect(payments.filter({ hasText: 'Mint payment' })).toContainText('90,000 sats');
  await expect(payments.filter({ hasText: 'Referrer (10%)' })).toContainText('10,000 sats');
  const buyerTxids = await signAndMine(buyer, request);
  const paid = await scannedMint(buyerScans, (mint) => buyerTxids.includes(mint.txid));
  const { referralSats } = mintReferralSats(BigInt(SHARE_PRICE_SATS));
  expect(referralSats).toBe(10_000n);
  expect(paid).toMatchObject({ allocatedAtomic: '1000000000000', totalPriceSats: SHARE_PRICE_SATS, referralPaidSats: referralSats.toString(), referrerPk,
    referralIgnoredReason: null, referralPayoutScriptHex: referrerScript });
  const paidOutputs = await transactionOutputs(request, paid.txid);
  expect(paidOutputs.find((output) => output.scriptHex === treasury)?.sats)
    .toBe(BigInt(SHARE_PRICE_SATS) - referralSats);
  expect(paidOutputs.filter((output) => output.scriptHex === referrerScript).map((output) => output.sats))
    .toEqual([referralSats]);
  for (const page of [referrer, early, buyer]) await page.context().close();
});

async function openWallet(browser: import('@playwright/test').Browser,
  wallet: Awaited<ReturnType<typeof createTaprootTestWallet>>): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  return page;
}

async function reviewMintWithCode(page: Page, code: string) {
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Mint', exact: true })
    .click();
  await page.locator('#mint-units').fill('1');
  await page.locator('.referral-code-input summary').click();
  await page.locator('#referral-code').fill(code);
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Sign and send the mint transaction' }).click();
}

// The second confirmation, after the dialog showed the referral outcome: signs, sends and mines the MINT. Returns the
// txids waiting in the mempool before the block (its commit and reveal): the scan lists every wallet's MINTs, so the
// row of this one is found by its txid.
async function signAndMine(page: Page, request: APIRequestContext): Promise<string[]> {
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  const { txids } = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/mempool`)).json() as { txids: string[] };
  expect((await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } })).ok()).toBe(true);
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' }))
    .toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  return txids;
}

async function scannedMint(scans: Awaited<ReturnType<typeof captureNoteScans>>,
  match: (mint: ScannedMint) => boolean): Promise<ScannedMint> {
  const find = () => scans.answers().flatMap((answer) => {
    const body = (answer as { body?: { blocks?: Array<{ mints?: ScannedMint[] }> } }).body;
    return (body?.blocks ?? []).flatMap((block) => block.mints ?? []);
  }).find(match);
  await expect.poll(() => find() !== undefined, { timeout: 120_000 }).toBe(true);
  return find()!;
}

async function transactionOutputs(request: APIRequestContext, txid: string) {
  const transaction = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/raw-tx?txid=${txid}`)).json() as {
    vout: Array<{ value: number; scriptPubKey: { hex: string } }> };
  return transaction.vout.map((output) => ({ scriptHex: output.scriptPubKey.hex,
    sats: BigInt(Math.round(output.value * SATS_PER_BTC)) }));
}
