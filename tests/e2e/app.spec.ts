import { expect, test, type Page } from '@playwright/test';
import {
  MIN_VALID_NODES_TO_OPEN,
  getHeroLineWidths,
  getMockSnapshot,
  languageNames,
  mockSnapshots,
  waitForHeroFonts,
  setupAppPage,
} from './helpers/app-spec-helpers';

test.beforeEach(async ({ page }) => setupAppPage(page));

test('all six locale prefixes render translated navigation', async ({ page }) => {
  await page.goto('/en');
  const languageSelect = page.locator('.locale-switch select');
  for (const [locale, nativeName] of languageNames) {
    await languageSelect.selectOption(locale);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.locator('.desktop-nav a')).toHaveCount(3);
    await expect(page).toHaveURL(new RegExp(`/${locale}$`));
  }
});

test('saved locale is used on a later unprefixed visit', async ({ page }) => {
  await page.goto('/en/settings');
  await page.locator('.locale-switch select').selectOption('ja');
  await page.waitForURL('/ja/settings');
  // The locale is saved in an effect after the route changes; wait for it before the next visit.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('zerosats.locale'))).toBe('ja');
  await page.goto('/');
  await page.waitForURL('/ja');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
});

test('home and mint show both end paths and mint input is capped at 20', async ({ page }) => {
  await page.goto('/en');
  await expect(page.locator('.phase-card')).toHaveCount(0);
  await expect(page.locator('.mint-progress')).toHaveCount(0);
  await page.goto('/en/mint');
  await expect(page.locator('.mint-progress-grid .mint-progress-item')).toHaveCount(2);
  await expect(page.locator('.mint-progress')).toContainText('about 84 days');
  const mintReferralCode = page.getByLabel('My referral code');
  await expect(mintReferralCode).toBeHidden();
  await page.getByText('Referral code (optional)').click();
  await expect(mintReferralCode).toBeVisible();
  const units = page.getByLabel('Shares to mint');
  await expect(units).toHaveAttribute('max', '20');
  await units.fill('21');
  await expect(units).toHaveValue('20');
  await page.goto('/zh-CN/mint');
  await expect(page.locator('.mint-progress')).toContainText('还剩');
  await expect(page.getByLabel('铸造份数')).toHaveAttribute('max', '20');
});

test('mint starts with the amount and review flow before protocol context', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/mint');

  const form = page.locator('.mint-primary-form');
  const progress = page.locator('.mint-progress');
  const stage = page.locator('.mint-stage-card');
  const quantity = page.getByLabel('Shares to mint');
  const review = page.getByRole('button', { name: 'Connect wallet', exact: true }).last();
  await expect(form).toBeVisible();
  expect((await form.boundingBox())!.y).toBeLessThan((await progress.boundingBox())!.y);
  expect((await form.boundingBox())!.y).toBeLessThan((await stage.boundingBox())!.y);
  expect((await quantity.boundingBox())!.y).toBeLessThan(844);
  expect((await review.boundingBox())!.y).toBeLessThan(844);
  expect((await review.boundingBox())!.y + (await review.boundingBox())!.height)
    .toBeLessThan((await page.locator('.mobile-tabs').boundingBox())!.y);
});

test('mint shows its place in the protocol and opens the live network dashboard', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/mint');
  const journey = page.locator('.mint-journey');
  await expect(journey.locator('li')).toHaveCount(3);
  await expect(journey.locator('li').first()).toHaveAttribute('aria-current', 'step');
  await journey.getByRole('button', { name: 'Network status' }).click();
  await expect(page).toHaveURL('/en/status');
  await expect(page.locator('.status-overview')).toBeVisible();
  await expect(page.locator('.status-overview')).toContainText('840,120');
  await expect(page.locator('.status-overview')).toContainText('Mint is open');
});

