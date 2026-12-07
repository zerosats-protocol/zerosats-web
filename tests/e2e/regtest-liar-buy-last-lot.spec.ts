import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  gotoConnected, honestLots, psbtSignCalls, setLie, setUpLiarDrill, type HonestLot, type LiarDrill,
} from './helpers/liar-drill-setup';
import { REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';

// M13 retest on d43dc54 (12-01): the presigs-corrupt BUY and the honest-control BUY both stopped short of "In mempool"
// and broadcast nothing; only one lot was left on the market then. This spec, with both nodes honest (the regtest-liar
// build, two configured nodes, the proxy in "honest" mode), buys the lots one by one until the market is empty: every
// listing's last lot and the market's last lot. Each BUY is logged as one BUY-LAST-LOT line; a BUY that does not reach
// the mempool fails the spec with its status, reason code and the page's notices. The buyer's context is traced.
test.describe.configure({ mode: 'serial', timeout: 15 * 60_000 });

let api: APIRequestContext;
let drill: LiarDrill;

test.beforeAll(async ({ browser, playwright }) => {
  test.setTimeout(90 * 60_000);
  api = await playwright.request.newContext();
  drill = await setUpLiarDrill(browser, api);
  await setLie(api, 'honest');
  await drill.buyerContext.tracing.start({ screenshots: true, snapshots: true, sources: false }).catch(() => undefined);
});

test.afterAll(async () => {
  await drill?.buyerContext.tracing.stop({ path: test.info().outputPath('buyer-trace.zip') }).catch(() => undefined);
  await drill?.sellerContext.close();
  await drill?.buyerContext.close();
  await api?.dispose();
});

function log(event: Record<string, unknown>): void {
  console.log(`BUY-LAST-LOT ${JSON.stringify(event)}`);
}

async function notes(page: Page): Promise<string[]> {
  const texts = await page.locator('[role="alert"], [role="status"], .market-disabled-note')
    .evaluateAll((elements) => elements.map((element) => element.textContent ?? ''));
  return [...new Set(texts.map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 10);
}

async function statusText(page: Page): Promise<string> {
  const texts = await page.locator('.transaction-status').evaluateAll((elements) =>
    elements.map((element) => element.textContent ?? ''));
  return texts.join(' ').replace(/\s+/g, ' ').trim();
}

const key = (lot: HonestLot) => `${lot.listingTxid}:${lot.lotIndex}`;

// One BUY of the first lot the buy panel lets the buyer select, from the market page loaded afresh.
async function buyOneLot(page: Page, number: number): Promise<void> {
  const before = await honestLots(api);
  await gotoConnected(page, '/en/market');
  await page.getByRole('tab', { name: 'Buy', exact: true }).click();
  const lot = page.locator('.market-lot-list input[type="checkbox"]:enabled').first();
  await expect(lot).toBeEnabled({ timeout: 2 * 60_000 }).catch(async () => {
    throw new Error(`BUY ${number}: no lot can be selected; ${before.length} open; notes ${JSON.stringify(
      await notes(page))}`);
  });
  await lot.check();
  await page.getByRole('button', { name: 'Buy selected lots', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const terms = ((await dialog.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  const signCalls = await psbtSignCalls(page);
  const started = Date.now();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  const inMempool = page.locator('.transaction-status li.current').filter({ hasText: 'In mempool' });
  const refused = page.locator('.transaction-status .transaction-reason-code');
  const outcome = await Promise.race([
    inMempool.waitFor({ timeout: 3 * 60_000 }).then(() => 'mempool'),
    refused.waitFor({ timeout: 3 * 60_000 }).then(() => 'refused'),
  ]).catch(() => 'timeout');
  const signed = await psbtSignCalls(page) > signCalls;
  const mempool = await (await api.get(`${REGTEST_WALLET_HELPER_URL}/mempool`)).json().catch(() => null);
  const event = { buy: number, outcome, ms: Date.now() - started, signed, openBefore: before.length,
    reasonCode: await refused.count() ? (await refused.textContent())?.trim() : null,
    status: (await statusText(page)).slice(0, 400), notes: await notes(page), mempool, terms: terms.slice(0, 300) };
  log(event);
  if (outcome !== 'mempool') throw new Error(`BUY ${number} did not reach the mempool: ${JSON.stringify(event)}`);
  const mined = await api.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  expect(mined.ok()).toBe(true);
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' }))
    .toHaveCount(1, { timeout: 3 * 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  const after = await honestLots(api);
  const bought = before.filter((candidate) => !after.some((left) => key(left) === key(candidate)));
  log({ buy: number, bought: bought.map(key), openAfter: after.length,
    listingsLeft: [...new Set(after.map((left) => left.listingTxid))].length });
  expect(after).toHaveLength(before.length - 1);
}

test('with both nodes honest, every lot can be bought, down to each listing\'s and the market\'s last', async () => {
  test.setTimeout(60 * 60_000);
  const total = (await honestLots(api)).length;
  log({ start: true, openLots: total, listings: [...new Set((await honestLots(api)).map((lot) => lot.listingTxid))] });
  expect(total).toBeGreaterThanOrEqual(4);
  for (let number = 1; number <= total; number += 1) await buyOneLot(drill.buyerPage, number);
  expect(await honestLots(api)).toHaveLength(0);
});
