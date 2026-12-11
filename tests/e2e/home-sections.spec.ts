import { expect, test, type Page } from '@playwright/test';
import { setupAppPage } from './helpers/app-spec-helpers';

test.beforeEach(async ({ page }) => setupAppPage(page));

async function openHome(page: Page, stage: 'mint' | 'premarket' | 'market', path = '/en') {
  await page.goto(path);
  await page.locator('[data-demo-stage-switch] select').selectOption(stage);
  await expect(page.locator('.home-sections')).toBeVisible();
}

test('the sections under the first screen follow the stage', async ({ page }) => {
  for (const stage of ['mint', 'premarket'] as const) {
    await openHome(page, stage);
    await expect(page.locator('.home-band')).toBeVisible();
    await expect(page.locator('.home-decrypt')).toBeVisible();
    await expect(page.locator('.home-principle')).toHaveCount(3);
    await expect(page.locator('.home-source')).toBeVisible();
    await expect(page.locator('.home-figures')).toHaveCount(0);
    await expect(page.locator('.home-steps')).toHaveCount(0);
  }
  await openHome(page, 'market');
  // The demo data has no blocks to read a last trade from, so that figure is left out: five, three then two.
  await expect(page.locator('.home-figure')).toHaveCount(5);
  await expect(page.locator('.home-figures')).toHaveClass(/\bis-count-5\b/);
  await expect(page.locator('.home-step')).toHaveCount(3);
  await expect(page.locator('.home-tribute')).toBeVisible();
  await expect(page.locator('.home-ended-mint')).toBeVisible();
});

test('the decrypt example is labelled as an illustration on the same screen', async ({ page }) => {
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    await openHome(page, 'mint', '/zh-CN');
    const tag = page.locator('.home-decrypt .home-tag');
    await tag.scrollIntoViewIfNeeded();
    await expect(tag).toContainText('示意');
    await expect(tag).toBeInViewport();
    await expect(page.locator('.home-decrypt-big')).toBeInViewport();
  }
});

test('hold to decrypt works from the keyboard', async ({ page }) => {
  await openHome(page, 'mint');
  const hold = page.locator('.home-decrypt-hold');
  await hold.scrollIntoViewIfNeeded();
  // Let the one automatic demonstration finish first.
  await expect(hold).toHaveAttribute('aria-pressed', 'false', { timeout: 6000 });
  await hold.focus();
  await page.keyboard.down('Space');
  await expect(hold).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.home-decrypt-field.is-clear').first()).toHaveText('You');
  await expect(page.locator('.home-decrypt')).toContainText(/[a-z]*zsat1q8f…m2k4/);
  await page.keyboard.up('Space');
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.home-decrypt-field.is-clear')).toHaveCount(0);
  await expect(page.locator('.home-decrypt .visually-hidden')).toHaveText(/^Illustration:/);
});

// Fable review 2026-12-10, L1. What this guards: while held open, the fields read in clear at every look, so a
// flicker that went on writing into open fields (or skipped the clear text) fails at once. What it does not reliably
// catch: the old defect itself, a flicker tick that fell between the opening and its clean-up about once in a hundred
// holds; twenty looks would see it in only a few runs out of a hundred (second review, finding 5). The fix (only
// closed fields are handed to the flicker, which also skips any open one) is in HomeDecrypt.tsx.
test('the opened fields stay clear while they are held open', async ({ page }) => {
  await openHome(page, 'mint');
  const hold = page.locator('.home-decrypt-hold');
  await hold.scrollIntoViewIfNeeded();
  await expect(hold).toHaveAttribute('aria-pressed', 'false', { timeout: 6000 });
  for (let round = 0; round < 5; round += 1) {
    await hold.focus();
    await page.keyboard.down('Space');
    for (let look = 0; look < 4; look += 1) {
      const fields = await page.locator('.home-decrypt-field').allTextContents();
      expect(fields).toEqual(['You', '1,250 ZSAT', expect.stringMatching(/zsat1q8f…m2k4$/)]);
      await page.waitForTimeout(120);
    }
    await page.keyboard.up('Space');
    await expect(hold).toHaveAttribute('aria-pressed', 'false');
  }
});

// L11: only the main mouse button holds; a click with no pointer behind it (a screen reader) opens and closes; the
// note is announced only after the visitor used the button, not during the automatic demonstration.
test('hold to decrypt takes the main button only, and a screen-reader click', async ({ page }) => {
  await openHome(page, 'mint');
  const hold = page.locator('.home-decrypt-hold');
  const note = page.locator('.home-decrypt-note');
  await expect(note).toHaveAttribute('aria-live', 'off');
  await hold.scrollIntoViewIfNeeded();
  await expect(hold).toHaveAttribute('aria-pressed', 'false', { timeout: 6000 });
  await expect(note).toHaveAttribute('aria-live', 'off');
  const box = (await hold.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(200);
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.up({ button: 'right' });
  await page.keyboard.press('Escape');
  await hold.evaluate((button: HTMLButtonElement) => button.click());
  await expect(hold).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveAttribute('aria-live', 'polite');
  await hold.evaluate((button: HTMLButtonElement) => button.click());
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
});

test('with reduced motion the decrypt example is two still views side by side', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHome(page, 'mint');
  await expect(page.locator('.home-decrypt-compare .home-decrypt-big')).toHaveCount(2);
  await expect(page.locator('.home-decrypt-hold')).toHaveCount(0);
  await expect(page.locator('.home-decrypt .home-tag')).toHaveText('illustration');
  await expect(page.locator('.home-band-track')).toHaveCSS('animation-name', 'none');
});

