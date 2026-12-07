import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { GENESIS_RULE_VERSION } from 'zerosats-validator/consensus/params';

test('mobile chapter drawer traps focus, closes to its trigger, and opens chapter five', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/docs');

  const openContentsButton = page.getByRole('button', { name: 'Open contents' });
  await openContentsButton.click();
  const drawer = page.getByRole('dialog', { name: 'Chapters' });
  await expect(drawer).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close contents' })).toBeFocused();

  for (let tabCount = 0; tabCount < 12; tabCount += 1) {
    await page.keyboard.press('Tab');
    await expect.poll(() => drawer.evaluate((element) => (
      element.contains(document.activeElement)
    ))).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(openContentsButton).toBeFocused();

  await openContentsButton.click();
  await drawer.getByRole('link', { name: '5 Market', exact: true }).click();
  await expect(page).toHaveURL('/en/docs/market');
  await expect(page.locator('.docs-article h1')).toHaveText('5 Market');
});

test('on-page contents reaches section 5.7 and preserves its anchor after switching language', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/en/docs/market');
  await page.getByRole('link', {
    name: '5.7 Burn when listing below the current price',
    exact: true,
  }).click();

  await expect(page).toHaveURL('/en/docs/market#5-7');
  const marketSection = page.locator('[id="5-7"]');
  await expect(marketSection).toBeInViewport();
  await expect(marketSection).toContainText('5.7 Burn when listing below the current price');

  await page.goto('/en/docs/market#5-6');
  await page.locator('.locale-switch select').selectOption('zh-CN');
  await expect(page).toHaveURL('/zh-CN/docs/market#5-6');
  await expect(page.locator('[id="5-6"]')).toContainText('5.6 现价');
});

test('market and voucher formulas are visible as MathML', async ({ page }) => {
  await page.goto('/en/docs/market');
  const marketFormula = page.locator('[data-section="5-7"] math');
  await expect(marketFormula).toBeVisible();

  await page.goto('/en/docs/vouchers');
  const voucherFormula = page.locator('[data-section="7-3"] math');
  await expect(voucherFormula).toBeVisible();
});

test('market and voucher fence delimiters stretch to the fraction height', async ({ page }) => {
  const formulas = [
    { path: '/en/docs/market', section: '5-7' },
    { path: '/en/docs/vouchers', section: '7-3' },
  ];

  for (const formula of formulas) {
    await page.goto(formula.path);
    const formulaMath = page.locator(`[data-section="${formula.section}"] math`);
    await expect(formulaMath).toBeVisible();

    const dimensions = await formulaMath.evaluate((mathElement) => {
      const fractionElement = mathElement.querySelector('mfrac');
      if (!fractionElement) {
        throw new Error('Formula is missing its fraction element.');
      }

      const fractionHeight = fractionElement.getBoundingClientRect().height;
      const fenceElements = [...mathElement.querySelectorAll('mo[fence="true"]')]
        .filter((element) => '()⌊⌋⌈⌉'.includes(element.textContent ?? ''));
      return {
        fractionHeight,
        fenceHeights: fenceElements.map((element) => element.getBoundingClientRect().height),
      };
    });

    expect(dimensions.fenceHeights.length).toBeGreaterThan(0);
    for (const fenceHeight of dimensions.fenceHeights) {
      expect(fenceHeight).toBeGreaterThanOrEqual(dimensions.fractionHeight * 0.95);
    }
  }
});

test('chapter pagination moves backward and forward with the expected titles', async ({ page }) => {
  await page.goto('/en/docs/market');
  const pagination = page.getByRole('navigation', { name: 'Chapter navigation' });

  await expect(pagination.getByRole('button', { name: 'Previous chapter: 4 Minting' })).toBeVisible();
  await pagination.getByRole('button', { name: 'Next chapter: 6 Nodes' }).click();
  await expect(page).toHaveURL('/en/docs/nodes');
  await expect(page.locator('.docs-article h1')).toHaveText('6 Nodes');

  await page.getByRole('navigation', { name: 'Chapter navigation' })
    .getByRole('button', { name: 'Previous chapter: 5 Market' }).click();
  await expect(page).toHaveURL('/en/docs/market');
  await expect(page.locator('.docs-article h1')).toHaveText('5 Market');
});

// Chapters 0 to 10 are all written: every one is a link, none is labeled "being written", in every language.
test('all eleven chapters are listed and selectable in every language', async ({ page }) => {
  for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi']) {
    await page.goto(`/${locale}/docs`);
    await expect(page.locator('.docs-chapter-item a')).toHaveCount(11);
    await expect(page.locator('.docs-chapter-disabled')).toHaveCount(0);
    await expect(page.locator('.docs-article')).toBeVisible();
  }
});

test('the new chapters open in every language and the English fallback is not needed', async ({ page }) => {
  for (const locale of ['zh-CN', 'zh-TW', 'ja', 'ko', 'vi']) {
    for (const chapter of ['principles', 'guide', 'design', 'minting', 'nodes', 'risks', 'prior-art']) {
      await page.goto(`/${locale}/docs/${chapter}`);
      await expect(page.locator(`.docs-article article[data-doc-id="${chapter}"]`)).toBeVisible();
      await expect(page.locator('.docs-article')).toHaveAttribute('lang', locale);
    }
  }
});

test('the homepage links to the prior-art page, a static route in the docs article style', async ({ page }) => {
  await page.goto('/en');
  const link = page.locator('.home-tribute a');
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL('/en/tribute');
  await expect(page.locator('.tribute-page .docs-article article[data-doc-id="prior-art"]')).toBeVisible();
  // The address works on its own, with a fresh load (the host serves every path as the app).
  await page.goto('/ja/tribute');
  await expect(page.locator('.tribute-page .docs-article article[data-doc-id="prior-art"]')).toBeVisible();
});

test('document version line shows v0.1, protocol rules, and the source update date', async ({ page }) => {
  await page.goto('/en/docs/market');
  const versionLine = page.locator('.docs-version-line');

  // The renderer dates documents by the repository's latest commit (src/docs/markdown-documents.ts).
  const latestCommitDate = execFileSync('git', ['log', '-1', '--format=%cs'], { encoding: 'utf8' }).trim();
  await expect(versionLine).toHaveText(
    `Document v0.1 · Protocol rules ${GENESIS_RULE_VERSION} · Updated ${latestCommitDate}`,
  );
});

test('print media hides documentation navigation and uses black text on white', async ({ page }) => {
  await page.goto('/en/docs/market');
  await page.emulateMedia({ media: 'print' });

  await expect(page.locator('.site-header')).toBeHidden();
  await expect(page.locator('.site-footer')).toBeHidden();
  await expect(page.locator('.mobile-tabs')).toBeHidden();
  await expect(page.locator('.docs-chapter-pagination')).toBeHidden();
  await expect(page.locator('.docs-chapter-list')).toBeHidden();
  await expect(page.locator('.docs-page-toc')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open contents' })).toBeHidden();
  await expect.poll(() => page.locator('.docs-article').evaluate((element) => ({
    color: getComputedStyle(element).color,
    backgroundColor: getComputedStyle(document.body).backgroundColor,
  }))).toEqual({ color: 'rgb(0, 0, 0)', backgroundColor: 'rgb(255, 255, 255)' });
});
