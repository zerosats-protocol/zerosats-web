import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/consensus/params';
import { marketParameters } from '../../src/node/network-params';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { REGTEST_STAKE_BUYER_SEED, REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { mineToMarketOpening, waitForAutomaticDigest } from './helpers/automatic-node-digest';
import { TEST_LOT_ZSAT, claimAll, confirmAndMine, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { unstakeNode } from './helpers/regtest-node-unstake';
import { connectAcknowledgingBackup } from './backup-prompt';

// The seller and the buyer wallets here hold exactly one Bitcoin output at every step: each transaction is paid from
// that output and its change comes back as the next single output. STAKE, LIST, BUY and UNSTAKE must work without a
// second output (reveals paid from the commit change). A CLAIM leaves two outputs, so the ZSAT are claimed by two
// other wallets (with the usual two outputs) and sent on to the single-output wallets with a TRANSFER.
const SINGLE_FUNDING_SATS = 10_000_000;
const TRANSFER_TO_SINGLE_ZSAT = 150_000n;

async function expectSingleOutput(request: APIRequestContext, address: string, step: string) {
  await expect.poll(async () => {
    const outputs = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/utxos`, { params: { address } })).json();
    return (outputs as unknown[]).length;
  }, { timeout: 30_000, message: `${step}: the wallet should hold exactly one Bitcoin output` }).toBe(1);
}

// The balance reads as empty while the wallet scan is running; -1 keeps a poll waiting instead of failing it.
function parseZsat(text: string | null): bigint {
  const digits = (text ?? '').replace(/ZSAT|,|\s/g, '');
  return /^[0-9]+$/.test(digits) ? BigInt(digits) : -1n;
}

async function showAccountBalance(page: Page) {
  const trigger = page.locator('.wallet-account-trigger');
  // Connecting opens the panel by itself a moment after the account button changes; clicking in that gap would close it.
  const openedByItself = await page.locator('#wallet-account-panel')
    .waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false);
  if (!openedByItself && await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const show = page.getByRole('button', { name: 'Show balance' });
  if (await show.count()) await show.click();
  return page.locator('#wallet-account-panel .wallet-balance-main');
}

async function closeWalletPanel(page: Page) {
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') === 'true') await trigger.click();
  await expect(page.locator('#wallet-account-panel')).toBeHidden();
}

test('wallets with a single Bitcoin output stake, list, buy and unstake', async ({ browser, request }) => {
  test.setTimeout(60 * 60_000);
  const treasurySeller = await createTaprootTestWallet(REGTEST_STAKE_SELLER_SEED);
  const treasuryBuyer = await createTaprootTestWallet(REGTEST_STAKE_BUYER_SEED);
  const sellerWallet = await createTaprootTestWallet(new Uint8Array(32).fill(41));
  const buyerWallet = await createTaprootTestWallet(new Uint8Array(32).fill(42));
  const nodePayoutWallet = await createTaprootTestWallet(new Uint8Array(32).fill(33));
  for (const wallet of [treasurySeller, treasuryBuyer]) {
    const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
      data: { address: wallet.address, outputs: [5_000_000, 300_000] },
    });
    expect(funded.ok()).toBe(true);
  }
  for (const wallet of [sellerWallet, buyerWallet]) {
    const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
      data: { address: wallet.address, outputs: [SINGLE_FUNDING_SATS] },
    });
    expect(funded.ok()).toBe(true);
    await expectSingleOutput(request, wallet.address, 'funded');
  }

  // The two treasury wallets mint and claim, then send ZSAT to the single-output wallets (self-funded TRANSFER).
  const treasuryContext = await browser.newContext();
  const treasuryContext2 = await browser.newContext();
  const treasuryPageSeller = await treasuryContext.newPage();
  const treasuryPageBuyer = await treasuryContext2.newPage();
  await injectTaprootTestWallet(treasuryPageSeller, treasurySeller,
    { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await injectTaprootTestWallet(treasuryPageBuyer, treasuryBuyer,
    { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  for (const page of [treasuryPageSeller, treasuryPageBuyer]) {
    await page.goto('/en/transfer');
    await connectAcknowledgingBackup(page);
    await mintShares(page, 1);
  }
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await claimAll(treasuryPageSeller);
  await claimAll(treasuryPageBuyer);

  // Each single-output wallet connects once to learn its ZSAT address, then gets its ZSAT.
  const singleContext = await browser.newContext();
  const singleContext2 = await browser.newContext();
  const sellerPage = await singleContext.newPage();
  const buyerPage = await singleContext2.newPage();
  await injectTaprootTestWallet(sellerPage, sellerWallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await injectTaprootTestWallet(buyerPage, buyerWallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  for (const [single, treasuryPage] of [[sellerPage, treasuryPageSeller], [buyerPage, treasuryPageBuyer]] as const) {
    await single.goto('/en/transfer');
    await connectAcknowledgingBackup(single);
    await expect(single.locator('.wallet-account-trigger')).not.toHaveText('Connect wallet', { timeout: 60_000 });
    await showAccountBalance(single);
    const addressRow = single.locator('#wallet-account-panel .wallet-address-row')
      .filter({ hasText: 'My ZSAT address' });
    await expect(addressRow).toBeVisible({ timeout: 60_000 });
    const zsatAddress = await addressRow.locator('code').first().getAttribute('title');
    expect(zsatAddress).toMatch(/^rzsat1/);
    await closeWalletPanel(single);
    await treasuryPage.getByRole('navigation', { name: 'Mobile navigation' })
      .getByRole('link', { name: 'Transfer', exact: true }).click();
    await treasuryPage.getByLabel('Recipient address').fill(zsatAddress!);
    await treasuryPage.getByLabel('Amount').fill(TRANSFER_TO_SINGLE_ZSAT.toString());
    await treasuryPage.locator('.advanced-privacy-mode summary').click();
    await treasuryPage.locator('input[name="privacy-payment-mode"][value="semi"]').check();
    await treasuryPage.getByRole('button', { name: 'Sign and send transfer' }).click();
    await confirmAndMine(treasuryPage, request);
    await treasuryPage.getByRole('button', { name: 'Dismiss transaction status' }).click();
    await expect.poll(async () => parseZsat(await (await showAccountBalance(single)).textContent()),
      { timeout: 180_000 }).toBe(TRANSFER_TO_SINGLE_ZSAT);
    await closeWalletPanel(single);
  }
  await treasuryContext.close();
  await treasuryContext2.close();

  // STAKE the seller's node (payout address of a separate wallet), then wait for its DIGEST.
  await expectSingleOutput(request, sellerWallet.address, 'before STAKE');
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await sellerPage.getByRole('button', { name: /Run a node/ }).click();
  const nodePublicKey = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/node-public-key`)).json())
    .publicKey as string;
  await sellerPage.getByLabel('Node public key').fill(nodePublicKey);
  await sellerPage.locator('.node-payout-preview').getByRole('button', { name: 'Change', exact: true }).click();
  await sellerPage.getByLabel('Bitcoin payout address').fill(nodePayoutWallet.address);
  await sellerPage.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(sellerPage, request);
  await expectSingleOutput(request, sellerWallet.address, 'STAKE');
  const stakes = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).nodes.stakes as Array<{
    stakeTxid: string;
  }>;
  await waitForAutomaticDigest(request, stakes[0].stakeTxid);
  const market = marketParameters('regtest');
  const height = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  await mineToMarketOpening(request, height + market.openFallbackDelayBlocks + market.marketWarmupBlocks);

  // The buyer stakes a second node and unstakes it, both from the single output (before it buys, which adds outputs).
  await buyerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  const buyerAvailableZsat = TRANSFER_TO_SINGLE_ZSAT;
  await expect.poll(async () => parseZsat(await (await showAccountBalance(buyerPage)).textContent()),
    { timeout: 180_000 }).toBe(buyerAvailableZsat);
  const buyerAvailableBeforeStake = `${buyerAvailableZsat.toLocaleString('en-US')} ZSAT`;
  await closeWalletPanel(buyerPage);
  await buyerPage.getByRole('button', { name: /Run a node/ }).click();
  expect(market.minimumStakeAtomic).toBe(100_000n * ATOMIC_PER_ZSAT);
  await buyerPage.getByLabel('Node public key').fill(nodePublicKey);
  await buyerPage.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(buyerPage, request);
  await expectSingleOutput(request, buyerWallet.address, 'second STAKE');
  const stakesAfter = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).nodes.stakes as Array<{
    stakeTxid: string;
  }>;
  const buyerStake = stakesAfter.find((stake) => stake.stakeTxid !== stakes[0].stakeTxid);
  expect(buyerStake).toBeDefined();
  await unstakeNode(buyerPage, request, buyerStake!.stakeTxid, buyerAvailableBeforeStake);
  await expectSingleOutput(request, buyerWallet.address, 'UNSTAKE');
  // LIST two lots from the single output (the lots' anchors then add outputs to the wallet).
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await sellerPage.getByRole('tab', { name: 'List', exact: true }).click();
  // Standard lot sizes (f3): three of the smallest lot list as two lots, of it and of twice it.
  await sellerPage.getByLabel('ZSAT to list').fill((TEST_LOT_ZSAT * 3n).toString());
  await sellerPage.getByRole('button', { name: 'Submit listing', exact: true }).click();
  await confirmAndMine(sellerPage, request);
  await expect.poll(async () => {
    const lots = (await (await request.get(`${REGTEST_NODE_URL}/market/lots?limit=20`)).json()).lots as unknown[];
    return lots.length;
  }, { timeout: 60_000 }).toBe(2);

  // BUY one lot with the buyer's single output.
  await expectSingleOutput(request, buyerWallet.address, 'before BUY');
  await buyerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await buyerPage.getByRole('tab', { name: 'Buy', exact: true }).click();
  const lotBoxes = buyerPage.locator('.market-lot-list input[type="checkbox"]');
  await expect(lotBoxes).toHaveCount(2, { timeout: 60_000 });
  await expect(lotBoxes.first()).toBeEnabled({ timeout: 60_000 });
  await buyerPage.locator('#market-buy-amount').fill(TEST_LOT_ZSAT.toString());
  await buyerPage.getByRole('button', { name: 'Select oldest lots', exact: true }).click();
  const buyButton = buyerPage.getByRole('button', { name: 'Buy selected lots', exact: true });
  await expect(buyButton).toBeEnabled({ timeout: 60_000 });
  await buyButton.click();
  await confirmAndMine(buyerPage, request);

  await singleContext2.close();
  await singleContext.close();
});
