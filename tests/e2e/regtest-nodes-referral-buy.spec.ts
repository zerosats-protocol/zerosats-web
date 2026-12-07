import { expect, test } from '@playwright/test';
import { bitcoinAddressToScriptHex, decodeReferralCode } from 'zerosats-validator/consensus/browser';
import { referralBindingKeyFromScriptHex } from 'zerosats-validator/wallet-browser';
import { REFERRAL_CODE_HRP } from 'zerosats-validator/consensus/params';
import { getValidatorMarketBuyQuote } from '../../src/market/market-policy';
import { marketParameters } from '../../src/node/network-params';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { REGTEST_STAKE_BUYER_SEED, REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { mineToMarketOpening, waitForAutomaticDigest } from './helpers/automatic-node-digest';
import { TEST_LOT_ZSAT, claimAll, confirmAndMine, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { checkSummaryDialogLayout } from './helpers/summary-dialog-layout';
import { connectAcknowledgingBackup } from './backup-prompt';

test('nodes BUY disables invalid and own referral codes, fixes a bound referrer and buys through a referral link', async ({ browser, request }) => {
  test.setTimeout(45 * 60_000);
  const sellerWallet = await createTaprootTestWallet(REGTEST_STAKE_SELLER_SEED);
  const buyerWallet = await createTaprootTestWallet(REGTEST_STAKE_BUYER_SEED);
  const nodePayoutWallet = await createTaprootTestWallet(new Uint8Array(32).fill(33));
  expect(nodePayoutWallet.address).not.toBe(sellerWallet.address);
  for (const wallet of [sellerWallet, buyerWallet]) {
    const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
      data: { address: wallet.address, outputs: [5_000_000, 300_000] },
    });
    expect(funded.ok()).toBe(true);
  }
  const sellerContext = await browser.newContext();
  const buyerContext = await browser.newContext();
  const sellerPage = await sellerContext.newPage();
  const buyerPage = await buyerContext.newPage();
  await injectTaprootTestWallet(sellerPage, sellerWallet, {
    provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
  });
  await injectTaprootTestWallet(buyerPage, buyerWallet, {
    provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
  });
  for (const page of [sellerPage, buyerPage]) {
    await page.goto('/en/transfer');
    await connectAcknowledgingBackup(page);
    await mintShares(page, 1);
  }
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await claimAll(sellerPage);
  await claimAll(buyerPage);
  await sellerPage.locator('footer').getByRole('button', { name: /Referral/ }).click();
  const sellerCodeValue = sellerPage.locator('.referral-code-value strong');
  await expect(sellerCodeValue).toHaveText(new RegExp(`^${REFERRAL_CODE_HRP.regtest}1`), { timeout: 60_000 });
  const sellerCode = (await sellerCodeValue.textContent())?.trim() ?? '';
  const sellerOwnerPk = decodeReferralCode(sellerCode, 'regtest').ownerPk;
  // The payout address is registered on the referral page, below the code and its copy-link button.
  const payoutPanel = sellerPage.locator('.referral-payout .wallet-referrer-payout');
  await expect(payoutPanel.getByRole('button', { name: 'Register payout address to enable referrals' }))
    .toBeVisible({ timeout: 60_000 });
  await expect(payoutPanel.getByLabel('Referral payout address')).toHaveValue(sellerWallet.address);
  await payoutPanel.getByRole('button', { name: 'Register payout address to enable referrals' }).click();
  await expect(sellerPage.getByText('your referral code and this payout address are publicly linked on-chain'))
    .toBeVisible();
  await checkSummaryDialogLayout(sellerPage, 'referrer-registration');
  await sellerPage.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(sellerPage.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  await expect(payoutPanel.getByRole('status')).toHaveText('Registration pending confirmation');
  await expect(payoutPanel.getByRole('button', { name: 'Register payout address to enable referrals' }))
    .toBeDisabled();
  const registrationTxid = await payoutPanel.locator('.wallet-referrer-payout-txid code').getAttribute('title');
  expect(registrationTxid).toMatch(/^[0-9a-f]{64}$/);
  await expect(payoutPanel.locator('.wallet-referrer-payout-txid').getByRole('button', { name: 'Copy' }))
    .toBeVisible();
  const minedRegistration = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  expect(minedRegistration.ok()).toBe(true);
  await expect(sellerPage.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' }))
    .toHaveCount(1, { timeout: 60_000 });
  const registered = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).referrers as Array<[
    string, { payoutScriptHex: string }
  ]>;
  const sellerScriptHex = bitcoinAddressToScriptHex(sellerWallet.address, 'regtest');
  expect(registered.find(([ownerPk]) => ownerPk === sellerOwnerPk)?.[1].payoutScriptHex).toBe(sellerScriptHex);
  await sellerPage.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await expect(payoutPanel.locator('.wallet-account-row code')).toHaveAttribute('title', sellerWallet.address);
  await expect(payoutPanel.getByRole('button', { name: 'Change' })).toBeDisabled({ timeout: 60_000 });
  await buyerPage.locator('footer').getByRole('button', { name: /Referral/ }).click();
  const buyerCodeValue = buyerPage.locator('.referral-code-value strong');
  await expect(buyerCodeValue).toHaveText(new RegExp(`^${REFERRAL_CODE_HRP.regtest}1`), { timeout: 60_000 });
  const buyerCode = (await buyerCodeValue.textContent())?.trim() ?? '';
  const buyerOwnerPk = decodeReferralCode(buyerCode, 'regtest').ownerPk;

  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await sellerPage.getByRole('button', { name: /Run a node/ }).click();
  const nodePublicKey = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/node-public-key`)).json())
    .publicKey as string;
  await sellerPage.getByLabel('Node public key').fill(nodePublicKey);
  // The seller's own address is its referral payout address, so the node page does not prefill it: the payout field
  // opens empty and Stake stays off. Typing that address shows why it cannot be used, before any proof is generated.
  const payoutField = sellerPage.getByLabel('Bitcoin payout address');
  const stakeButton = sellerPage.getByRole('button', { name: 'Stake', exact: true });
  await expect(payoutField).toHaveValue('', { timeout: 60_000 });
  await expect(stakeButton).toBeDisabled();
  await payoutField.fill(sellerWallet.address);
  await expect(sellerPage.getByText('This address is registered for referral payouts. Enter another Taproot address.'))
    .toBeVisible({ timeout: 60_000 });
  await expect(stakeButton).toBeDisabled();
  await payoutField.fill(nodePayoutWallet.address);
  await expect(stakeButton).toBeEnabled({ timeout: 60_000 });
  await stakeButton.click();
  await confirmAndMine(sellerPage, request);
  const stakes = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).nodes.stakes as Array<{
    stakeTxid: string;
  }>;
  await waitForAutomaticDigest(request, stakes[0].stakeTxid);
  const market = marketParameters('regtest');
  const height = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  await mineToMarketOpening(request, height + market.openFallbackDelayBlocks + market.marketWarmupBlocks);
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await sellerPage.getByRole('tab', { name: 'List', exact: true }).click();
  // Standard lot sizes (f3): three of the smallest lot list as lot 1 of it and lot 2 of twice it; the first BUY
  // takes lot 1 and the second lot 2.
  await sellerPage.getByLabel('ZSAT to list').fill((TEST_LOT_ZSAT * 3n).toString());
  // Full privacy is not open on nodes builds: the wallet pays the network fee without a choice to make.
  await sellerPage.getByRole('button', { name: 'Submit listing', exact: true }).click();
  await confirmAndMine(sellerPage, request);
  await expect.poll(async () => {
    const lots = (await (await request.get(`${REGTEST_NODE_URL}/market/lots?limit=20`)).json()).lots as unknown[];
    return lots.length;
  }, { timeout: 60_000 }).toBe(2);
  const listedLots = (await (await request.get(`${REGTEST_NODE_URL}/market/lots?limit=20`)).json()).lots as Array<{
    priceSats: string;
  }>;

  await buyerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await buyerPage.getByRole('tab', { name: 'Buy', exact: true }).click();
  await expect(buyerPage.locator('.market-lot-list input[type="checkbox"]')).toHaveCount(2, { timeout: 60_000 });
  await expect(buyerPage.locator('.market-lot-list input[type="checkbox"]').first())
    .toBeEnabled({ timeout: 60_000 });
  await buyerPage.locator('#market-buy-amount').fill(TEST_LOT_ZSAT.toString());
  await buyerPage.getByRole('button', { name: 'Select oldest lots', exact: true }).click();
  await buyerPage.locator('.referral-code-input summary').click();
  const field = buyerPage.locator('#referral-code');
  const buyButton = buyerPage.getByRole('button', { name: 'Buy selected lots', exact: true });
  await expect(buyButton).toBeEnabled({ timeout: 60_000 });

  await field.fill('invalid-code');
  await expect(buyButton).toBeDisabled();
  await expect(buyerPage.getByText('Enter a valid referral code.')).toBeVisible();

  await field.fill(buyerCode);
  await expect(buyButton).toBeDisabled();
  await expect(buyerPage.getByText('You cannot use your own referral code.')).toBeVisible({ timeout: 60_000 });

  const bindingKey = referralBindingKeyFromScriptHex(bitcoinAddressToScriptHex(buyerWallet.address, 'regtest'));
  await buyerPage.route(`${REGTEST_NODE_URL}/status-view`, async (route) => {
    const response = await route.fetch();
    const statusView = await response.json();
    await route.fulfill({ response, json: {
      ...statusView, referralBindings: [[bindingKey, sellerOwnerPk]],
    } });
  });
  // A binding on chain fixes the referrer: the typed own code is ignored and the code field goes away.
  await field.fill('');
  await field.fill(buyerCode);
  await expect(buyerPage.getByText(`Your referrer: ${sellerWallet.address} (bound)`)).toBeVisible({ timeout: 60_000 });
  await expect(field).toHaveCount(0);
  await expect(buyButton).toBeEnabled();
  await buyerPage.unroute(`${REGTEST_NODE_URL}/status-view`);
  // The seller's link fills the code: the address bar loses ?ref and the code stays in storage.
  await buyerPage.goto(`/en/market?ref=${sellerCode}`);
  await buyerPage.getByRole('banner').getByRole('button', { name: 'Connect wallet', exact: true }).click();
  await expect.poll(() => new URL(buyerPage.url()).search).toBe('');
  expect(await buyerPage.evaluate(() => localStorage.getItem('zerosats.pendingReferralCode.regtest')))
    .toBe(sellerCode);
  await buyerPage.getByRole('tab', { name: 'Buy', exact: true }).click();
  await expect(buyerPage.locator('.market-lot-list input[type="checkbox"]')).toHaveCount(2, { timeout: 60_000 });
  await expect(buyerPage.locator('.market-lot-list input[type="checkbox"]').first())
    .toBeEnabled({ timeout: 60_000 });
  await buyerPage.locator('#market-buy-amount').fill(TEST_LOT_ZSAT.toString());
  await buyerPage.getByRole('button', { name: 'Select oldest lots', exact: true }).click();
  await expect(field).toHaveValue(sellerCode);
  await expect(buyButton).toBeEnabled({ timeout: 60_000 });
  // W1: a node that tampers with the BUY proof stops the purchase before the wallet is asked to sign anything.
  await buyerPage.evaluate(() => {
    const w = window as unknown as { __psbtSignCalls: number; unisat: Record<string, (...args: unknown[]) => unknown> };
    w.__psbtSignCalls = 0;
    for (const name of ['signPsbt', 'signPsbts']) {
      const original = w.unisat[name];
      w.unisat[name] = (...args: unknown[]) => { w.__psbtSignCalls += 1; return original.apply(w.unisat, args); };
    }
  });
  await buyerPage.route('**/buy-proof/**', async (route) => {
    const response = await route.fetch();
    const body = await response.json() as { items: Array<{ group: string; valueHex?: string }> };
    const leaf = body.items.find((item) => item.group === 'lots' && item.valueHex);
    leaf!.valueHex = leaf!.valueHex!.replace(/.$/, (last) => (last === '0' ? '1' : '0'));
    await route.fulfill({ response, json: body });
  });
  await buyButton.click();
  await buyerPage.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(buyerPage.getByText('The node data could not be verified, so this purchase was stopped. Your BTC has not moved.'))
    .toBeVisible({ timeout: 60_000 });
  expect(await buyerPage.evaluate(() => (window as unknown as { __psbtSignCalls: number }).__psbtSignCalls)).toBe(0);
  await buyerPage.unroute('**/buy-proof/**');
  await buyerPage.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await expect(buyButton).toBeEnabled({ timeout: 60_000 });
  await buyButton.click();
  await checkSummaryDialogLayout(buyerPage, 'buy-with-referrer');
  await confirmAndMine(buyerPage, request);
  const buyTxid = await buyerPage.locator('.transaction-status [data-txid]').getAttribute('data-txid');
  expect(buyTxid).toMatch(/^[0-9a-f]{64}$/);
  const buyHeight = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  const transaction = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/transaction`, {
    params: { txid: buyTxid!, height: buyHeight },
  })).json() as { vout: Array<{ value: number; scriptPubKey: { hex: string } }> };
  const quote = getValidatorMarketBuyQuote({ lotGrossSats: [BigInt(listedLots[0].priceSats)], hasReferrer: true });
  const payoutOutputs = transaction.vout.filter((output) => output.scriptPubKey.hex === sellerScriptHex);
  expect(payoutOutputs.map((output) => Math.round(output.value * 100_000_000)))
    .toContain(Number(quote.referrerSats));
  const nodePayoutScriptHex = bitcoinAddressToScriptHex(nodePayoutWallet.address, 'regtest');
  const nodeOutputs = transaction.vout.filter((output) => output.scriptPubKey.hex === nodePayoutScriptHex);
  // The node's payout carries both its percentage fee and the buyer's fixed fee.
  expect(nodeOutputs.map((output) => Math.round(output.value * 100_000_000)))
    .toContain(Number(quote.nodeSats + quote.fixedNodeFeeSats));

  // The buyer is bound now: a link naming another code is ignored, the referrer is fixed and cannot be edited, and the
  // second BUY still pays the seller's registered address.
  await buyerPage.goto(`/en/market?ref=${buyerCode}`);
  await buyerPage.getByRole('banner').getByRole('button', { name: 'Connect wallet', exact: true }).click();
  await buyerPage.getByRole('tab', { name: 'Buy', exact: true }).click();
  await expect(buyerPage.locator('.market-lot-list input[type="checkbox"]').first())
    .toBeEnabled({ timeout: 2 * 60_000 });
  await buyerPage.locator('#market-buy-amount').fill((TEST_LOT_ZSAT * 2n).toString());
  await buyerPage.getByRole('button', { name: 'Select oldest lots', exact: true }).click();
  await expect(buyerPage.getByText(`Your referrer: ${sellerWallet.address} (bound)`)).toBeVisible({ timeout: 60_000 });
  await expect(buyerPage.locator('#referral-code')).toHaveCount(0);
  await expect(buyButton).toBeEnabled({ timeout: 60_000 });
  await buyButton.click();
  await confirmAndMine(buyerPage, request);
  const secondBuyTxid = await buyerPage.locator('.transaction-status [data-txid]').getAttribute('data-txid');
  expect(secondBuyTxid).toMatch(/^[0-9a-f]{64}$/);
  const secondHeight = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  const secondTransaction = await (await request.get(`${REGTEST_WALLET_HELPER_URL}/transaction`, {
    params: { txid: secondBuyTxid!, height: secondHeight },
  })).json() as { vout: Array<{ value: number; scriptPubKey: { hex: string } }> };
  const secondQuote = getValidatorMarketBuyQuote({ lotGrossSats: [BigInt(listedLots[1].priceSats)], hasReferrer: true });
  expect(secondTransaction.vout.filter((output) => output.scriptPubKey.hex === sellerScriptHex)
    .map((output) => Math.round(output.value * 100_000_000))).toContain(Number(secondQuote.referrerSats));
  await buyerContext.close();
  await sellerContext.close();
});
