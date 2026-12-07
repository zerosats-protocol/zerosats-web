import { expect, test } from '@playwright/test';
import { bitcoinAddressToScriptHex, decodeReferralCode } from 'zerosats-validator/consensus/browser';
import { REFERRAL_CODE_HRP } from 'zerosats-validator/consensus/params';
import { marketParameters } from '../../src/node/network-params';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { mineToMarketOpening, waitForAutomaticDigest } from './helpers/automatic-node-digest';
import {
  TEST_LOT_ZSAT, claimAll, confirmAndMine, mineToHeight, mintShares,
} from './helpers/regtest-nodes-flow-helpers';
import { connectAcknowledgingBackup } from './backup-prompt';

test('a wallet with no MINT gains a referral identity after one qualifying BUY', async ({ browser, request }) => {
  test.setTimeout(60 * 60_000);
  const seller = await createTaprootTestWallet(new Uint8Array(32).fill(41));
  const buyer = await createTaprootTestWallet(new Uint8Array(32).fill(42));
  for (const wallet of [seller, buyer]) {
    const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
      data: { address: wallet.address, outputs: [5_000_000, 300_000] },
    });
    expect(funded.ok()).toBe(true);
  }
  const sellerContext = await browser.newContext();
  const buyerContext = await browser.newContext();
  const sellerPage = await sellerContext.newPage();
  const buyerPage = await buyerContext.newPage();
  await injectTaprootTestWallet(sellerPage, seller, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await injectTaprootTestWallet(buyerPage, buyer, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  for (const page of [sellerPage, buyerPage]) {
    await page.goto('/en/transfer');
    await connectAcknowledgingBackup(page);
  }
  await mintShares(sellerPage, 1, 20);
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await claimAll(sellerPage);
  await buyerPage.keyboard.press('Escape');
  await expect(buyerPage.locator('#wallet-account-panel')).toBeHidden();
  await buyerPage.locator('footer').getByRole('button', { name: /Referral/ }).click();
  await expect(buyerPage.locator('.referral-code-value strong')).toHaveCount(0);
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await sellerPage.getByRole('button', { name: /Run a node/ }).click();
  const nodeKeys = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/node-public-key`)).json()) as {
    publicKey: string; relayPayoutAddress: string;
  };
  await sellerPage.getByLabel('Node public key').fill(nodeKeys.publicKey);
  await sellerPage.locator('.node-payout-preview').getByRole('button', { name: 'Change', exact: true }).click();
  await sellerPage.getByLabel('Bitcoin payout address').fill(nodeKeys.relayPayoutAddress);
  await sellerPage.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(sellerPage, request);
  const stakes = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).nodes.stakes as Array<{
    stakeTxid: string;
  }>;
  expect(stakes).toHaveLength(1);
  await waitForAutomaticDigest(request, stakes[0].stakeTxid);
  const market = marketParameters('regtest');
  const height = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  await mineToMarketOpening(request, height + market.openFallbackDelayBlocks + market.marketWarmupBlocks);
  await sellerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await sellerPage.getByRole('tab', { name: 'List', exact: true }).click();
  await sellerPage.getByLabel('ZSAT to list').fill(TEST_LOT_ZSAT.toString());
  await sellerPage.getByRole('button', { name: 'Submit listing', exact: true }).click();
  await confirmAndMine(sellerPage, request);
  const lots = (await (await request.get(`${REGTEST_NODE_URL}/market/lots?limit=20`)).json()).lots as Array<{
    priceSats: string;
  }>;
  expect(lots).toHaveLength(1);

  await buyerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Trade', exact: true }).click();
  await buyerPage.getByRole('tab', { name: 'Buy', exact: true }).click();
  await expect(buyerPage.locator('.market-lot-list input[type="checkbox"]')).toHaveCount(1, { timeout: 60_000 });
  await buyerPage.locator('#market-buy-amount').fill(TEST_LOT_ZSAT.toString());
  await buyerPage.getByRole('button', { name: 'Select oldest lots', exact: true }).click();
  await buyerPage.getByRole('button', { name: 'Buy selected lots', exact: true }).click();
  await confirmAndMine(buyerPage, request);
  await buyerPage.getByRole('button', { name: 'Dismiss transaction status' }).click();
  await buyerPage.locator('footer').getByRole('button', { name: /Referral/ }).click();
  const codeValue = buyerPage.locator('.referral-code-value strong');
  await expect(codeValue).toHaveText(new RegExp(`^${REFERRAL_CODE_HRP.regtest}1`), { timeout: 90_000 });
  const code = (await codeValue.textContent())?.trim() ?? '';
  const ownerPk = decodeReferralCode(code, 'regtest').ownerPk;
  const referrers = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).referrers as Array<[
    string, { eligible: boolean; qualification: { type: string; grossSats: string } }
  ]>;
  expect(referrers.find(([pk]) => pk === ownerPk)?.[1].qualification.type).toBe('BUY');
  expect(referrers.find(([pk]) => pk === ownerPk)?.[1].qualification.grossSats).toBe(lots[0].priceSats);
  const register = buyerPage.locator('.referral-payout').getByRole('button', {
    name: 'Register payout address to enable referrals',
  });
  await expect(register).toBeEnabled();
  await register.click();
  await confirmAndMine(buyerPage, request);
  const registered = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).referrers as Array<[
    string, { payoutScriptHex: string }
  ]>;
  expect(registered.find(([pk]) => pk === ownerPk)?.[1].payoutScriptHex)
    .toBe(bitcoinAddressToScriptHex(buyer.address, 'regtest'));
  await sellerContext.close();
  await buyerContext.close();
});
