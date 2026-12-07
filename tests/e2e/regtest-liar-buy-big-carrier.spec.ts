import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  gotoConnected, honestLots, openWallet, psbtSignCalls, setLie, setUpLiarDrill, type LiarDrill,
} from './helpers/liar-drill-setup';
import { REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet } from './helpers/taproot-test-wallet';

// M13 runs on 5aee620 and 0448095 (12-01): two BUYs failed with the fallback code TRANSACTION_NOT_SENT while the buyer
// held two outputs just under the carrier's need (about 50,155 sats) and one large output. The carrier then takes the
// large output and the two small ones cannot pay the BUY, so the website retries from the commit's change
// (withCommitChangeFallback). This spec gives a fresh buyer exactly that wallet, both nodes honest, and buys one lot
// (102,740 or 202,740 sats). The buyer's context is traced and its console errors are logged as BUY-BIG-CARRIER lines.
test.describe.configure({ mode: 'serial', timeout: 15 * 60_000 });

const BUYER_SEED_BYTE = 71;
// Two outputs below the carrier's need, and one large output. The carrier's commit output (about 50,000 sats) also pays
// into the BUY, so the two small ones with it must stay below the cheapest lot (102,740 sats) for the first build to
// come up short: 45,000 and 46,000 did not (run on 882bbb9, 12-01, passed without the retry).
const BUYER_OUTPUTS = [20_000, 21_000, 4_674_815];

let api: APIRequestContext;
let drill: LiarDrill;

test.beforeAll(async ({ browser, playwright }) => {
  test.setTimeout(90 * 60_000);
  api = await playwright.request.newContext();
  drill = await setUpLiarDrill(browser, api);
  await setLie(api, 'honest');
});

test.afterAll(async () => {
  await drill?.sellerContext.close();
  await drill?.buyerContext.close();
  await api?.dispose();
});

function log(event: Record<string, unknown>): void {
  console.log(`BUY-BIG-CARRIER ${JSON.stringify(event)}`);
}

test('a buyer with one large output and two small ones can buy a lot', async ({ browser }) => {
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(BUYER_SEED_BYTE));
  const funded = await api.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: BUYER_OUTPUTS },
  });
  expect(funded.ok()).toBe(true);
  const utxos = await (await api.get(`${REGTEST_WALLET_HELPER_URL}/utxos?address=${wallet.address}`)).json();
  const lotsBefore = await honestLots(api);
  log({ utxos, openLots: lotsBefore.length });
  const buyer = await openWallet(browser, BUYER_SEED_BYTE);
  // Playwright may trace this context already (the config's trace option); then its own trace is kept.
  const ownTrace = await buyer.context.tracing.start({ screenshots: true, snapshots: true }).then(() => true, () => false);
  const consoleErrors: string[] = [];
  buyer.page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 2_000));
  });
  try {
    const page = buyer.page;
    await gotoConnected(page, '/en/market');
    await page.getByRole('tab', { name: 'Buy', exact: true }).click();
    const lot = page.locator('.market-lot-list input[type="checkbox"]:enabled').first();
    await expect(lot).toBeEnabled({ timeout: 2 * 60_000 });
    await lot.check();
    await page.getByRole('button', { name: 'Buy selected lots', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const terms = ((await dialog.textContent()) ?? '').replace(/\s+/g, ' ').trim();
    const signCalls = await psbtSignCalls(page);
    await page.getByRole('button', { name: 'Confirm signature' }).click();
    const inMempool = page.locator('.transaction-status li.current').filter({ hasText: 'In mempool' });
    const refused = page.locator('.transaction-status .transaction-reason-code');
    const outcome = await Promise.race([
      inMempool.waitFor({ timeout: 3 * 60_000 }).then(() => 'mempool'),
      refused.waitFor({ timeout: 3 * 60_000 }).then(() => 'refused'),
    ]).catch(() => 'timeout');
    const event = { outcome, signed: await psbtSignCalls(page) > signCalls,
      reasonCode: await refused.count() ? (await refused.textContent())?.trim() : null,
      status: ((await page.locator('.transaction-status').textContent().catch(() => '')) ?? '')
        .replace(/\s+/g, ' ').trim().slice(0, 400),
      consoleErrors, terms: terms.slice(0, 300) };
    log(event);
    expect(outcome, JSON.stringify(event)).toBe('mempool');
    await api.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
    await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' }))
      .toHaveCount(1, { timeout: 3 * 60_000 });
    expect(await honestLots(api)).toHaveLength(lotsBefore.length - 1);
  } finally {
    if (ownTrace) await buyer.context.tracing.stop({ path: test.info().outputPath('buyer-trace.zip') }).catch(() => undefined);
    await buyer.context.close();
  }
});
