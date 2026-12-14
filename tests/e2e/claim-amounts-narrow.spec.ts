import { expect, test } from '@playwright/test';

// Claim amounts show every decimal (a referral reward is 1,111.11111111 ZSAT): on a phone each amount and each record
// ID must stay on one line inside the card, and the page must not scroll sideways.
const RECORDS = [
  { id: 'd'.repeat(64), amountAtomic: '20000000000000' },
  { id: 'b'.repeat(64), amountAtomic: '2222222222220' },
  { id: 'c'.repeat(64), amountAtomic: '1212345690123456' },
];

for (const locale of ['en', 'zh-CN']) {
  for (const width of [390, 320]) {
    test(`claim amounts with eight decimals fit at ${width}px in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/${locale}/transfer`);
      await page.getByLabel(/Mock network stage|模拟网络阶段/).selectOption('market');
      await page.evaluate(async (records) => {
        const ledger = await import(/* @vite-ignore */ '/src/wallet/claim-ledger.ts' as string);
        ledger.replaceDemoLedger({ pending: 0n, available: 0n,
          records: records.map((record) => ({ id: record.id, amountAtomic: BigInt(record.amountAtomic) })) });
        history.pushState(null, '', location.pathname.replace('transfer', 'claim'));
        dispatchEvent(new PopStateEvent('popstate'));
      }, RECORDS);
      await expect(page.locator('.claim-amount')).toHaveText('12,345,679.12345676 ZSAT');
      await expect(page.locator('.claim-record-list li strong').nth(1)).toHaveText('22,222.2222222 ZSAT');
      const shots = process.env.CLAIM_SHOTS_DIR;
      if (shots) await page.locator('.claim-state-card').screenshot({ path: `${shots}/claim-${locale}-${width}.png` });
      for (const amount of await page.locator('.claim-record-list li :is(strong, label > span), .claim-amount').all()) {
        const layout = await amount.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
          const card = element.closest('.claim-state-card')!;
          const cardStyle = getComputedStyle(card);
          return { text: element.textContent, lines: rects[rects.length - 1].top < rects[0].bottom ? 1 : 2,
            right: Math.max(...rects.map((rect) => rect.right)),
            limit: card.getBoundingClientRect().right - parseFloat(cardStyle.paddingRight) };
        });
        expect(layout.lines, `${layout.text}: one line`).toBe(1);
        expect(layout.right, `${layout.text}: inside the card`).toBeLessThanOrEqual(layout.limit + 0.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}
