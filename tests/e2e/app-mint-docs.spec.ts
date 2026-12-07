import { expect, test } from '@playwright/test';
import {
  connectMockWalletFromMint,
  expectConfirmedMockTransaction,
  referralRewardText,
  shareAmountText,
  setupAppPage,
} from './helpers/app-spec-helpers';

test.beforeEach(async ({ page }) => setupAppPage(page));

test('mint is pending, then the guided claim creates a share card automatically', async ({ page }) => {
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  await page.getByText('Payment and protocol details').click();
  await expect(page.locator('.form-note').filter({
    hasText: `Without a referrer, the referral reward for each share (${referralRewardText} ZSAT) goes to the no-referrer address.`,
  })).toBeVisible();
  await page.getByLabel('Shares to mint').fill('1');
  await page.getByRole('button', { name: 'Review mint' }).click();
  await expect(page.getByText(`You will mint ${shareAmountText} ZSAT (1 share).`)).toBeVisible();
  await page.getByRole('button', { name: 'Record demo mint' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await expect(page).toHaveURL('/en', { timeout: 8000 });
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  const accountPanel = page.locator('#wallet-account-panel');
  await expect(accountPanel).toContainText('••••••');
  await page.getByRole('button', { name: 'Show balance' }).click();
  await expect(accountPanel).toContainText(`${shareAmountText} ZSAT`);
  await expect(accountPanel).toContainText('Privacy vouchers');
  await expect(accountPanel).toContainText('Recent transactions');
  await expect(accountPanel).toContainText('Mint');
  await page.getByLabel('Mock network stage').selectOption('premarket');
  await page.keyboard.press('Escape');
  await expect(accountPanel).toBeHidden();
  await page.locator('.home-ended-mint a[href="/en/claim"]').click();
  await expect(page).toHaveURL('/en/claim');
  await expect(page.getByText('Minting has ended. Pending records are ready for a CLAIM transaction.')).toBeVisible();
  await page.evaluate(() => {
    const testWindow = window as Window & { claimClickCount?: number };
    testWindow.claimClickCount = 0;
    document.addEventListener('click', () => {
      testWindow.claimClickCount = (testWindow.claimClickCount ?? 0) + 1;
    }, true);
  });
  const claimAction = page.getByRole('button', { name: 'Generate claim (demo)' });
  for (let tabCount = 0; tabCount < 40; tabCount += 1) {
    if (await claimAction.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(claimAction).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toContainText('Generating proof…');
  await expect(page.getByRole('dialog')).toContainText('Sign before proceeding', { timeout: 5000 });
  await expect(page.getByRole('button', { name: 'Back to wallet' })).toHaveCount(0);
  const confirmSignature = page.getByRole('button', { name: 'Confirm signature' });
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirmSignature).toBeFocused();
  await page.keyboard.press('Enter');
  const claimClickCount = await page.evaluate(() => (
    (window as Window & { claimClickCount?: number }).claimClickCount ?? 0
  ));
  expect(claimClickCount).toBeLessThanOrEqual(3);
  await expect(page.locator('.share-card')).toContainText(`I completed a local claim demo for ${shareAmountText} ZSAT on Zerosats`, { timeout: 8000 });
  await expect(page.locator('.share-created')).toContainText('created automatically');
  expect(await page.evaluate(() => localStorage.getItem('zerosats.demo.pending'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('zerosats.demo.balance'))).toBeNull();
  await page.getByRole('navigation', { name: 'Claim / Transfer' })
    .getByRole('button', { name: 'After claiming, go to Transfer →' })
    .click();
  await expect(page).toHaveURL('/en/transfer');
  await page.locator('.wallet-account-trigger').click();
  await expect(page.locator('#wallet-account-panel').getByRole('button', { name: 'Hide balance' }))
    .toBeVisible();
  await expect(page.locator('#wallet-account-panel')).toContainText(`${shareAmountText} ZSAT`);
});

test('settings clear app-owned data while preserving other local data', async ({ page }) => {
  await page.goto('/en/settings');
  await page.getByLabel('Mock network stage').selectOption('premarket');
  await page.evaluate(() => { localStorage.setItem('zerosats.demo.balance', '2000'); localStorage.setItem('unrelated.preference', 'keep'); });
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Clear local data' }).last().click();
  await expect(page.getByText('Local data cleared.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('zerosats.demo.balance'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('unrelated.preference'))).toBe('keep');
  await expect(page.locator('main')).toHaveAttribute('data-stage', 'mint');
});

test('mobile navigation has the Mint, Trade, Transfer order', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en');
  await expect(page.locator('.mobile-tabs a')).toHaveCount(3);
  const tabs = await page.locator('.mobile-tabs a > span:last-child').allTextContents();
  expect(tabs.map((tab) => tab.trim())).toEqual(['Mint', 'Trade', 'Transfer']);
  await expect(page.locator('.desktop-nav')).toBeHidden();
});

test('legacy wallet URL redirects to home', async ({ page }) => {
  await page.goto('/en/wallet');
  await expect(page).toHaveURL('/en');
  await expect(page.locator('.hero-actions button')).toHaveCount(3);
});

test('a CJK locale loads only its matching Noto Sans subset stylesheet', async ({ page }) => {
  const fontRequests: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/fonts/')) fontRequests.push(request.url()); });
  await page.goto('/zh-CN');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  expect(fontRequests.some((url) => url.includes('/zh-CN.css') || url.includes('/fonts/zh-cn-'))).toBeTruthy();
  expect(fontRequests.some((url) => /\/(?:zh-tw|ja|ko)-/.test(url))).toBeFalsy();
});

test('proof motion respects reduced-motion preference', async ({ page }) => {
  await page.goto('/en');
  const orbitRotor = page.locator('.node-orbit-rotor');
  await expect.poll(() => orbitRotor.evaluate((element) => getComputedStyle(element).animationName))
    .not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => orbitRotor.evaluate((element) => getComputedStyle(element).animationName))
    .toBe('none');
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Record demo mint' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  await page.waitForURL('/en', { timeout: 8000 });
  await expect(page.locator('#wallet-account-panel')).toBeVisible();
  await page.locator('#wallet-account-panel').getByRole('button', { name: 'Claim →' }).click();
  await page.getByLabel('Mock network stage').selectOption('premarket');
  await page.getByRole('button', { name: 'Generate claim (demo)' }).click();
  await expect(page.locator('.proof-mark')).toBeVisible();
  const proofPulse = page.locator('.proof-mark .logo-mark path').nth(1);
  await expect.poll(() => proofPulse.evaluate((element) => getComputedStyle(element).animationName))
    .toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(() => proofPulse.evaluate((element) => getComputedStyle(element).animationName))
    .toBe('proof-mark-pulse');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => proofPulse.evaluate((element) => getComputedStyle(element).animationName))
    .toBe('none');
});

test('app pages make no requests to external domains', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) external.push(request.url());
  });
  for (const path of ['/en', '/en/mint', '/en/transfer', '/en/claim', '/en/market', '/en/docs', '/en/docs/market', '/en/settings', '/en/referral', '/en/node']) await page.goto(path);
  expect(external).toEqual([]);
});

