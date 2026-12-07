import { expect, test, type Page } from '@playwright/test';
import { REGTEST_NODE_URL as NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { buildDerivationMessage, deriveSpendKeys } from 'zerosats-validator/consensus/browser';
import { deriveSpendKeyIdentity } from 'zerosats-validator/market-settlement-browser';
import { marketParameters, mintParameters } from '../../src/node/network-params';
import { ATOMIC_PER_ZSAT, ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';
import { REGTEST_STAKE_BUYER_SEED, REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { mineToMarketOpening, waitForAutomaticDigest } from './helpers/automatic-node-digest';
import { unstakeNode } from './helpers/regtest-node-unstake';
import { captureNoteScans } from './helpers/scan-capture';
import { TEST_LOT_ZSAT, claimAll, confirmAndMine, mintShares, mineToHeight } from './helpers/regtest-nodes-flow-helpers';
import { decodeReferralCode } from 'zerosats-validator/consensus/browser';
import { REFERRAL_CODE_HRP } from 'zerosats-validator/consensus/params';
import { checkSummaryDialogLayout } from './helpers/summary-dialog-layout';
import { connectAcknowledgingBackup } from './backup-prompt';

test.describe.configure({ mode: 'serial' });

// Node page screenshots for design review at desktop and phone widths, in Chinese.
async function captureNodePage(page: Page, state: string) {
  const original = page.viewportSize();
  const route = new URL(page.url());
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const [name, size] of [['1280', { width: 1280, height: 900 }], ['390', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(size);
    await page.screenshot({ path: `reports/node-page-20261109/node-${state}-${name}.png`, fullPage: true });
  }
  if (original) await page.setViewportSize(original);
  expect(route.pathname).toMatch(/\/node$/);
}

function parseZsat(text: string | null): bigint {
  const digits = (text ?? '').replace(/ZSAT|,|\s/g, '');
  if (!/^[0-9]+$/.test(digits)) throw new Error(`not a ZSAT balance: ${text}`);
  return BigInt(digits);
}

// Rows of the market History table whose type cell is exactly `type` (Buy, Sold, Cancel, ...).
function historyRows(page: Page, type: string) {
  return page.locator('.wallet-history-table tbody tr')
    .filter({ has: page.getByRole('cell', { name: type, exact: true }) });
}

async function showAccountBalance(page: Page) {
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') {
    await trigger.click();
    // The panel shows the balance it last loaded until its opening effect starts a new load (Preact runs effects in a
    // timeout after the next frame); past that frame it shows the loading placeholder, then the new balance.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(() =>
      setTimeout(resolve)))));
  }
  const show = page.getByRole('button', { name: 'Show balance' });
  if (await show.count()) await show.click();
  return page.locator('#wallet-account-panel .wallet-balance-main');
}

// The ZSAT balance as one reading: the text that matched is the text parsed. Checking the text and reading it again
// was two readings, and a reload in between (the panel's own, or the 15 s refresh while it is open) left the second
// one on the loading placeholder, whose text is empty (web-v3 d96d2ba run, 2026-11-26: "not a ZSAT balance: ").
async function readAccountBalance(page: Page): Promise<bigint> {
  const balance = await showAccountBalance(page);
  let text = '';
  await expect.poll(async () => {
    text = (await balance.textContent()) ?? '';
    return text;
  }, { timeout: 90_000 }).toMatch(/^[\d,]+ ZSAT$/);
  return parseZsat(text);
}

// One MINT of 20 shares, a 25 ZSAT TRANSFER to the buyer, and the minimum node stake the stake form is filled with.
const MINTED_ZSAT = ZSAT_PER_SHARE * 20n;
const TRANSFER_ZSAT = 25n;
const STAKE_ZSAT = 100_000n;
const zsat = (amount: bigint) => `${amount.toLocaleString('en')} ZSAT`;

async function showVoucherCount(page: Page): Promise<number> {
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const show = page.getByRole('button', { name: 'Show balance' });
  if (await show.count()) await show.click();
  const vouchers = page.locator('#wallet-account-panel .wallet-account-holdings').getByText(/Privacy vouchers/);
  // While the panel scans, the count is a skeleton: wait for the number instead of reading the bare label.
  await expect(vouchers).toHaveText(/Privacy vouchers\s*[\d,]+/, { timeout: 45_000 });
  const text = await vouchers.textContent();
  const count = Number((text ?? '').replace('Privacy vouchers', '').replaceAll(',', '').trim());
  expect(Number.isSafeInteger(count)).toBe(true);
  return count;
}