test('the open-source end links to the public source and the node guide in new tabs', async ({ page }) => {
  await openHome(page, 'mint');
  await expect(page.locator('.home-source h2'))
    .toHaveText('The validator and this site are open source. Run a node and check the chain state for yourself.');
  const outside = [
    ['View the source', 'https://github.com/zerosats-protocol'],
    ['Run a node', 'https://github.com/zerosats-protocol/zerosats-validator/blob/main/docs/OBSERVER-NODE.md'],
  ];
  for (const [label, href] of outside) {
    const link = page.locator('.home-source-links a', { hasText: label });
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAttribute('target', '_blank');
  }
  await expect(page.locator('.home-source-links a')).toHaveCount(2);
  await openHome(page, 'market');
  await expect(page.locator('.home-source-links a')).toHaveCount(3);
});

test('the sections line up with the first screen at every width', async ({ page }) => {
  for (const width of [375, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await openHome(page, 'market');
    const left = async (selector: string) => Math.round((await page.locator(selector).first().boundingBox())!.x);
    const edge = await left('.home-hero-copy');
    for (const selector of ['.home-decrypt .home-tag', '.home-principle-index', '.home-start .home-tag',
      '.home-source h2']) {
      expect(Math.abs(await left(selector) - edge), `${selector} at ${width}`).toBeLessThanOrEqual(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('the closing wordmark is not cut by its section at any width', async ({ page }) => {
  for (const width of [320, 375, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await openHome(page, 'market');
    const wordmark = page.locator('.home-wordmark');
    await wordmark.scrollIntoViewIfNeeded();
    const room = await wordmark.evaluate((element) => {
      const section = element.parentElement!.getBoundingClientRect();
      const lines = Array.from(element.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect();
      });
      return { bottom: section.bottom - Math.max(...lines.map((line) => line.bottom)),
        right: section.right - Math.max(...lines.map((line) => line.right)) };
    });
    expect(room.bottom, `bottom room at ${width}`).toBeGreaterThanOrEqual(0);
    expect(room.right, `right room at ${width}`).toBeGreaterThanOrEqual(0);
  }
});

// Y6 and Fable review 2026-12-10, L4: the band stops sliding while it is off screen, and slides again in view.
test('the band pauses while it is off screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHome(page, 'market');
  const band = page.locator('.home-band');
  const playState = () => band.locator('.home-band-track')
    .evaluate((track) => getComputedStyle(track).animationPlayState);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(band).toHaveClass(/is-paused/);
  expect(await playState()).toBe('paused');
  await band.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await expect(band).not.toHaveClass(/is-paused/);
  expect(await playState()).toBe('running');
});

// Three to six figures fill their rows at every width, with rules only between cells (CTO 12-10). The figures come
// from the demo data, so the count is set here by cloning or removing cells; the grid only reads the class.
test('the figures fill their rows for three to six of them', async ({ page }) => {
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await openHome(page, 'market');
    const grid = page.locator('.home-figures');
    await grid.scrollIntoViewIfNeeded();
    for (const count of [3, 4, 5, 6]) {
      const rows = await grid.evaluate((list, wanted) => {
        while (list.children.length > wanted) list.lastElementChild!.remove();
        while (list.children.length < wanted) list.append(list.firstElementChild!.cloneNode(true));
        list.setAttribute('class', `home-figures is-count-${wanted}`);
        const box = list.getBoundingClientRect();
        const style = getComputedStyle(list);
        const inner = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const cells = [...list.children].map((cell) => {
          const rect = cell.getBoundingClientRect();
          const cellStyle = getComputedStyle(cell);
          return { top: Math.round(rect.top), width: rect.width, right: cellStyle.borderRightWidth,
            bottom: cellStyle.borderBottomWidth };
        });
        const tops = [...new Set(cells.map((cell) => cell.top))];
        return tops.map((top, row) => {
          const inRow = cells.filter((cell) => cell.top === top);
          return { filled: Math.abs(inRow.reduce((sum, cell) => sum + cell.width, 0) - inner) < 2,
            rights: inRow.map((cell) => cell.right), bottoms: inRow.map((cell) => cell.bottom), last: row === tops.length - 1 };
        });
      }, count);
      for (const row of rows) {
        expect(row.filled, `${count} figures at ${width}`).toBe(true);
        expect(row.rights, `${count} figures at ${width}`).toEqual([...row.rights.slice(0, -1).map(() => '1px'), '0px']);
        expect(row.bottoms, `${count} figures at ${width}`).toEqual(row.bottoms.map(() => row.last ? '0px' : '1px'));
      }
      expect(rows.length, `${count} figures at ${width}`).toBe(width === 375 ? Math.ceil(count / 2) : Math.ceil(count / 3));
    }
  }
});