test('documentation chapter loads its build-rendered formula', async ({ page }) => {
  await page.goto('/en/docs/market');

  await expect(page.locator('.docs-article h1')).toHaveText('5 Market');
  const formulaMath = page.locator('.docs-article math');
  await expect(formulaMath).toBeVisible();
  await expect(formulaMath).toContainText('5,000');
  await expect(page.locator('.formula-constants')).toHaveCount(0);
  await expect(page.locator('.docs-testnet-notice')).toHaveCount(1);
  // The home page and the market carry the same testnet notice at the top.
  for (const path of ['/en', '/en/market']) {
    await page.goto(path);
    await expect(page.locator('.docs-testnet-notice')).toHaveText(
      'This is a testnet version. Rules and numbers may still change. Never enter your recovery phrase on a website.');
  }
  await page.goto('/en/docs/guide');
  await expect(page.locator('.docs-article h3', { hasText: 'Testing on signet' })).toHaveCount(1);
  // The contents list links numbered sections only; the unnumbered signet heading has no anchor to link to.
  await expect(page.locator('.docs-toc-link[href="#2-1"]')).toHaveCount(1);
  await expect(page.locator('.docs-toc-link[href="#"]')).toHaveCount(0);
  await page.goto('/en/docs/market');
  // Every chapter is written: none is labeled as still being written.
  await expect(page.getByText('Being written')).toHaveCount(0);
});

test('mint review shows the per-unit ZSAT amount for two shares', async ({ page }) => {
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  await page.getByLabel('Shares to mint').fill('2');
  await page.getByRole('button', { name: 'Review mint' }).click();
  await expect(page.getByText(`(2 shares). Claim it on the claim page after minting ends.`)).toBeVisible();
});

test('mock transaction summary lists outputs, fees, burn, and waits for signature confirmation', async ({ page }) => {
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Record demo mint' }).click();
  const summary = page.getByRole('dialog');
  await expect(summary).toContainText('Sign before proceeding');
  await expect(summary).toContainText('Outputs');
  await expect(summary).toContainText('Network fee');
  // A MINT burns nothing, so the summary shows no burn line.
  await expect(summary).not.toContainText('Burn amount');
  await expect(page.locator('.transaction-status')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('.transaction-status')).toHaveCount(0);
});

test('mock transaction status advances from signed to mempool to confirmed', async ({ page }) => {
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  await page.getByRole('button', { name: 'Review mint' }).click();
  await page.getByRole('button', { name: 'Record demo mint' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  const status = page.locator('.transaction-status');
  await expect(status.locator('li.current')).toHaveText('Signed');
  await expect(status.locator('li.current')).toHaveText('In mempool', { timeout: 7000 });
  await expectConfirmedMockTransaction(page, 'mock-mint-');
});

test('transaction summary supports keyboard open, Escape return, and keyboard confirmation', async ({ page }) => {
  await page.goto('/en/mint');
  await connectMockWalletFromMint(page);
  const focusButtonByTab = async (label: string) => {
    const button = page.getByRole('button', { name: label, exact: true });
    for (let tabCount = 0; tabCount < 40; tabCount += 1) {
      if (await button.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`Could not reach ${label} using Tab.`);
  };

  await focusButtonByTab('Review mint');
  await page.keyboard.press('Enter');
  await focusButtonByTab('Record demo mint');
  await page.keyboard.press('Enter');
  const summary = page.getByRole('dialog');
  await expect(summary).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(summary).toBeHidden();
  await expect(page.getByRole('button', { name: 'Record demo mint' })).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(summary).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Confirm signature' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.transaction-status li.current')).toHaveText('Signed');
  await expectConfirmedMockTransaction(page, 'mock-mint-');
});