// A nodes-mode build against a real node-api (scripts/e2e-regtest-node.mjs, see playwright.config.ts): the page must
// read the node over Chromium's own fetch, which the unreachable signet-nodes node cannot show.

test('nodes mode reads the chain height from a real node in the browser', async ({ page, request }) => {
  const nodeHeight = (await (await request.get(`${NODE_URL}/status`)).json()).height as number;
  const nodeResponses: string[] = [];
  const pageErrors: string[] = [];
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === NODE_URL && response.ok()) nodeResponses.push(url.pathname);
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('/en/status');
  const heightRow = page.locator('.status-row', { hasText: 'Bitcoin block height' });
  await expect(heightRow.locator('strong')).toHaveText(`#${nodeHeight.toLocaleString('en')}`, { timeout: 30_000 });
  await expect(page.getByText('Node data is temporarily unavailable.')).toHaveCount(0);
  expect(nodeResponses).toContain('/status');
  expect(pageErrors).toEqual([]);
});

test('nodes mode shows a disabled mint countdown from node status', async ({ page, request }) => {
  const actualStatus = await (await request.get(`${NODE_URL}/status`)).json();
  const mintStartHeight = actualStatus.height + 51;
  const mintCloseHeight = mintStartHeight + mintParameters().durationBlocks;
  await page.route(`${NODE_URL}/status`, async (route) => {
    await route.fulfill({ json: { ...actualStatus, stats: { ...actualStatus.stats, mintStartHeight } } });
  });
  await page.route(`${NODE_URL}/mint/stage`, async (route) => {
    const response = await route.fetch();
    const stage = await response.json();
    await route.fulfill({ json: { ...stage, mintCloseHeight } });
  });
  await page.goto('/en/mint');
  await expect(page.getByText(`Mint opens in 50 blocks (about 8 hours)`)).toBeVisible();
  await expect(page.locator('main .mint-primary-form')
    .getByRole('button', { name: /Review mint|Connect wallet/ })).toBeDisabled();
});