test('transfer page and market keep their primary actions visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/transfer');
  await page.locator('.site-header .wallet-account-trigger').click();
  const transfer = page.locator('.transfer-card');
  await expect(transfer).toBeVisible();
  await expect(page.getByRole('tab', { name: 'ZSAT' })).toBeVisible();
  await expect(transfer.getByText('Network fee', { exact: true })).toBeVisible();
  await expect(transfer.getByText('Enter a recipient address.')).toHaveCount(0);

  await page.goto('/en/market');
  await page.getByLabel('Mock network stage').selectOption('market');
  const ladder = page.locator('.market-ladder-panel');
  const trade = page.locator('.market-trade-panel');
  await expect(ladder).toBeVisible();
  await expect(trade).toBeVisible();
  expect((await trade.boundingBox())!.x).toBeGreaterThan((await ladder.boundingBox())!.x);
  await expect(page.locator('.market-ladder-usd')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await trade.boundingBox())!.y).toBeLessThan((await ladder.boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('the home title keeps its lines at every width and reads as one sentence', async ({ page }) => {
  for (const [locale, lineCount] of [['zh-CN', 2], ['en', 3]] as const) {
    for (const width of [320, 375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${locale}`);
      await waitForHeroFonts(page);
      await expect.poll(() => getHeroLineWidths(page)).toHaveLength(lineCount);
      // Every line ends inside the page: the html element clips overflow, so scrollWidth alone would not show it.
      const overflow = await page.locator('.home-hero-line').evaluateAll((lines) => Math.max(...lines.map((line) => {
        const parts = Array.from(line.querySelectorAll('.home-hero-final'));
        return Math.max(...parts.map((part) => part.getBoundingClientRect().right)) - window.innerWidth;
      })));
      expect(overflow, `${locale} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
  await page.goto('/en');
  // The accessible name leaves out the drawn lines and their noise (aria-hidden): one sentence, read once.
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Private money on Bitcoin.');
  await expect(page.locator('.home-hero-lines')).toHaveAttribute('aria-hidden', 'true');
});

// The mock compared 21 of 24 nodes: a neutral "checked", not a warning (Fable review 2026-12-10, M1); before the
// market opens, the staked node count too (L6).
test('mock home shows the block and the node agreement above the title', async ({ page }) => {
  await page.goto('/en');
  const snapshot = await getMockSnapshot(page);
  const readout = page.getByRole('list', { name: 'Live readout' });
  await expect(readout).toContainText(`Block ${snapshot.height.toLocaleString('en')}`);
  await expect(readout).toContainText(
    `Nodes ${snapshot.node.matchingNodes.toLocaleString('en')} / ${snapshot.node.networkNodes.toLocaleString('en')} checked`);
  await expect(readout.locator('.home-readout-item.is-warn')).toHaveCount(0);
  await expect(readout).toContainText(`Staked nodes ${snapshot.stakedNodeCount.toLocaleString('en')}`);
});

test('footer opens the example network status summary with public values and copy controls', async ({ page }) => {
  await page.goto('/en');
  const mockHeightText = `#${(await getMockSnapshot(page)).height.toLocaleString('en-US')}`;
  await page.getByRole('button', { name: /Network status/ }).click();
  await expect(page).toHaveURL('/en/status');
  await expect(page.locator('main .page-example-label')).toHaveText('Example data');
  for (const title of ['Network', 'Mint', 'Market', 'Supply']) {
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  await expect(page.locator('.status-row').filter({ hasText: 'Bitcoin block height' }))
    .toContainText(mockHeightText);
  // The staked node count with what the market needs to open (h9), and the observer nodes in their own row.
  await expect(page.locator('.status-row').filter({ hasText: 'Valid staked nodes' }).locator('strong'))
    .toHaveText(`0 (market opens at ${MIN_VALID_NODES_TO_OPEN})`);
  await expect(page.locator('.status-row').filter({ hasText: 'Observer nodes known to this site' }).locator('strong'))
    .toHaveText(String(mockSnapshots.mint.observerNodeCount));
  await expect(page.locator('.status-row').filter({ hasText: 'Shares sold / total shares' }))
    .toContainText(`${mockSnapshots.mint.mintedShares.toLocaleString('en')} / ${mockSnapshots.mint.totalShares.toLocaleString('en')} shares`);
  await expect(page.getByRole('button', { name: 'Copy', exact: true })).toHaveCount(2);
});

// Whether the title ever started its scramble: recorded from the first moment of the page, since a check made after
// the load would pass once a scramble had ended (Fable review 2026-12-10, L4).
async function titleScrambled(page: Page, reducedMotion: 'reduce' | 'no-preference') {
  await page.emulateMedia({ reducedMotion });
  await page.addInitScript(() => {
    const seen = window as unknown as { titleScrambled: boolean };
    seen.titleScrambled = false;
    new MutationObserver(() => {
      if (document.querySelector('.home-hero-title.is-scrambling')) seen.titleScrambled = true;
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en');
  await expect(page.locator('.home-hero-final').first()).toBeVisible();
  await expect(page.locator('.home-hero-title')).not.toHaveClass(/is-scrambling/);
  return page.evaluate(() => (window as unknown as { titleScrambled: boolean }).titleScrambled);
}

test('the home title shows at once with reduced motion', async ({ page }) => {
  expect(await titleScrambled(page, 'reduce')).toBe(false);
});

test('the home title scrambles without reduced motion, so the test above can fail', async ({ page }) => {
  expect(await titleScrambled(page, 'no-preference')).toBe(true);
});

test('mock node switches all three phases and shows the premarket gate', async ({ page }) => {
  await page.goto('/en');
  const phase = page.getByLabel('Mock network stage');
  for (const stage of ['mint', 'premarket', 'market']) {
    await phase.selectOption(stage);
    await expect(page.locator('main')).toHaveAttribute('data-stage', stage);
  }
  await phase.selectOption('premarket');
  await expect(page.getByRole('heading', { level: 1 }))
    .toHaveAccessibleName('Minting has ended. The market is getting ready.');
  await page.goto('/en/market');
  await page.getByLabel('Mock network stage').selectOption('premarket');
  await expect(page.getByText(new RegExp(`${MIN_VALID_NODES_TO_OPEN - 1}/${MIN_VALID_NODES_TO_OPEN} staked nodes`)))
    .toBeVisible();
});

test('home layout keeps the readout and actions visible across desktop widths', async ({ page }) => {
  for (const width of [390, 768, 1024, 1440, 2000]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en');
    await expect(page.locator('.home-hero-title')).toBeVisible();
    await expect(page.locator('.home-readout')).toBeVisible();
    await expect(page.locator('.hero-actions button')).toHaveCount(3);
    await expect(page.locator('.intro-grid')).toHaveCount(0);
    const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(documentWidth).toBeLessThanOrEqual(width);
  }
});

// L3 (Fable review round 3, 2026-11-25): the backup prompt's dialog is its own chunk. When it cannot load (offline,
// or an older deployment's files gone), the connect step must end with a reason instead of waiting forever.
test('a backup prompt whose dialog cannot load ends the connect step and says why, then loads again', async ({
  page,
}) => {
  const state = '/src/wallet/backup-prompt-state.ts';
  const request = { walletName: 'UniSat', address: 'bcrt1pexample' };
  await page.route('**/src/components/BackupPromptBody.tsx*', (route) => route.abort());
  await page.goto('/en');
  const answer = await page.evaluate(async ({ url, prompt }) => {
    const module = await import(url) as { requestBackupAcknowledgement(value: unknown): Promise<boolean> };
    return await Promise.race([module.requestBackupAcknowledgement(prompt),
      new Promise((resolve) => setTimeout(() => resolve('still waiting'), 5_000))]);
  }, { url: state, prompt: request });
  expect(answer).toBe('unavailable');
  const notice = page.getByRole('alert').filter({ hasText: 'The backup reminder could not load' });
  await expect(notice).toBeVisible();
  // Error style, as the other failures (round 4 of the Fable review).
  await expect(notice).toHaveClass(/\berror\b/);

  await page.unroute('**/src/components/BackupPromptBody.tsx*');
  const second = page.evaluate(async ({ url, prompt }) => {
    const module = await import(url) as { requestBackupAcknowledgement(value: unknown): Promise<boolean> };
    return await module.requestBackupAcknowledgement(prompt);
  }, { url: state, prompt: request });
  await expect(page.getByRole('dialog').filter({ hasText: 'Back up your Bitcoin wallet first' })).toBeVisible();
  await page.evaluate(async (url) => {
    const module = await import(url) as { answerBackupPrompt(acknowledged: boolean): void };
    module.answerBackupPrompt(false);
  }, state);
  expect(await second).toBe(false);
});

// Round 4 of the Fable review: a request for the dialog that neither answers nor fails counts as failed after 15 s.
test('a backup prompt whose dialog never arrives ends the connect step after the load timeout', async ({ page }) => {
  test.setTimeout(60_000);
  const state = '/src/wallet/backup-prompt-state.ts';
  await page.route('**/src/components/BackupPromptBody.tsx*', () => undefined);
  await page.goto('/en');
  const answer = await page.evaluate(async ({ url, prompt }) => {
    const module = await import(url) as { requestBackupAcknowledgement(value: unknown): Promise<unknown> };
    return await Promise.race([module.requestBackupAcknowledgement(prompt),
      new Promise((resolve) => setTimeout(() => resolve('still waiting'), 30_000))]);
  }, { url: state, prompt: { walletName: 'UniSat', address: 'bcrt1pexample' } });
  expect(answer).toBe('unavailable');
  await expect(page.getByRole('alert').filter({ hasText: 'The backup reminder could not load' })).toBeVisible();
});
