import { expect, type Page } from '@playwright/test';

// The signing summary must sit above the wallet panel, keep each label on one line, list the P2A marker among the
// outputs, show a network fee value and show no burn line unless something is burned. Checked and captured at
// desktop and phone widths (reports/summary-dialog-<date>/).
export async function checkSummaryDialogLayout(page: Page, name: string, expectedP2aSats = '240') {
  const original = page.viewportSize();
  // A proof-generation dialog can come first; wait for the signing summary itself.
  const dialog = page.locator('.transaction-dialog');
  await expect(dialog).toBeVisible({ timeout: 2 * 60_000 });
  for (const [width, size] of [['1280', { width: 1280, height: 900 }], ['390', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(size);
    await expect(dialog).toBeVisible();
    const covered = await page.evaluate(() => {
      const box = document.querySelector('.transaction-dialog')!.getBoundingClientRect();
      const points = [[0.5, 0.2], [0.8, 0.2], [0.5, 0.5], [0.8, 0.8]];
      return points.filter(([x, y]) => {
        const element = document.elementFromPoint(box.left + box.width * x, box.top + box.height * y);
        return !element?.closest('.transaction-dialog');
      }).length;
    });
    expect(covered, `${name} ${width}: dialog covered`).toBe(0);
    const labelHeights = await dialog.locator('.transaction-fee-row > span').evaluateAll((labels) =>
      labels.map((label) => label.getBoundingClientRect().height));
    for (const height of labelHeights) expect(height, `${name} ${width}: label wraps`).toBeLessThan(48);
    const outputs = dialog.locator('.transaction-output-row').filter({ hasText: 'Protocol marker output (P2A)' });
    await expect(outputs).toContainText(`${expectedP2aSats} sats`);
    await expect(dialog).not.toContainText('No transaction outputs');
    await expect(dialog).not.toContainText('Burn amount');
    const feeValue = dialog.locator('.transaction-fee-row').filter({ hasText: /network fee/i }).locator('strong');
    await expect(feeValue).not.toHaveText('');
    await page.screenshot({ path: `reports/summary-dialog-20261110/${name}-${width}.png` });
  }
  if (original) await page.setViewportSize(original);
}
