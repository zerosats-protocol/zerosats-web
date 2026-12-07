import { expect, test } from '@playwright/test';
import { decodeReferralCode } from 'zerosats-validator/consensus/browser';
import {
  ATOMIC_PER_SHARE,
  REFERRAL_CODE_HRP,
  REFERRAL_REWARD_ATOMIC_PER_SHARE,
} from 'zerosats-validator/consensus/params';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet, injectTaprootTestWallet } from './helpers/taproot-test-wallet';
import { REGTEST_STAKE_BUYER_SEED, REGTEST_STAKE_SELLER_SEED } from '../fixtures/regtest-stake-wallet-seeds';
import { claimAll, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { captureNoteScans } from './helpers/scan-capture';
import { connectAcknowledgingBackup } from './backup-prompt';

// BIP-173 bech32 checksum and data character set.
const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

test('nodes mode pays a referral reward to the referrer MINT buyer key', async ({ browser, request }) => {
  test.setTimeout(45 * 60_000);
  const referrerWallet = await createTaprootTestWallet(REGTEST_STAKE_SELLER_SEED);
  const buyerWallet = await createTaprootTestWallet(REGTEST_STAKE_BUYER_SEED);
  expect(buyerWallet.address).not.toBe(referrerWallet.address);
  for (const wallet of [referrerWallet, buyerWallet]) {
    const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
      data: { address: wallet.address, outputs: [5_000_000, 300_000] },
    });
    expect(funded.ok()).toBe(true);
  }
  const referrerContext = await browser.newContext();
  const referrerPage = await referrerContext.newPage();
  const buyerContext = await browser.newContext();
  const buyerPage = await buyerContext.newPage();
  await injectTaprootTestWallet(referrerPage, referrerWallet, {
    provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
  });
  await injectTaprootTestWallet(buyerPage, buyerWallet, {
    provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL,
  });
  const buyerScans = await captureNoteScans(buyerPage);
  const referrerScans = await captureNoteScans(referrerPage);

  await connect(referrerPage);
  await mintShares(referrerPage, 1, 1);
  await referrerPage.keyboard.press('Escape');
  await expect(referrerPage.locator('#wallet-account-panel')).toBeHidden();
  await referrerPage.locator('footer').getByRole('button', { name: /Referral/ }).click();
  const referralCodeValue = referrerPage.locator('.referral-code-value strong');
  const escapedReferralCodeHrp = REFERRAL_CODE_HRP.regtest.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const referralCodePattern = new RegExp(`^${escapedReferralCodeHrp}1[${BECH32_CHARSET}]+$`);
  await expect(referralCodeValue).toHaveText(referralCodePattern, { timeout: 60_000 });
  const referralCode = (await referralCodeValue.textContent())?.trim() ?? '';
  const referrerOwnerPk = decodeReferralCode(referralCode, 'regtest').ownerPk;
  const referrerMints = referrerScans.answers().flatMap((answer) => {
    const body = (answer as { body?: { blocks?: Array<{ mints?: Array<{ buyerPk: string }> }> } }).body;
    return (body?.blocks ?? []).flatMap((block) => block.mints ?? []);
  });
  expect(referrerMints[0]?.buyerPk).toBe(referrerOwnerPk);

  await connect(buyerPage);
  await buyerPage.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Mint', exact: true }).click();
  await buyerPage.locator('#mint-units').fill('1');
  await buyerPage.locator('.referral-code-input summary').click();
  await buyerPage.locator('#referral-code').fill(referralCode);
  await buyerPage.getByRole('button', { name: 'Review mint' }).click();
  await buyerPage.getByRole('button', { name: 'Sign and send the mint transaction' }).click();
  await buyerPage.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(buyerPage.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  const mineBuyerMint = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  expect(mineBuyerMint.ok()).toBe(true);
  await expect(buyerPage.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await buyerPage.getByRole('button', { name: 'Dismiss transaction status' }).click();
  // A confirmed MINT clears the stored referral code, so it is not attached to a later MINT.
  expect(await buyerPage.evaluate(() => localStorage.getItem('zerosats.pendingReferralCode.regtest'))).toBeNull();

  await expect.poll(() => {
    const scannedMints = buyerScans.answers().flatMap((answer) => {
      const body = (answer as { body?: { blocks?: Array<{ mints?: Array<Record<string, unknown>> }> } }).body;
      const blocks = body?.blocks ?? [];
      return blocks.flatMap((block) => block.mints ?? []);
    });
    return scannedMints.some((mint) => mint.rewardRole !== 'no_referrer'
      && mint.rewardOwnerPk === referrerOwnerPk);
  }).toBe(true);
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  const atomicBalanceBeforeMintClaim = BigInt(await availableAtomicBalance(referrerPage));
  await claimOnlyOwnMint(referrerPage);
  await expect.poll(async () => BigInt(await availableAtomicBalance(referrerPage)) - atomicBalanceBeforeMintClaim)
    .toBe(ATOMIC_PER_SHARE);
  const claimCountBeforeReward = referrerScans.answers().flatMap((answer) => {
    const body = (answer as { body?: { blocks?: Array<{ claims?: unknown[] }> } }).body;
    const blocks = body?.blocks ?? [];
    return blocks.flatMap((block) => block.claims ?? []);
  }).length;
  const atomicBalanceBeforeReward = BigInt(await availableAtomicBalance(referrerPage));
  await claimAll(referrerPage);
  await expect.poll(async () => BigInt(await availableAtomicBalance(referrerPage)) - atomicBalanceBeforeReward)
    .toBe(REFERRAL_REWARD_ATOMIC_PER_SHARE);
  await expect.poll(() => {
    const claimNotes = referrerScans.answers().flatMap((answer) => {
      const body = (answer as {
        body?: { blocks?: Array<{ claims?: Array<{ note?: { valueAtomic?: string } }> }> };
      }).body;
      const blocks = body?.blocks ?? [];
      return blocks.flatMap((block) => block.claims ?? []);
    });
    return claimNotes.slice(claimCountBeforeReward).some((claim) =>
      claim.note?.valueAtomic === REFERRAL_REWARD_ATOMIC_PER_SHARE.toString());
  }).toBe(true);
  await referrerContext.close();
  await buyerContext.close();
});

async function connect(page: import('@playwright/test').Page) {
  await page.goto('/en/transfer');
  await connectAcknowledgingBackup(page);
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
}

// The claim row of the referral reward, as the page formats it (whole ZSAT, with thousands separators). The row's
// text is the record id and the amount with no space between them, so the amount is matched at the end of the row.
const referralRewardPattern = new RegExp(
  `${(REFERRAL_REWARD_ATOMIC_PER_SHARE / ATOMIC_PER_ZSAT).toLocaleString('en')} ZSAT$`);

async function claimOnlyOwnMint(page: import('@playwright/test').Page) {
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await page.locator('#wallet-account-panel').getByRole('button', { name: 'Claim →' })
    .click({ timeout: 60_000 });
  const rewardRow = page.locator('.claim-record-list li').filter({ hasText: referralRewardPattern });
  await rewardRow.locator('input[type="checkbox"]').uncheck();
  await expect(rewardRow.locator('input[type="checkbox"]')).not.toBeChecked();
  await page.getByRole('button', { name: /Sign and send the claim transaction/i }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 60_000 });
  const mined = await page.request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  expect(mined.ok()).toBe(true);
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' })).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
}

async function availableAtomicBalance(page: import('@playwright/test').Page): Promise<string> {
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  const trigger = page.locator('.wallet-account-trigger');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const showBalanceButton = page.getByRole('button', { name: 'Show balance', exact: true });
  if (await showBalanceButton.count()) await showBalanceButton.click();
  const balance = page.locator('#wallet-account-panel .wallet-balance-main');
  // The panel shows a dash until the wallet scan has loaded the balance.
  await expect(balance).toHaveText(/^[0-9][0-9,]*(\.[0-9]+)? ZSAT$/, { timeout: 60_000 });
  const displayedBalance = (await balance.innerText())
    .replace(/\s*ZSAT\s*$/, '')
    .replaceAll(',', '')
    .trim();
  const decimalPlaces = ATOMIC_PER_ZSAT.toString().length - 1;
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(displayedBalance);
  if (!match || (match[2]?.length ?? 0) > decimalPlaces) {
    throw new Error('Displayed available ZSAT balance has an invalid format.');
  }
  const fractionalPart = (match[2] ?? '').padEnd(decimalPlaces, '0');
  const atomicBalance = BigInt(match[1]) * ATOMIC_PER_ZSAT
    + BigInt(fractionalPart || '0');
  return atomicBalance.toString();
}

