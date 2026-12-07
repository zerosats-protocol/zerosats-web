import { expect, test } from '@playwright/test';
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

test('hero headlines use the required line counts at mobile and desktop widths', async ({ page }) => {
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/zh-CN');
    await waitForHeroFonts(page);
    expect(await getHeroLineWidths(page)).toHaveLength(1);
  }

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/en');
  await waitForHeroFonts(page);
  const mobileEnglishLineWidths = await getHeroLineWidths(page);
  expect(mobileEnglishLineWidths).toHaveLength(2);
  const mobileWidthRatio = Math.min(...mobileEnglishLineWidths)
    / Math.max(...mobileEnglishLineWidths);
  expect(mobileWidthRatio).toBeGreaterThanOrEqual(0.6);
  expect(mobileWidthRatio).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en');
  await waitForHeroFonts(page);
  expect(await getHeroLineWidths(page)).toHaveLength(1);
});

test('mock home shows the node orbit and Bitcoin block height summary', async ({ page }) => {
  await page.goto('/en');
  const snapshot = await getMockSnapshot(page);
  const height = snapshot.height.toLocaleString('en');
  const observerCount = snapshot.observerNodeCount.toLocaleString('en');
  const stakedCount = snapshot.stakedNodeCount.toLocaleString('en');
  const orbit = page.locator('.node-orbit');
  await expect(orbit).toBeVisible();
  await expect(orbit).toContainText(`Block ${height} · ${observerCount} observer nodes · ${stakedCount} staked nodes`);
  await expect(orbit.locator('.node-orbit-dots circle')).toHaveCount(snapshot.nodeCount);
  await expect(orbit.locator('.node-orbit-inner')).toHaveCount(0);
  await expect(orbit.locator('.node-orbit-center')).toHaveCount(0);
  await expect(orbit.locator('.node-orbit-slash')).toHaveAttribute('d', 'M127 393L393 127');
  const orbitStrokes = await orbit.evaluate((element) => ({
    grayWidth: element.querySelector('.node-orbit-track')?.getAttribute('stroke-width'),
    grayDash: element.querySelector('.node-orbit-track')?.getAttribute('stroke-dasharray'),
    grayLinecap: element.querySelector('.node-orbit-track')?.getAttribute('stroke-linecap'),
    orangeWidth: element.querySelector('.node-orbit-orange')?.getAttribute('stroke-width'),
    slashWidth: element.querySelector('.node-orbit-slash')?.getAttribute('stroke-width'),
    orangeOpacity: element.querySelector('.node-orbit-orange')?.getAttribute('stroke-opacity'),
    dotRadius: element.querySelector('.node-orbit-dots circle')?.getAttribute('r'),
    dotX: element.querySelector('.node-orbit-dots circle')?.getAttribute('cx'),
    dotY: element.querySelector('.node-orbit-dots circle')?.getAttribute('cy'),
  }));
  expect(orbitStrokes).toEqual({
    grayWidth: '14',
    grayDash: '22 14',
    grayLinecap: 'butt',
    orangeWidth: '14',
    slashWidth: '14',
    orangeOpacity: null,
    dotRadius: '3',
    dotX: '260',
    dotY: '24',
  });
  await expect(orbit).toHaveAttribute(
    'aria-label',
    `Bitcoin block height ${height} · ${observerCount} observer nodes · ${stakedCount} staked nodes`,
  );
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

test('home node orbit stays still with reduced motion and uses a compact phone width', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en');
  const rotor = page.locator('.node-orbit-rotor');
  await expect.poll(() => rotor.evaluate((element) => getComputedStyle(element).animationName))
    .toBe('none');
  await expect.poll(() => page.locator('.node-orbit-slash')
    .evaluate((element) => getComputedStyle(element).animationName)).toBe('none');
  const orbitWidth = await page.locator('.node-orbit').evaluate((element) => (
    element.getBoundingClientRect().width
  ));
  expect(orbitWidth).toBeGreaterThanOrEqual(290);
  expect(orbitWidth).toBeLessThanOrEqual(310);
});

test('mock node switches all three phases and shows the premarket gate', async ({ page }) => {
  await page.goto('/en');
  const phase = page.getByLabel('Mock network stage');
  for (const stage of ['mint', 'premarket', 'market']) {
    await phase.selectOption(stage);
    await expect(page.locator('main')).toHaveAttribute('data-stage', stage);
  }
  await phase.selectOption('premarket');
  await expect(page.locator('.node-orbit')).toContainText(
    `${mockSnapshots.premarket.observerNodeCount} observer nodes · ${mockSnapshots.premarket.stakedNodeCount} staked nodes`,
  );
  await page.goto('/en/market');
  await page.getByLabel('Mock network stage').selectOption('premarket');
  await expect(page.getByText(new RegExp(`${MIN_VALID_NODES_TO_OPEN - 1}/${MIN_VALID_NODES_TO_OPEN} staked nodes`)))
    .toBeVisible();
});

test('home layout keeps the orbit and actions visible across desktop widths', async ({ page }) => {
  for (const width of [390, 768, 1024, 1440, 2000]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en');
    await expect(page.locator('.hero h1')).toBeVisible();
    await expect(page.locator('.node-orbit')).toBeVisible();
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