// A MINT in nodes mode: built in the page, signed by an injected Taproot wallet (UniSat-shaped), relayed by the node
// and confirmed in a block the test mines.
test('nodes mode restores presign upload after a preconfirmation refresh and completes the market lifecycle',
  async ({ page, browser, request }) => {
  test.setTimeout(90 * 60_000);
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(9));
  // Two outputs: one pays the MINT, the other funds the payload carrier.
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`,
    { data: { address: wallet.address, outputs: [5_000_000, 300_000] } });
  expect(funded.ok()).toBe(true);
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });

  const sellerWallet = await createTaprootTestWallet(REGTEST_STAKE_SELLER_SEED);
  const buyerWallet = await createTaprootTestWallet(REGTEST_STAKE_BUYER_SEED);
  for (const marketWallet of [sellerWallet, buyerWallet]) {
    const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
      data: { address: marketWallet.address, outputs: [5_000_000, 300_000] },
    });
    expect(funded.ok()).toBe(true);
  }
  const sellerContext = await browser.newContext();
  const sellerPage = await sellerContext.newPage();
  const buyerContext = await browser.newContext();
  const buyerPage = await buyerContext.newPage();
  await injectTaprootTestWallet(sellerPage, sellerWallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await injectTaprootTestWallet(buyerPage, buyerWallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  const sellerScans = await captureNoteScans(sellerPage);
  sellerPage.on('console', (message) => {
    if (message.type() === 'error') console.info(`seller page console error: ${message.text()}`);
  });
  buyerPage.on('console', (message) => {
    if (message.type() === 'error') console.info(`buyer page console error: ${message.text()}`);
  });
  // A transaction the page could not send logs its cause to the console; the run log keeps it.
  page.on('console', (message) => {
    if (message.type() === 'error') console.info(`page console error: ${message.text()}`);
  });
  const relayed: string[] = [];
  page.on('response', (response) => {
    if (new URL(response.url()).pathname === '/relay/tx' && response.ok()) relayed.push(response.url());
  });

  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
  await sellerPage.goto('/en/transfer');
  await connectAcknowledgingBackup(sellerPage);
  await expect(sellerPage.locator('#wallet-account-panel')).toBeVisible();
  // One MINT of 20 shares covers the regtest minimum stake plus the lots listed later; it costs 20 shares at the
  // first stage price, inside the 5,000,000-sat funding output.
  await mintShares(sellerPage, 1);
  await buyerPage.goto('/en/transfer');
  await connectAcknowledgingBackup(buyerPage);
  await expect(buyerPage.locator('#wallet-account-panel')).toBeVisible();
  await mintShares(buyerPage, 1);
  // In-app navigation: a page load would drop the connected wallet, which lives only in this page.
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Mint', exact: true }).click({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Sign and send the mint transaction' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  // Commit and reveal both went through the node.
  expect(relayed).toHaveLength(2);
  await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  // CLAIM opens when the mint window closes: mine to the close height the node reports.
  const closeHeight = (await (await request.get(`${NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await page.locator('.site-header .brand').click();
  await expect(page.getByRole('link', { name: 'Minting has ended · View mint results' }))
    .toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Mint', exact: true })).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator('.home-pending-claim')).toBeVisible({ timeout: 60_000 });
  const originalViewport = page.viewportSize();
  expect(originalViewport).not.toBeNull();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: 'reports/final-preview-20261108/regtest-home-pending-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.home-pending-claim')).toBeVisible();
  await page.screenshot({ path: 'reports/final-preview-20261108/regtest-home-pending-mobile.png' });
  await page.setViewportSize(originalViewport!);
  await claimAll(sellerPage);
  await claimAll(buyerPage);
  await sellerPage.locator('footer').getByRole('button', { name: /Referral/ }).click();
  const claimedCodeValue = sellerPage.locator('.referral-code-value strong');
  await expect(claimedCodeValue).toHaveText(new RegExp(`^${REFERRAL_CODE_HRP.regtest}1`), { timeout: 60_000 });
  const claimedSellerReferralCode = (await claimedCodeValue.textContent())?.trim() ?? '';
  const referralViewport = sellerPage.viewportSize();
  await sellerPage.setViewportSize({ width: 1440, height: 1000 });
  // The wallet panel no longer shows the code: it has a Referral entry that leads to this page.
  await sellerPage.locator('.wallet-account-trigger').click();
  await expect(sellerPage.locator('#wallet-account-panel').getByRole('button', { name: /^Referral/ })).toBeVisible();
  await expect(sellerPage.locator('#wallet-account-panel')).not.toContainText(claimedSellerReferralCode);
  await sellerPage.locator('.wallet-account-trigger').click();
  if (referralViewport) await sellerPage.setViewportSize(referralViewport);
  const claimedSellerOwnerPk = decodeReferralCode(claimedSellerReferralCode, 'regtest').ownerPk;
  const referrersAfterClaim = (await (await request.get(`${NODE_URL}/status-view`)).json()).referrers as Array<[
    string, { eligible: boolean }
  ]>;
  expect(referrersAfterClaim.find(([ownerPk]) => ownerPk === claimedSellerOwnerPk)?.[1].eligible).toBe(true);
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Transfer', exact: true })
    .click();
  await page.getByRole('tab', { name: 'Privacy vouchers' }).click();
  await expect(page.locator('#voucher-recipient')).toBeVisible();
  await page.getByRole('tab', { name: 'ZSAT' }).click();
  await page.locator('.advanced-privacy-mode summary').click();
  await expect(page.locator('input[name="privacy-payment-mode"][value="full"]')).toBeEnabled();
  await page.locator('.advanced-privacy-mode summary').click();
  await page.locator('.wallet-account-trigger').click();
  await page.locator('#wallet-account-panel').getByRole('button', { name: 'Claim →' }).click();
  await page.getByRole('button', { name: 'Sign and send the claim transaction' }).click({ timeout: 60_000 });
  await checkSummaryDialogLayout(page, 'claim');
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 });
  // One more commit and reveal, now for the CLAIM.
  expect(relayed).toHaveLength(4);
  await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();

  const secondWallet = await createTaprootTestWallet(new Uint8Array(32).fill(10));
  const derivationMessage = buildDerivationMessage({ network: 'regtest', purpose: 'spend-key-v1' });
  const secondSignature = await secondWallet.signMessage(derivationMessage);
  const secondKeys = await deriveSpendKeys({ signature: secondSignature });
  const secondIdentity = await deriveSpendKeyIdentity({
    spendSecret: secondKeys.spendSecret,
    viewPk: secondKeys.viewPk,
    network: 'regtest',
  });
  // The transfer form is on the wallet page; the CLAIM left the page on the claim page.
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Transfer', exact: true })
    .click();
  await page.getByLabel('Recipient address').fill(secondIdentity.address);
  await page.getByLabel('Amount').fill('25');
  // Full privacy is open on regtest nodes builds; this transfer chooses semi privacy (the wallet pays the fee).
  await page.locator('.advanced-privacy-mode summary').click();
  await page.locator('input[name="privacy-payment-mode"][value="semi"]').check();
  await expect(page.locator('.privacy-payment-selector > p').first())
    .toHaveText('Your BTC wallet pays the network fee. Your ZSAT remains private notes.');
  // A self-paid operation never spends privacy vouchers: the count is the same before and after it confirms.
  const vouchersBeforeSelfPaidTransfer = await showVoucherCount(page);
  const availableBeforeTransfer = await readAccountBalance(page);
  await page.locator('.wallet-account-trigger').click();
  await page.getByRole('button', { name: 'Sign and send transfer' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  expect(relayed).toHaveLength(6);
  await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await expect.poll(async () => (await (await showAccountBalance(page)).textContent()) ?? '',
    { timeout: 60_000 }).toBe(zsat(availableBeforeTransfer - 25n));
  await expect.poll(() => showVoucherCount(page), { timeout: 60_000 }).toBe(vouchersBeforeSelfPaidTransfer);
  await page.locator('.wallet-account-trigger').click();

  await page.getByRole('tab', { name: 'Privacy vouchers' }).click();
  await page.getByRole('button', { name: 'Buy privacy vouchers', exact: true }).click();
  await page.getByRole('button', { name: 'Sign and send voucher purchase' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();


  // The node page has no tab of its own: it opens from the wallet page's "Run a node" button.
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await sellerPage.getByRole('button', { name: /Run a node/ }).click();
  await expect(sellerPage.locator('.node-payout-preview code')).toHaveAttribute('title', sellerWallet.address);
  await expect(sellerPage.getByLabel('Stake amount')).toHaveValue('100000');
  await sellerPage.getByLabel('Stake amount').fill('200001');
  await expect(sellerPage.getByRole('button', { name: 'Stake', exact: true })).toBeDisabled();
  await expect(sellerPage.getByText('The stake amount exceeds your available balance.')).toBeVisible();
  await sellerPage.getByLabel('Stake amount').fill('100000');
  const nodeKeys = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/node-public-key`)).json() as {
    publicKey: string;
    relayPayoutAddress: string;
  };
  const nodePublicKey = nodeKeys.publicKey;
  await sellerPage.getByLabel('Node public key').fill(nodePublicKey);
  await sellerPage.locator('.node-payout-preview').getByRole('button', { name: 'Change', exact: true }).click();
  await sellerPage.getByLabel('Bitcoin payout address').fill(nodeKeys.relayPayoutAddress);
  await captureNodePage(sellerPage, 'before-stake');
  await sellerPage.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(sellerPage, request);
  const stakes = (await (await request.get(`${NODE_URL}/status-view`)).json()).nodes.stakes as Array<{
    stakeTxid: string;
  }>;
  expect(stakes).toHaveLength(1);
  await waitForAutomaticDigest(request, stakes[0].stakeTxid);
  // The DIGEST is only pending in the mempool until a block takes it; a relay node counts as valid once it is mined.
  await expect.poll(async () => {
    const minedBlock = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
    expect(minedBlock.ok()).toBe(true);
    const view = await (await request.get(`${NODE_URL}/status-view`)).json() as {
      nodes: { digests: Array<{ stakeTxid: string }> };
    };
    return view.nodes.digests.some((digest) => digest.stakeTxid === stakes[0].stakeTxid);
  }, { timeout: 2 * 60_000, message: 'the STAKE has no mined DIGEST' }).toBe(true);
  await captureNodePage(sellerPage, 'after-stake');

  // Full privacy (H1): the page uses a relay node only when its payout script belongs to a valid staked node, so this
  // TRANSFER runs after the seller's STAKE, whose payout address is the relay wallet's, has a digest.
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Transfer', exact: true })
    .click();
  // Five vouchers come with the MINT and five from the voucher purchase above. The wallet rescans after the STAKE, so
  // the count is polled instead of read once.
  await expect.poll(() => showVoucherCount(page), { timeout: 60_000 }).toBe(10);
  const vouchersBefore = 10;
  await page.keyboard.press('Escape');
  const buyerSignature = await buyerWallet.signMessage(derivationMessage);
  const buyerKeys = await deriveSpendKeys({ signature: buyerSignature });
  const buyerIdentity = await deriveSpendKeyIdentity({
    spendSecret: buyerKeys.spendSecret,
    viewPk: buyerKeys.viewPk,
    network: 'regtest',
  });
  const senderUtxosResponse = await request.get(`${REGTEST_WALLET_HELPER_URL}/utxos?address=${wallet.address}`);
  expect(senderUtxosResponse.ok()).toBe(true);
  const senderUtxos = await senderUtxosResponse.json() as Array<{ txid: string; vout: number }>;
  const senderOutpoints = new Set(senderUtxos.map((utxo) => `${utxo.txid}:${utxo.vout}`));
  await page.getByLabel('Recipient address').fill(buyerIdentity.address);
  await page.getByLabel('Amount').fill('25');
  await page.locator('.advanced-privacy-mode summary').click();
  await page.locator('input[name="privacy-payment-mode"][value="full"]').check();
  const quoteResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/relay/quote');
  await page.getByRole('button', { name: 'Review' }).click();
  const quoteResponse = await quoteResponsePromise;
  expect(quoteResponse.ok(), await quoteResponse.text()).toBe(true);
  const quote = await quoteResponse.json() as { requiredVouchers: string };
  const quotedVouchers = Number(quote.requiredVouchers);
  expect(Number.isSafeInteger(quotedVouchers)).toBe(true);
  // The proof is generated before the signing summary appears.
  await expect(page.locator('.transaction-dialog')).toContainText(
    `${quotedVouchers} privacy voucher${quotedVouchers === 1 ? '' : 's'}`, { timeout: 2 * 60_000 });
  const submitResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/relay/submit');
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  const submitResponse = await submitResponsePromise;
  expect(submitResponse.ok()).toBe(true);
  const { commitTxid, revealTxid } = await submitResponse.json() as { commitTxid: string; revealTxid: string };
  for (const txid of [commitTxid, revealTxid]) {
    const rawResponse = await request.get(`${REGTEST_WALLET_HELPER_URL}/raw-tx?txid=${txid}`);
    expect(rawResponse.ok()).toBe(true);
    const raw = await rawResponse.json() as { vin: Array<{ txid: string; vout: number }> };
    expect(raw.vin.some((vin) => senderOutpoints.has(`${vin.txid}:${vin.vout}`))).toBe(false);
  }
  await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  // The panel shows the new count once the wallet scan has replayed the confirmed TRANSFER.
  await expect.poll(async () => {
    const count = await showVoucherCount(page);
    await page.keyboard.press('Escape');
    return count;
  }, { timeout: 90_000 }).toBe(vouchersBefore - quotedVouchers);
  await page.keyboard.press('Escape');
  await expect(await showAccountBalance(buyerPage)).toHaveText(zsat(MINTED_ZSAT + TRANSFER_ZSAT), { timeout: 60_000 });
  await buyerPage.keyboard.press('Escape');

  const marketParametersForRegtest = marketParameters('regtest') as unknown as {
    openFallbackDelayBlocks: number;
    marketWarmupBlocks: number;
    fallbackMinimumNodes: number;
    minimumStakeAtomic: bigint;
  };
  expect(marketParametersForRegtest.fallbackMinimumNodes).toBe(1);
  const openingBlocks = marketParametersForRegtest.openFallbackDelayBlocks
    + marketParametersForRegtest.marketWarmupBlocks;
  expect(Number.isSafeInteger(openingBlocks)).toBe(true);
  expect(openingBlocks).toBeGreaterThan(0);
  const marketHeight = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  await mineToMarketOpening(request, marketHeight + openingBlocks);
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await expect(sellerPage.locator('.market-stage-label')).toHaveText('Market is open', { timeout: 2 * 60_000 });

  // UNSTAKE runs before any LIST/BUY/CANCEL work, so a market-trade failure cannot skip it. The buyer wallet has its
  // own MINTED_ZSAT CLAIM plus the TRANSFER_ZSAT full-privacy TRANSFER; after its STAKE is released it returns to the sum.
  await buyerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await expect(await showAccountBalance(buyerPage)).toHaveText(zsat(MINTED_ZSAT + TRANSFER_ZSAT), { timeout: 60_000 });
  // Escape closes the panel. In this nodes run the first press was sometimes lost while the page was re-rendering
  // (the second press always worked), so a second press is allowed and logged.
  await buyerPage.keyboard.press('Escape');
  const closedByFirstEscape = await buyerPage.locator('#wallet-account-panel')
    .waitFor({ state: 'hidden', timeout: 3_000 }).then(() => true, () => false);
  if (!closedByFirstEscape) {
    console.warn('The first Escape did not close the wallet panel; pressing it again.');
    await buyerPage.keyboard.press('Escape');
  }
  await expect(buyerPage.locator('#wallet-account-panel')).toBeHidden();
  await buyerPage.getByRole('button', { name: /Run a node/ }).click();
  await expect(buyerPage.getByLabel('Stake amount')).toHaveValue('100000');
  await buyerPage.getByLabel('Node public key').fill(nodePublicKey);
  await buyerPage.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(buyerPage, request);
  await buyerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await expect(await showAccountBalance(buyerPage)).toHaveText(zsat(MINTED_ZSAT + TRANSFER_ZSAT - STAKE_ZSAT), { timeout: 60_000 });
  await buyerPage.keyboard.press('Escape');
  expect(marketParametersForRegtest.minimumStakeAtomic).toBe(STAKE_ZSAT * ATOMIC_PER_ZSAT);
  const stakesAfterBuyerStake = (await (await request.get(`${NODE_URL}/status-view`)).json()).nodes.stakes as Array<{
    stakeTxid: string;
  }>;
  expect(stakesAfterBuyerStake).toHaveLength(2);
  const buyerStake = stakesAfterBuyerStake.find(stake => stake.stakeTxid !== stakes[0].stakeTxid);
  expect(buyerStake).toBeDefined();
  await unstakeNode(buyerPage, request, buyerStake!.stakeTxid, zsat(MINTED_ZSAT + TRANSFER_ZSAT));

  expect(MINTED_ZSAT * ATOMIC_PER_ZSAT).toBeGreaterThanOrEqual(marketParametersForRegtest.minimumStakeAtomic);
  // Listings use standard lot sizes (f3): three of the smallest lot list as lot 1 of that size and lot 2 of twice it.
  const listedAmount = TEST_LOT_ZSAT * 3n;
  const listingParts = 2;
  const listingSplitText = `1 × ${TEST_LOT_ZSAT.toLocaleString('en')}, `
    + `1 × ${(TEST_LOT_ZSAT * 2n).toLocaleString('en')} ZSAT`;
  await sellerPage.getByRole('tab', { name: 'List', exact: true }).click();
  // A chosen price above the current one stays chosen across new blocks (the node price refresh must not reset it).
  const ladderRows = sellerPage.locator('.market-ladder tbody tr');
  const currentPriceText = (await ladderRows.nth(0).locator('.market-ladder-price').textContent())?.trim() ?? '';
  const higherPriceText = (await ladderRows.nth(1).locator('.market-ladder-price').textContent())?.trim() ?? '';
  expect(Number(higherPriceText)).toBeGreaterThan(Number(currentPriceText));
  await ladderRows.nth(1).getByRole('button', { name: 'List', exact: true }).click();
  await sellerScans.save('seller-after-stake');
  await sellerPage.getByLabel('ZSAT to list').fill(listedAmount.toString());
  const priceRefreshBlocks = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`,
    { data: { blocks: 2 } });
  expect(priceRefreshBlocks.ok()).toBe(true);
  await expect(sellerPage.locator('#market-tick')).toHaveText(`${higherPriceText} sats/ZSAT`);
  await expect(sellerPage.getByLabel('ZSAT to list')).toHaveValue(listedAmount.toString());
  await expect(sellerPage.locator('#market-lot-split')).toContainText(listingSplitText);
  // The rest of the flow buys at the current price, so list there.
  await ladderRows.nth(0).getByRole('button', { name: 'List', exact: true }).click();
  await expect(sellerPage.locator('#market-tick')).toHaveText(`${currentPriceText} sats/ZSAT`);
  await sellerPage.getByLabel('ZSAT to list').fill(listedAmount.toString());
  // Full privacy is not open on nodes builds: the wallet pays the network fee without a choice to make, so the LIST
  // spends no privacy vouchers (checked below, once it is confirmed).
  const sellerVouchersBeforeList = await showVoucherCount(sellerPage);
  await sellerPage.keyboard.press('Escape');
  const requestsBeforeUnlock = await sellerPage.evaluate(() =>
    (window.unisat as typeof window.unisat & { accountControl: { requestCount: number } })!
      .accountControl.requestCount);
  await sellerPage.evaluate(() => {
    const wallet = window.unisat as typeof window.unisat & { accountControl: { accounts: string[] } };
    wallet!.accountControl.accounts = [];
  });
  await sellerPage.getByRole('button', { name: 'Submit listing', exact: true }).click();
  await checkSummaryDialogLayout(sellerPage, 'list');
  await sellerPage.getByRole('button', { name: 'Confirm signature' }).click();
  await expect.poll(async () => sellerPage.evaluate(() =>
    (window.unisat as typeof window.unisat & { accountControl: { requestCount: number } })!
      .accountControl.requestCount)).toBe(requestsBeforeUnlock + 1);
  await expect(sellerPage.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 });
  await sellerPage.reload();
  await connectAcknowledgingBackup(sellerPage);
  await sellerPage.getByRole('tab', { name: 'My trades', exact: true }).click();
  // After a reload the wallet scans from scratch before My trades can merge the local pending record.
  await expect(sellerPage.getByText('Pending confirmation').first()).toBeVisible({ timeout: 2 * 60_000 });
  const listingMined = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`,
    { data: { blocks: 1 } });
  expect(listingMined.ok()).toBe(true);
  // The refreshed seller page sees the confirmed LIST and delivers its queued presignatures without another reload.
  await expect.poll(async () => {
    const lots = (await (await request.get(`${NODE_URL}/market/lots?limit=20`)).json()).lots as Array<{ listingTxid: string }>;
    if (lots.length === 0) return 0;
    const presigs = await (await request.get(`${NODE_URL}/listings/${lots[0].listingTxid}/presigs`)).json();
    return (presigs.presigs as unknown[]).length;
  }, { timeout: 2 * 60_000, message: 'the seller page did not deliver the anchor presignatures' }).toBe(listingParts);
  // Listed on every node: "Listed (1/2 nodes)" is a lot one node still lacks. The counts are read once a minute and
  // once more just after an upload; the wait is longer than a minute so a missed re-read cannot fail it on timing.
  await expect(sellerPage.locator('.presign-delivery', { hasText: /^\s*Listed\s*$/ }))
    .toHaveCount(listingParts, { timeout: 90_000 });
  await expect.poll(() => showVoucherCount(sellerPage), { timeout: 60_000 }).toBe(sellerVouchersBeforeList);
  await sellerPage.keyboard.press('Escape');
  const listedLots = (await (await request.get(`${NODE_URL}/market/lots?limit=20`)).json()).lots as Array<{
    listingTxid: string;
  }>;
  const listingTxid = listedLots[0].listingTxid;
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  // The node replays the chain on start; with validator 533c4daea this can exceed a minute on this machine.
  const restartStartedAt = Date.now();
  const restarted = await request.post(`${REGTEST_WALLET_HELPER_URL}/restart-node`, { timeout: 5 * 60_000 });
  console.log(`regtest node restart took ${Math.round((Date.now() - restartStartedAt) / 1000)} s`);
  expect(restarted.ok()).toBe(true);
  const afterRestart = await (await request.get(`${NODE_URL}/listings/${listingTxid}/presigs`)).json();
  expect(afterRestart.presigs).toEqual([]);
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await expect.poll(async () => {
    const response = await request.get(`${NODE_URL}/listings/${listingTxid}/presigs`);
    return ((await response.json()).presigs as unknown[]).length;
  }, { timeout: 2 * 60_000, message: 'the seller did not restore presignatures after node restart' })
    .toBe(listingParts);
  // In-app navigation: a page load would drop the buyer's connected wallet.
  const buyerBalanceBeforeBuy = await readAccountBalance(buyerPage);
  await buyerPage.locator('.wallet-account-trigger').click();
  await buyerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await buyerPage.getByRole('tab', { name: 'Buy', exact: true }).click();
  await expect(buyerPage.locator('.market-lot-list input[type="checkbox"]').first())
    .toBeEnabled({ timeout: 60_000 });
  await buyerPage.locator('#market-buy-amount').fill(TEST_LOT_ZSAT.toString());
  await buyerPage.getByRole('button', { name: 'Select oldest lots', exact: true }).click();
  await expect(buyerPage.locator('.market-lot-list input[type="checkbox"]:checked')).toHaveCount(1);
  // The seller has not registered a referral payout address here, so consensus would refuse the code: BUY stays off
  // until it is cleared. Buying with a registered referrer's code is covered by regtest-nodes-referral-buy.spec.ts.
  await buyerPage.locator('.referral-code-input summary').click();
  await buyerPage.locator('#referral-code').fill(claimedSellerReferralCode);
  const buyButton = buyerPage.getByRole('button', { name: 'Buy selected lots', exact: true });
  await expect(buyButton).toBeDisabled({ timeout: 60_000 });
  const unregisteredMessage = "This referrer has not registered a payout address yet, "
    + "so this code can't be used now. Clear it to buy without a referral code.";
  await expect(buyerPage.getByText(unregisteredMessage)).toBeVisible();
  await buyerPage.locator('#referral-code').fill('');
  await expect(buyButton).toBeEnabled({ timeout: 60_000 });
  await buyButton.click();
  await confirmAndMine(buyerPage, request);
  // The bought lot arrives as a BUY note for the buyer's one-time key and counts as available ZSAT.
  await expect(await showAccountBalance(buyerPage)).toHaveText(
    `${(buyerBalanceBeforeBuy + TEST_LOT_ZSAT).toLocaleString('en')} ZSAT`, { timeout: 60_000 });
  await buyerPage.locator('.wallet-account-trigger').click();
  // The buyer's History lists the BUY once, from the scanned BUY note.
  await buyerPage.getByRole('tab', { name: 'My trades', exact: true }).click();
  await buyerPage.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(historyRows(buyerPage, 'Buy')).toHaveCount(1, { timeout: 60_000 });
  await sellerPage.getByRole('tab', { name: 'My trades', exact: true }).click();
  const listingCheckbox = sellerPage.locator('[role="tabpanel"] .market-lot-list input[type="checkbox"]');
  // The node's status view lists only open lots, so the sold lot leaves the Selling list after the next 15 s market read.
  await expect(listingCheckbox).toHaveCount(1, { timeout: 60_000 });
  await expect(sellerPage.locator('[role="tabpanel"] .market-mine-lot')).toContainText('Lot 2');
  await listingCheckbox.check();
  await sellerPage.getByRole('button', { name: 'Cancel 1 lot', exact: true }).click();
  await confirmAndMine(sellerPage, request);
  // The cancelled lot's ZSAT comes back: minted − staked − the listed lots + the cancelled lot 2 (twice the smallest).
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await expect(await showAccountBalance(sellerPage)).toHaveText(
    zsat(MINTED_ZSAT - STAKE_ZSAT - listedAmount + TEST_LOT_ZSAT * 2n), { timeout: 60_000 });
  await sellerPage.keyboard.press('Escape');
  // The seller's History shows the sale of lot 1 (from the public BUY record) and the CANCEL of lot 2.
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await sellerPage.getByRole('tab', { name: 'My trades', exact: true }).click();
  await sellerPage.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(historyRows(sellerPage, 'Sell')).toHaveCount(1, { timeout: 60_000 });
  await expect(historyRows(sellerPage, 'Cancel')).toHaveCount(1);
  // A voucher-only recipient note must carry zero ZSAT; a semi-private send pays BTC from the wallet.
  const senderVouchersBefore = await showVoucherCount(page);
  const senderZsatBefore = await readAccountBalance(page);
  await page.keyboard.press('Escape');
  // The account panel can briefly show 0 while rescanning after the market BUY.
  await expect.poll(() => showVoucherCount(buyerPage), { timeout: 90_000 }).toBe(5);
  const buyerVouchersBefore = 5;
  const buyerZsatBefore = await readAccountBalance(buyerPage);
  await buyerPage.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Privacy vouchers' }).click();
  await page.locator('#voucher-recipient').fill(buyerIdentity.address);
  await page.locator('#voucher-amount').fill('1');
  await expect(page.locator('#voucher-recipient')).toHaveValue(buyerIdentity.address);
  await expect(page.getByRole('button', { name: 'Review voucher transfer' })).toBeEnabled();
  await page.getByRole('button', { name: 'Review voucher transfer' }).click();
  await expect(page.locator('.transaction-dialog')).toContainText('1 privacy voucher');
  await expect(page.locator('.transaction-dialog')).toContainText('Your BTC wallet pays the BTC network fee.');
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' }))
    .toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await expect.poll(() => showVoucherCount(page), { timeout: 90_000 }).toBe(senderVouchersBefore - 1);
  await expect(await showAccountBalance(page)).toHaveText(zsat(senderZsatBefore), { timeout: 90_000 });
  await page.keyboard.press('Escape');
  await expect.poll(() => showVoucherCount(buyerPage), { timeout: 90_000 }).toBe(buyerVouchersBefore + 1);
  await expect(await showAccountBalance(buyerPage)).toHaveText(zsat(buyerZsatBefore), { timeout: 90_000 });
  await buyerPage.keyboard.press('Escape');
  await buyerContext.close();
  await sellerContext.close();
});
