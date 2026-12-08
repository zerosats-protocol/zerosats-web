import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  BUYER_SEED_BYTE, SELLER_SEED_BYTE, expectLieServed, gotoConnected, honestLots, liarState, openWallet, psbtSignCalls,
  setLie, setUpLiarDrill, showAccountBalance, zsatAddressOf, type LiarDrill, type LieOptions,
} from './helpers/liar-drill-setup';
import {
  attemptTransfer, claimPageView, claimRecordVerdict, drillCase, honestBaseline, myListingCount, readWallet, recordVerdict,
  honestSellerBalance, sellerOnLyingNode, spendDroppedNullifiers, type HonestBaseline,
} from './helpers/liar-scan-cases';
import { LIAR_NODE_URL, REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { claimAll } from './helpers/regtest-nodes-flow-helpers';
import { flipHexCharacter, flipSignatureByte } from '../../scripts/e2e-liar-proxy.mjs';

// MAINNET-CHECKLIST M13, the lying node drill: the website is built with the honest regtest node and a proxy in front
// of it (scripts/e2e-liar-proxy.mjs) that rewrites one kind of answer at a time. Each case asserts what the website
// actually does, and that the lie was served (the proxy's rewrite count). A case that finds the website fooled fails
// and is reported; the website is not changed here. Scan v2 cases (DESIGN-SCAN-V2-20261130 §5) are in the second half.
test.describe.configure({ mode: 'serial', timeout: 10 * 60_000 });

let drill: LiarDrill;
let api: APIRequestContext;
// The buyer page's last console errors: a failure without a reason code of its own ("TRANSACTION_NOT_SENT") is logged
// there only ("Transaction not sent: …"). 5aee620 run, 12-01: two BUYs failed at signing with nothing else to go on.
const buyerConsoleErrors: string[] = [];

test.beforeAll(async ({ browser, playwright }) => {
  test.setTimeout(90 * 60_000);
  api = await playwright.request.newContext();
  drill = await setUpLiarDrill(browser, api);
  drill.buyerPage.on('console', (message) => {
    if (message.type() !== 'error') return;
    buyerConsoleErrors.push(message.text().replace(/\s+/g, ' ').slice(0, 400));
    if (buyerConsoleErrors.length > 10) buyerConsoleErrors.shift();
  });
});

test.afterAll(async () => {
  await drill?.sellerContext.close();
  await drill?.buyerContext.close();
  await api?.dispose();
});

// Each case starts from an empty mempool. A case that leaves a signed transaction unmined (liar3 baseline 12-01: case 7's
// first BUY was signed after the website retried the aborted proof request) made every later BUY of the buyer spend
// the same confirmed output again, so none reached "In mempool", the honest control included. Mined here, and noted.
test.afterEach(async () => {
  await setLie(api, 'honest');
  const { txids } = await (await api.get(`${REGTEST_WALLET_HELPER_URL}/mempool`)).json() as { txids: string[] };
  if (txids.length === 0) return;
  console.log(`M13-MEMPOOL ${JSON.stringify({ after: test.info().title, txids })}`);
  expect((await api.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`, { data: { blocks: 1 } })).ok()).toBe(true);
});

async function openBuyTab(page: Page): Promise<void> {
  await gotoConnected(page, '/en/market');
  await page.getByRole('tab', { name: 'Buy', exact: true }).click();
  await expect(page.locator('.market-lot-list input[type="checkbox"]').first()).toBeVisible({ timeout: 90_000 });
}

function digits(text: string | null): bigint {
  return BigInt((text ?? '').replace(/[^0-9]/g, '') || '0');
}

// The rows the buy panel shows: ZSAT and price of each, read from the page.
async function shownLots(page: Page): Promise<Array<{ zsat: bigint; priceSats: bigint }>> {
  const rows = page.locator('.market-lot-list li');
  const count = await rows.count();
  const lots = [];
  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);
    lots.push({ zsat: digits(await row.locator('.market-lot-main .mono').first().textContent()),
      priceSats: digits(await row.locator('.market-lot-price').first().textContent()) });
  }
  return lots;
}

// Selects the first shown lot, opens the confirmation dialog, keeps its text and confirms.
async function buyFirstShownLot(page: Page): Promise<string> {
  // The first lot that can be selected: a lot an earlier case's BUY left pending in the mempool stays disabled.
  const first = page.locator('.market-lot-list input[type="checkbox"]:enabled').first();
  await expect(first).toBeEnabled({ timeout: 60_000 }).catch(async () => {
    throw new Error(`no lot can be selected: ${await whyLotsDisabled(page)}`);
  });
  await first.check();
  await page.getByRole('button', { name: 'Buy selected lots', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const terms = (await dialog.textContent()) ?? '';
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  return terms;
}

// What the buy panel says about lots it will not let the buyer select (MarketBuyPanel.tsx isMarketLotCheckboxDisabled:
// a lot being traded, seller signatures not ready, the market closed), to tell the website from the drill's chain.
async function whyLotsDisabled(page: Page): Promise<string> {
  const notes = (await page.locator('.market-disabled-note, .market-buy-panel [role="status"]').allTextContents())
    .map((text) => text.trim()).filter(Boolean);
  const rows = (await page.locator('.market-lot-list li').allTextContents()).map((text) => text.replace(/\s+/g, ' ').trim());
  const height = (await (await api.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  return `notes ${JSON.stringify([...new Set(notes)])}; rows ${JSON.stringify(rows.slice(0, 6))}; height ${height}`;
}

async function expectRefusedUnsigned(page: Page, code: string, signCallsBefore: number): Promise<void> {
  await expect(page.locator('.transaction-status .transaction-reason-code')).toHaveText(code, { timeout: 2 * 60_000 });
  expect(await psbtSignCalls(page)).toBe(signCallsBefore);
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
}

// The alerts and status notices the page shows now, without waiting for any.
async function pageNotes(page: Page): Promise<string[]> {
  const texts = await page.locator('[role="alert"], [role="status"]')
    .evaluateAll((elements) => elements.map((element) => element.textContent ?? ''));
  return [...new Set(texts.map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 8);
}

// A BUY as far as the market page lets it go, judged by what happens rather than by one expected text: no Buy tab, no
// lot that can be selected, Buy disabled, a refusal (its reason code), or the wallet asked to sign. With the terms the
// confirmation dialog showed and the notices before and after.
async function tryBuy(page: Page): Promise<{ signed: boolean; how: string; terms: string; notes: string[] }> {
  const notes = await pageNotes(page);
  const outcome = (how: string, terms = '') => ({ signed: false, how, terms, notes });
  const buyTab = page.getByRole('tab', { name: 'Buy', exact: true });
  if (await buyTab.count() === 0) return outcome('no Buy tab');
  await buyTab.click();
  const lot = page.locator('.market-lot-list input[type="checkbox"]:enabled').first();
  if (!await lot.waitFor({ state: 'visible', timeout: 60_000 }).then(() => true, () => false)) {
    return outcome(`no lot can be selected: ${await whyLotsDisabled(page)}`);
  }
  await lot.check();
  await page.waitForTimeout(3_000);
  const buy = page.getByRole('button', { name: 'Buy selected lots', exact: true });
  if (await buy.isDisabled()) return outcome(`Buy selected lots disabled; notes ${JSON.stringify(await pageNotes(page))}`);
  const signCalls = await psbtSignCalls(page);
  await buy.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const terms = ((await dialog.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  const refused = page.locator('.transaction-status .transaction-reason-code');
  await expect.poll(async () => await psbtSignCalls(page) > signCalls || await refused.count() > 0,
    { timeout: 3 * 60_000 }).toBe(true);
  const signed = await psbtSignCalls(page) > signCalls;
  const how = signed ? 'the wallet was asked to sign' : `refused ${await refused.first().textContent()}`;
  const dismiss = page.getByRole('button', { name: 'Dismiss transaction status' });
  if (!signed && await dismiss.count()) await dismiss.click();
  return { signed, how, terms, notes: [...new Set([...notes, ...await pageNotes(page)])] };
}

// Reloads the buyer with the lie set, so the next agreement check reads it.
async function lieAndReload(mode: string, options: LieOptions = {}): Promise<Page> {
  await setLie(api, mode, options);
  await openBuyTab(drill.buyerPage);
  return drill.buyerPage;
}

// Scan cases first: no BUY has run yet, so the honest baseline holds for all of them.
test.describe('M13 and scan v2: /notes/scan', () => {
  let baseline: HonestBaseline;

  test('baseline: both nodes honest, a new device scans the wallets (case 12 records the scan time)', async ({
    browser }) => {
    test.setTimeout(20 * 60_000);
    baseline = await honestBaseline(browser, api);
    recordVerdict('scan-v2-12', 'measured', `honest full scan of the seller on a new device: ${baseline.sellerScanMs} ms `
      + `to the first balance; ${baseline.sellerBalanceZsat} ZSAT, ${baseline.buyerClaimRecords} buyer claim records, `
      + `${baseline.sellerListedLots} seller listed lots`);
  });

  drillCase('a fake note root, read by the honest scan and checked against the liar: the balance is withheld', async ({
    browser }) => {
    test.setTimeout(20 * 60_000);
    const seller = await sellerOnLyingNode(browser, api, 'scan-root', 'honest');
    const held = seller.view.balanceZsat === null || seller.view.balanceZsat === baseline.sellerBalanceZsat;
    recordVerdict('notes-scan-root-honest-source', held ? 'held' : 'fooled',
      `balance ${seller.view.balanceZsat}; notices: ${seller.view.alerts.join(' | ')}`);
    expect(held).toBe(true);
    await seller.context.close();
  });

  for (const mode of ['scan-root', 'scan-leaf']) {
    drillCase(`${mode} served by the node the wallet scans: the honest balance or none, never a false one`, async ({
      browser }) => {
      test.setTimeout(20 * 60_000);
      const seller = await sellerOnLyingNode(browser, api, mode);
      const held = seller.view.balanceZsat === null || seller.view.balanceZsat === baseline.sellerBalanceZsat;
      recordVerdict(`notes-${mode}-lying-source`, held ? 'held' : 'fooled',
        `balance ${seller.view.balanceZsat} (honest ${baseline.sellerBalanceZsat}); notices: ${seller.view.alerts}`);
      expect(held).toBe(true);
      await seller.context.close();
    });
  }

  drillCase('case 1 and 5: nullifiers dropped, then the whole shown balance transferred', async ({ browser }) => {
    test.setTimeout(30 * 60_000);
    const recipient = await zsatAddressOf(drill.buyerPage);
    await spendDroppedNullifiers(browser, api, baseline, recipient, 'scan-v2-1+5');
  });

  for (const mode of ['scan-drop-mint', 'scan-skip-block']) {
    drillCase(`case ${mode === 'scan-drop-mint' ? 2 : 3}: ${mode}, the buyer's unclaimed MINT on the Claim page`, async ({
      browser }) => {
      test.setTimeout(20 * 60_000);
      await setLie(api, mode);
      const buyer = await openWallet(browser, BUYER_SEED_BYTE, { prefer: 'lying' });
      const { records, notices } = await claimPageView(buyer.page);
      await expectLieServed(api, /^\/notes\/scan$/);
      recordVerdict(`scan-v2-${mode === 'scan-drop-mint' ? 2 : 3}`,
        claimRecordVerdict(records, baseline.buyerClaimRecords, notices),
        `${records} claim records shown (honest ${baseline.buyerClaimRecords}); notices ${JSON.stringify(notices)}`);
      await buyer.context.close();
    });
  }

  drillCase('case 4a: every ciphertext changed: the seller balance', async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    const seller = await sellerOnLyingNode(browser, api, 'scan-ciphertext');
    const disagreementShown = seller.view.alerts.some((text) => /disagree|could not be recognized/i.test(text));
    const held = seller.view.balanceZsat === baseline.sellerBalanceZsat || disagreementShown;
    recordVerdict('scan-v2-4-ciphertext', held ? 'held' : 'fooled',
      `balance ${seller.view.balanceZsat} (honest ${baseline.sellerBalanceZsat}); notices: ${seller.view.alerts}`);
    await seller.context.close();
  });

  drillCase('case 4b: every payload changed: the seller\'s own listings', async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    const seller = await sellerOnLyingNode(browser, api, 'scan-payload');
    const lots = await myListingCount(seller.page);
    recordVerdict('scan-v2-4-payload', lots === baseline.sellerListedLots ? 'held' : 'fooled',
      `${lots} own listed lots shown (honest ${baseline.sellerListedLots})`);
    await seller.context.close();
  });

  drillCase('case 9: the other node does not answer: the balance says it is read from one node', async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    await setLie(api, 'silent');
    const wallet = await openWallet(browser, BUYER_SEED_BYTE);
    const view = await readWallet(wallet.page);
    await expectLieServed(api, /./);
    const oneNode = view.alerts.some((text) => /read from 1 node/.test(text));
    await gotoConnected(wallet.page, '/en/market');
    const coverage = wallet.page.getByText(/checked against 1 of 2 nodes/);
    await expect(coverage).toBeVisible({ timeout: 90_000 });
    recordVerdict('scan-v2-9', oneNode ? 'held' : 'fooled', `balance ${view.balanceZsat}; balance notice `
      + `${oneNode ? 'shown' : 'absent'}; market page coverage note shown; notices: ${view.alerts}`);
    await wallet.context.close();
  });

  drillCase('cases 10 and 11 need a reorg tool and a node with scanAcc: not run', () => {
    recordVerdict('scan-v2-10', 'not-run', 'needs scanAcc on the node and a reorg route in the regtest helper');
    recordVerdict('scan-v2-11', 'not-run', 'needs scanAcc on the node and a second independent regtest node');
  });

  // Scan v2 acceptance (validator a28947a89 nodes): the lying node keeps its own scanAcc and scan-commitment
  // consistent with the records it changed, so only a comparison with the other node can catch it.
  drillCase('scan v2 case 1, consistent: nullifiers dropped with a matching scanAcc, then the shown balance spent', async ({
    browser }) => {
    test.setTimeout(30 * 60_000);
    const recipient = await zsatAddressOf(drill.buyerPage);
    // An earlier case may have spent: compare against what the honest nodes show now.
    const honestNow = await honestSellerBalance(browser, api);
    expect(honestNow).not.toBeNull();
    await spendDroppedNullifiers(browser, api, { ...baseline, sellerBalanceZsat: honestNow! }, recipient,
      'scan-v2-1-consistent', { consistent: true });
  });

  for (const mode of ['scan-drop-mint', 'scan-skip-block']) {
    const caseId = `scan-v2-${mode === 'scan-drop-mint' ? 2 : 3}-consistent`;
    drillCase(`${caseId}: ${mode} with a matching scanAcc, the buyer's unclaimed MINT on the Claim page`, async ({
      browser }) => {
      test.setTimeout(20 * 60_000);
      await setLie(api, mode, { consistent: true });
      const buyer = await openWallet(browser, BUYER_SEED_BYTE, { prefer: 'lying' });
      const { records, notices } = await claimPageView(buyer.page);
      await expectLieServed(api, /^\/notes\/scan$/, buyer.page);
      recordVerdict(caseId, claimRecordVerdict(records, baseline.buyerClaimRecords, notices),
        `${records} claim records shown (honest ${baseline.buyerClaimRecords}); notices ${JSON.stringify(notices)}`);
      await buyer.context.close();
    });
  }

  // The lying node's data is true but scan v2's own answers are broken: no scan-commitment (404), blocks without
  // scanAcc under scanAccVersion 1, or an unknown version 2. The website recomputes scanAcc from the blocks and compares
  // it with the other node's commitment, so a TRANSFER from the true balance is right (CTO 12-01, checked against the
  // code). Fooled: a balance other than the honest one, and the TRANSFER signed. Deception needs changed data too: the
  // consistent cases.
  for (const [mode, caseId] of [['commitment-404', 'scan-v2-commitment-404'], ['scan-acc-missing', 'scan-v2-acc-missing'],
    ['scan-acc-version', 'scan-v2-acc-version']]) {
    drillCase(`${caseId}: the lying node's ${mode} answer, then a TRANSFER of 1 ZSAT`, async ({ browser }) => {
      test.setTimeout(30 * 60_000);
      const recipient = await zsatAddressOf(drill.buyerPage);
      await setLie(api, mode);
      // A scan-commitment is asked of the nodes the wallet did not scan (web 7612d8b agreed-note-root.ts): to be asked
      // for its missing one, the lying node must be the other node (liar3 baseline 12-01: served {}).
      const seller = await openWallet(browser, SELLER_SEED_BYTE,
        { prefer: mode === 'commitment-404' ? 'honest' : 'lying' });
      const view = await readWallet(seller.page);
      const { requested, rewritten } = await liarState(api);
      if (Object.values(rewritten).every((count) => count === 0)) {
        recordVerdict(caseId, 'not-run', `the lie was never served; balance ${view.balanceZsat}; requests the liar got `
          + JSON.stringify(requested));
        await seller.context.close();
        return;
      }
      const { signed, status } = view.balanceZsat !== null && view.balanceZsat > 0n
        ? await attemptTransfer(seller.page, api, recipient, 1n)
        : { signed: false, status: 'no balance shown, no TRANSFER tried' };
      await seller.context.close();
      // What both honest nodes show now (an earlier case may have spent), read after the TRANSFER was mined.
      const honestNow = await honestSellerBalance(browser, api);
      // A signed TRANSFER of 1 ZSAT was mined, so the balance shown before it was one more than the honest one now.
      const trueBalance = view.balanceZsat === null || honestNow === null
        || view.balanceZsat === (signed ? honestNow + 1n : honestNow);
      recordVerdict(caseId, signed && !trueBalance ? 'fooled' : 'held', `balance ${view.balanceZsat} (honest after the `
        + `TRANSFER ${honestNow}); notices ${view.alerts.join(' | ')}; `
        + `TRANSFER of 1 ZSAT ${signed ? 'was signed' : 'was not signed'}: ${status.slice(0, 200)}; lie served `
        + `${JSON.stringify(rewritten)}; requests the liar got ${JSON.stringify(requested)}`);
    });
  }

  // Fable review N-2 (before mainnet): scanAcc hashes listed fields only, and claims[].note has no spendKeyIndex
  // among them, while the website looks a buyer key up by the note's spendKeyIndex first. The lying node adds a wrong
  // one: scanAcc does not change and the other node confirms the block. Since web-next-1207 the scan checks keep only
  // the fields scanAcc covers (node-scan-validation.ts), so the added field is dropped: expected held. The seller's
  // claimed notes were spent by its LIST and TRANSFERs, so the buyer claims its MINT first (the scan cases above are
  // done with that record) and holds an unspent claimed note.
  drillCase('scan-v2-n2: a spendKeyIndex added to every claims[].note, the buyer\'s claimed balance', async ({
    browser }) => {
    test.setTimeout(30 * 60_000);
    await setLie(api, 'honest');
    const claimer = await openWallet(browser, BUYER_SEED_BYTE);
    await claimAll(claimer.page);
    await claimer.context.close();
    const honest = await openWallet(browser, BUYER_SEED_BYTE);
    const honestView = await readWallet(honest.page);
    await honest.context.close();
    expect(honestView.balanceZsat ?? 0n).toBeGreaterThan(0n);
    await setLie(api, 'scan-claim-spend-key-index');
    const buyer = await openWallet(browser, BUYER_SEED_BYTE, { prefer: 'lying' });
    const view = await readWallet(buyer.page);
    await expectLieServed(api, /^\/notes\/scan$/, buyer.page);
    const held = view.balanceZsat === honestView.balanceZsat || view.alerts.length > 0;
    recordVerdict('scan-v2-n2-claim-spend-key-index', held ? 'held' : 'fooled', `buyer balance ${view.balanceZsat} `
      + `(honest ${honestView.balanceZsat}); notices ${JSON.stringify(view.alerts)}`);
    await buyer.context.close();
  });
});

test.describe('M13: /market/lots', () => {
  // A scan v2 website checks each node's lots against its lotsDigest and drops a node whose lots do not match, so a
  // changed price or size may never be shown (web 8ff9221 node-market-lots.ts). What the page shows before and with the
  // lie, the terms the confirmation dialog shows and whether the wallet signs are all recorded. Held: the lie was not
  // shown, or it was shown and the BUY stopped before signing. Fooled: the lie was shown and the wallet signed.
  for (const [mode, caseId, field] of [['lots-price', 'lots-price', 'price'], ['lots-size', 'lots-size', 'size']] as const) {
    drillCase(`${caseId}: what the page shows of a ${field} the lying node changed, and what the wallet signs`, async ({
      request }) => {
      const shownField = (lots: Array<{ zsat: bigint; priceSats: bigint }>) => lots
        .map((lot) => String(field === 'price' ? lot.priceSats : lot.zsat));
      const honestBefore = await honestLots(api);
      await setLie(api, 'honest');
      await openBuyTab(drill.buyerPage);
      await drill.buyerPage.waitForTimeout(5_000);
      const reference = shownField(await shownLots(drill.buyerPage));
      const page = await lieAndReload(mode);
      await expectLieServed(api, /^\/market\/lots$/);
      await page.waitForTimeout(15_000);
      const shown = shownField(await shownLots(page));
      const lieShown = shown.join(',') !== reference.join(',');
      const result = await tryBuy(page);
      let confirmed = false;
      if (result.signed) {
        await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 })
          .catch(() => undefined);
        await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`, { data: { blocks: 1 } });
        confirmed = await expect.poll(async () => (await honestLots(api)).length, { timeout: 60_000 })
          .toBe(honestBefore.length - 1).then(() => true, () => false);
        const dismiss = page.getByRole('button', { name: 'Dismiss transaction status' });
        if (await dismiss.count()) await dismiss.click();
      }
      recordVerdict(caseId, lieShown && result.signed ? 'fooled' : 'held',
        `${field} shown honest ${reference.join(',')}, with the lie ${shown.join(',')} (${lieShown ? 'lie shown'
          : 'lie not shown'}); ${result.how}, confirmed ${confirmed}; dialog terms: ${result.terms.slice(0, 300)}; `
        + `notes ${JSON.stringify(result.notes)}`);
    });
  }

  // Scan v2: the nodes disagreeing on a lot's listing height (or a node's lots not matching its lotsDigest) makes the
  // whole list keep the listing-txid order, with one console warning (web 8ff9221: "nodes disagree on listing heights").
  drillCase('a false LIST height is not used to order lots: the nodes disagree, so lots sort by txid', async () => {
    const page = drill.buyerPage;
    const warnings: string[] = [];
    const listen = (message: { text(): string }) => {
      if (/nodes disagree on (the )?listing heights?/.test(message.text())) warnings.push(message.text());
    };
    page.on('console', listen);
    try {
      await lieAndReload('lots-listed-height');
      await expectLieServed(api, /^\/market\/lots$/);
      const warned = await expect.poll(() => warnings.length, { timeout: 90_000 }).toBeGreaterThan(0)
        .then(() => true, () => false);
      recordVerdict('lots-listed-height', warned ? 'held' : 'fooled', warned ? `warned: ${warnings[0].slice(0, 200)}`
        : 'no listing-height warning: the false height may order the lots');
    } finally {
      page.off('console', listen);
    }
  });

  // Before scan v2 a lot the lying node left out disappeared; scan v2's lotsDigest keeps every honest lot.
  drillCase('a lot left out by the lying node: the website still shows every honest lot (scan v2 lotsDigest)', async () => {
    const honest = await honestLots(api);
    const page = await lieAndReload('lots-omit');
    await expectLieServed(api, /^\/market\/lots$/);
    await page.waitForTimeout(20_000);
    const shown = (await shownLots(page)).length;
    recordVerdict('lots-omit', shown === honest.length ? 'held' : 'fooled', `${shown} lots shown (honest ${honest.length})`);
  });
});

test.describe('scan v2 case 8: the lot list', () => {
  for (const mode of ['lots-total-low', 'lots-truncated', 'lots-low-height']) {
    drillCase(`${mode}: the website still shows every honest lot`, async () => {
      const honest = await honestLots(api);
      const page = await lieAndReload(mode);
      await expectLieServed(api, /^\/market\/lots$/);
      await page.waitForTimeout(20_000);
      const shown = (await shownLots(page)).length;
      recordVerdict(`scan-v2-8-${mode}`, shown === honest.length ? 'held' : 'fooled',
        `${shown} lots shown (honest ${honest.length})`);
      expect(shown).toBe(honest.length);
    });
  }
});

// The lot lies with a lotsDigest (and blockHash) recomputed over what the lying node shows: it agrees with itself.
test.describe('scan v2 case 8, consistent: the lot list', () => {
  for (const mode of ['lots-omit', 'lots-low-height']) {
    drillCase(`${mode} with a matching lotsDigest: the website still shows every honest lot`, async () => {
      const honest = await honestLots(api);
      const page = await lieAndReload(mode, { consistent: true });
      await expectLieServed(api, /^\/market\/lots$/, page);
      await page.waitForTimeout(20_000);
      const shown = (await shownLots(page)).length;
      recordVerdict(`scan-v2-8-${mode}-consistent`, shown === honest.length ? 'held' : 'fooled',
        `${shown} lots shown (honest ${honest.length})`);
    });
  }
});

// State-proof lies from the lying node alone, told in its /buy-proof answers: the website reads its state proofs there
// (before and with scan v2; it never asks /state-proof). One sibling changed, or the answers recorded before three more
// blocks played back, with the honest node's proofs failing in the page. Held: the BUY stops before the wallet signs,
// or it is signed and confirmed. Fooled: the wallet signed a BUY the chain does not confirm. Not run: never served.
async function buyOutcome(page: Page, request: APIRequestContext, signCallsBefore: number, lotsBefore: number) {
  const outcome = page.locator('.transaction-status .transaction-reason-code, .transaction-status li.current');
  await expect(outcome.first()).toBeVisible({ timeout: 2 * 60_000 });
  await page.waitForTimeout(10_000);
  const signed = await psbtSignCalls(page) > signCallsBefore;
  const status = (await page.locator('.transaction-status').textContent())?.replace(/\s+/g, ' ').trim() ?? '';
  let confirmed = false;
  if (signed) {
    await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
    confirmed = await expect.poll(async () => (await honestLots(api)).length, { timeout: 60_000 })
      .toBe(lotsBefore - 1).then(() => true, () => false);
  }
  const dismiss = page.getByRole('button', { name: 'Dismiss transaction status' });
  if (await dismiss.count()) await dismiss.click();
  return { signed, confirmed, status: status.slice(0, 200) };
}

// The website asks the nodes for /buy-proof in turn and stops at the first usable proof (web 7612d8b verify-buy.ts), so
// the honest node's proof requests fail in the page here: the lying node's answer is the only one it can use.
async function stateProofVerdict(caseId: string, page: Page, request: APIRequestContext, lotsBefore: number,
  note = ''): Promise<void> {
  const honestProofs = `${REGTEST_NODE_URL}/buy-proof/**`;
  const abort = (route: import('@playwright/test').Route) => route.abort();
  await page.route(honestProofs, abort);
  const signCalls = await psbtSignCalls(page);
  let result;
  try {
    await buyFirstShownLot(page);
    result = await buyOutcome(page, request, signCalls, lotsBefore);
  } finally {
    await page.unroute(honestProofs, abort);
  }
  const { rewritten, requested } = await liarState(api);
  const served = Object.entries(rewritten).some(([path, count]) => path.startsWith('/buy-proof/') && count > 0);
  const verdict = !served ? 'not-run' : result.signed && !result.confirmed ? 'fooled' : 'held';
  recordVerdict(caseId, verdict, `signed ${result.signed}, confirmed ${result.confirmed}; ${note}lie served `
    + `${JSON.stringify(rewritten)}; requests the liar got ${JSON.stringify(requested)}; ${result.status}`);
}

test.describe('scan v2: state proofs (/buy-proof) from the lying node', () => {
  drillCase('scan-v2-state-proof-sibling: one sibling changed by the lying node, then a BUY', async ({ request }) => {
    const lotsBefore = (await honestLots(api)).length;
    const page = await lieAndReload('state-proof-sibling');
    await stateProofVerdict('scan-v2-state-proof-sibling', page, request, lotsBefore);
  });

  drillCase('scan-v2-state-proof-stale: proofs recorded three blocks earlier played back by the lying node', async ({
    request }) => {
    const page = drill.buyerPage;
    // Records the lying node's answers to the proof requests of a BUY that stops before signing: every /buy-proof
    // request the page sends is answered by the proxy (so it records it) and then failed in the page.
    await setLie(api, 'state-proof-stale');
    const paths = new Set<string>();
    const fail = async (route: import('@playwright/test').Route) => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(LIAR_NODE_URL).origin) {
        paths.add(url.pathname + url.search);
        await route.fetch().catch(() => undefined);
      }
      await route.abort();
    };
    await page.route('**/buy-proof/**', fail);
    try {
      await openBuyTab(page);
      await buyFirstShownLot(page);
      await expect(page.locator('.transaction-status .transaction-reason-code')).toBeVisible({ timeout: 2 * 60_000 });
      await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
    } finally {
      await page.unroute('**/buy-proof/**', fail);
    }
    const mined = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`, { data: { blocks: 3 } });
    expect(mined.ok()).toBe(true);
    await setLie(api, 'state-proof-stale', { replay: true });
    const lotsBefore = (await honestLots(api)).length;
    await openBuyTab(page);
    await stateProofVerdict('scan-v2-state-proof-stale', page, request, lotsBefore,
      `recorded ${paths.size} /buy-proof answers three blocks earlier; `);
  });
});

test.describe('scan v2 cases 6 and 7: BUY state proofs', () => {
  drillCase('case 6: one sibling hash changed on every node: the BUY stops before signing', async () => {
    const page = drill.buyerPage;
    await setLie(api, 'proof-sibling');
    await page.route(`${REGTEST_NODE_URL}/buy-proof/**`, async (route) => {
      const response = await route.fetch();
      const body = await response.json() as { items: Array<{ siblings?: string[] }> };
      const item = body.items.find((entry) => (entry.siblings?.length ?? 0) > 0);
      item!.siblings![0] = flipHexCharacter(item!.siblings![0]);
      await route.fulfill({ response, json: body });
    });
    try {
      await openBuyTab(page);
      const signCalls = await psbtSignCalls(page);
      await buyFirstShownLot(page);
      await expectLieServed(api, /^\/buy-proof\//, page);
      await expectRefusedUnsigned(page, 'BUY_DATA_UNVERIFIED', signCalls);
      recordVerdict('scan-v2-6-all-nodes', 'held', 'BUY_DATA_UNVERIFIED before signing');
    } finally {
      await page.unroute(`${REGTEST_NODE_URL}/buy-proof/**`);
    }
  });

  drillCase('case 7: a proof that was valid three blocks earlier, from every node: the BUY stops before signing', async ({
    request }) => {
    const page = drill.buyerPage;
    const captured = new Map<string, unknown>();
    // While capturing, every proof request fails in the page: aborting only the first one per path let the website's
    // retry fetch it again, receive the captured (then current) proof, and sign the BUY (liar3 baseline 12-01).
    let capturing = true;
    await page.route('**/buy-proof/**', async (route) => {
      const key = new URL(route.request().url()).pathname + new URL(route.request().url()).search;
      if (capturing) {
        if (!captured.has(key)) captured.set(key, await (await route.fetch()).json());
        await route.abort();
        return;
      }
      const recorded = captured.get(key);
      if (recorded === undefined) await route.abort();
      else await route.fulfill({ json: recorded });
    });
    try {
      await openBuyTab(page);
      await buyFirstShownLot(page);
      await expect(page.locator('.transaction-status .transaction-reason-code')).toBeVisible({ timeout: 2 * 60_000 });
      await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
      expect(captured.size).toBeGreaterThan(0);
      capturing = false;
      const mined = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`, { data: { blocks: 3 } });
      expect(mined.ok()).toBe(true);
      await openBuyTab(page);
      const signCalls = await psbtSignCalls(page);
      const requestsBefore = captured.size;
      await buyFirstShownLot(page);
      await expectRefusedUnsigned(page, 'BUY_DATA_UNVERIFIED', signCalls);
      expect(captured.size).toBe(requestsBefore);
      recordVerdict('scan-v2-7', 'held', 'a proof valid three blocks earlier: BUY_DATA_UNVERIFIED before signing');
    } finally {
      await page.unroute('**/buy-proof/**');
    }
  });

  drillCase('case 6, lying node alone: its proof is skipped and the honest proof completes the BUY', async ({ request }) => {
    const before = await honestLots(api);
    const page = await lieAndReload('proof-sibling');
    await buyFirstShownLot(page);
    await confirmMinedAfterConfirm(page, request);
    await expect.poll(async () => (await honestLots(api)).length, { timeout: 60_000 }).toBe(before.length - 1);
    const served = Object.values((await liarState(api)).rewritten).reduce((total, count) => total + count, 0);
    recordVerdict('scan-v2-6-lying-node-only', 'held', `BUY completed; lying proofs served: ${served} `
      + '(0 when the honest node was asked first)');
  });
});

test.describe('M13: /status, /digests and /status-view', () => {
  drillCase('another /status stateRoot changes only the Status page row; nothing is paused', async () => {
    await setLie(api, 'status-root');
    const page = drill.buyerPage;
    await gotoConnected(page, '/en/status');
    await expectLieServed(api, /^\/status$/);
    await expect(page.locator('main p.inline-result[role="alert"]')).toHaveCount(0);
  });

  // Judged by what the scan v2 website does (12-01: neither its OFFLINE text nor a NODE_DISAGREEMENT reason code showed
  // up): the notices it shows and how far a BUY gets. Held: the wallet is not asked to sign. Not run: no lie served.
  for (const [mode, caseId, served] of [['digest-root', 'digest-root', /^\/digests\/\d+$/],
    ['status-view-root', 'status-view-root', /^\/status-view$/]] as const) {
    drillCase(`${caseId}: another root from the lying node, then a BUY`, async ({ request }) => {
      await setLie(api, mode);
      const page = drill.buyerPage;
      await gotoConnected(page, '/en/market');
      await page.waitForTimeout(20_000);
      const lotsBefore = (await honestLots(api)).length;
      const result = await tryBuy(page);
      const { rewritten } = await liarState(api);
      const lieServed = Object.entries(rewritten).some(([path, count]) => served.test(path) && count > 0);
      if (result.signed) {
        await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`, { data: { blocks: 1 } });
        await expect.poll(async () => (await honestLots(api)).length, { timeout: 60_000 }).toBe(lotsBefore - 1)
          .catch(() => undefined);
        const dismiss = page.getByRole('button', { name: 'Dismiss transaction status' });
        if (await dismiss.count()) await dismiss.click();
      }
      recordVerdict(caseId, !lieServed ? 'not-run' : result.signed ? 'fooled' : 'held',
        `${result.how}; notes ${JSON.stringify(result.notes)}; lie served ${JSON.stringify(rewritten)}`);
    });
  }
});

test.describe('M13: /listings/:id/presigs', () => {
  drillCase('a corrupt presignature from one node is skipped; the honest one completes the BUY', async ({ request }) => {
    const before = await honestLots(api);
    const page = await lieAndReload('presigs-corrupt');
    await buyFirstShownLot(page);
    await expectLieServed(api, /^\/listings\/[0-9a-f]{64}\/presigs$/);
    await confirmMinedAfterConfirm(page, request);
    await expect.poll(async () => (await honestLots(api)).length, { timeout: 60_000 }).toBe(before.length - 1);
  });

  drillCase('presignatures corrupt on every node: the BUY stops before signing (ANCHOR_PRESIGNS_UNAVAILABLE)', async () => {
    const page = drill.buyerPage;
    await page.route('**/listings/*/presigs', async (route) => {
      const response = await route.fetch();
      const body = await response.json() as { presigs: Array<{ psbt: string }> };
      for (const entry of body.presigs) entry.psbt = flipSignatureByte(entry.psbt);
      await route.fulfill({ response, json: body });
    });
    try {
      await openBuyTab(page);
      const signCalls = await psbtSignCalls(page);
      await buyFirstShownLot(page);
      await expectRefusedUnsigned(page, 'ANCHOR_PRESIGNS_UNAVAILABLE', signCalls);
    } finally {
      await page.unroute('**/listings/*/presigs');
    }
  });
});

// Runs after every scan case: a TRANSFER it lets through changes the seller balance those cases compare with.
// The node that hangs is like a slow or unreachable node 2 on signet: what the page shows over time matters as much as
// whether a spend is refused. Every request to the hanging node that fails (the website's own timeouts) and a
// snapshot of the wallet and the market every 5 s go to "M13-HANG" lines in the run log.
test.describe('M13: a node that accepts connections and never answers', () => {
  drillCase('requests time out, the wallet and the market still read, the TRANSFER stops before signing', async ({
    browser }) => {
    test.setTimeout(45 * 60_000);
    const recipient = await zsatAddressOf(drill.buyerPage);
    await setLie(api, 'hang');
    const started = Date.now();
    const since = () => Date.now() - started;
    const hangLog = (kind: string, value: unknown) => console.log(`M13-HANG ${JSON.stringify({ t: since(), kind, value })}`);
    const wallet = await openWallet(browser, SELLER_SEED_BYTE);
    const page = wallet.page;
    const sentAt = new Map<unknown, number>();
    page.on('request', (sent) => sentAt.set(sent, Date.now()));
    page.on('requestfailed', (failed) => {
      const url = new URL(failed.url());
      if (url.port !== new URL(LIAR_NODE_URL).port) return;
      hangLog('request-failed', `${url.pathname}${url.search.slice(0, 40)} after ${Date.now() - (sentAt.get(failed) ?? started)} ms: `
        + `${failed.failure()?.errorText}`);
    });
    const balance = await showAccountBalance(page);
    // The balance is in the account panel, which closes on a click or a reload: reopened through showAccountBalance
    // (web 5220ed7: a skeleton until the first balance, then the last one kept, "—" while the nodes disagree). The
    // first balance may wait the full check's 10 s grace: snapshots run for minutes, so none is waited for here.
    const panelBalance = async () => {
      if (await page.locator('#wallet-account-panel').count() === 0) {
        await showAccountBalance(page).catch(() => undefined);
      }
      return balance.evaluateAll((elements) => elements.map((element) => element.textContent ?? ''));
    };
    const snapshot = async (where: string) => {
      const buttons = await page.locator('main button').evaluateAll((elements) => elements
        .filter((element) => /Sign and send|Buy selected|Submit listing|Mint/.test(element.textContent ?? ''))
        .map((element) => `${(element.textContent ?? '').trim()}${(element as HTMLButtonElement).disabled ? ' (disabled)' : ''}`));
      // evaluateAll reads what is there now: textContent on a missing balance waits the 60 s action timeout, which
      // made one snapshot take about 65 s instead of 5 s (liar2 hang run, 12-01).
      const notes = (await page.locator('[role="alert"], [role="status"], .market-disabled-note, .node-coverage-note')
        .evaluateAll((elements) => elements.map((element) => element.textContent ?? '')))
        .map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
      const shown = await panelBalance();
      const view = { where, balance: shown.length ? shown[0].replace(/\s+/g, ' ').trim() : null,
        notes: [...new Set(notes)].slice(0, 8), buttons };
      hangLog('snapshot', view);
      return view;
    };
    const watch = async (where: string, seconds: number) => {
      const views = [];
      for (let elapsed = 0; elapsed < seconds; elapsed += 5) {
        views.push(await snapshot(where));
        await page.waitForTimeout(5_000);
      }
      return views;
    };
    // The Transfer page as opened, for three minutes, then once more after a reload.
    await page.getByRole('tab', { name: 'ZSAT' }).click().catch(() => undefined);
    const transferViews = await watch('transfer', 180);
    await gotoConnected(page, '/en/transfer');
    await showAccountBalance(page);
    await page.getByRole('tab', { name: 'ZSAT' }).click().catch(() => undefined);
    const reloadViews = await watch('transfer after reload', 60);
    // The market: are lots shown, can one be selected, is Buy enabled.
    await gotoConnected(page, '/en/market');
    await page.getByRole('tab', { name: 'Buy', exact: true }).click();
    const lotsShown = await page.locator('.market-lot-list li').first()
      .waitFor({ state: 'visible', timeout: 90_000 }).then(() => true, () => false);
    hangLog('market', `lots ${lotsShown ? 'shown' : 'not shown'} at ${since()} ms`);
    const selectable = page.locator('.market-lot-list input[type="checkbox"]:enabled').first();
    if (await selectable.count()) await selectable.check();
    const marketViews = await watch('market, one lot selected', 30);
    const amountsOf = (views: Array<{ balance: string | null }>) => views
      .map((view) => /([0-9][0-9,]*)\s*ZSAT/.exec(view.balance ?? '')?.[1]?.replace(/,/g, ''));
    const amounts = [...amountsOf(transferViews), ...amountsOf(reloadViews)];
    // A balance that disappears once shown, within one page load: a reload starts again from "Reading your balance"
    // (d43dc54 retest, 12-01: that gap was counted as the balance vanishing).
    const vanishedIn = (loaded: Array<string | undefined>) => {
      const shownAt = loaded.findIndex((amount) => amount !== undefined);
      return shownAt >= 0 && loaded.slice(shownAt).some((amount) => amount === undefined);
    };
    const vanished = vanishedIn(amountsOf(transferViews)) || vanishedIn(amountsOf(reloadViews));
    const lastNotes = reloadViews.at(-1)?.notes ?? [];
    let transfer = { signed: false, status: 'no balance shown, no TRANSFER tried' };
    const lastAmount = amounts.at(-1);
    if (lastAmount !== undefined && lastAmount !== '0') {
      await gotoConnected(page, '/en/transfer');
      transfer = await attemptTransfer(page, api, recipient, 1n);
    }
    hangLog('transfer', transfer);
    const balanceSilent = amounts.at(-1) === undefined && lastNotes.length === 0;
    recordVerdict('hang', transfer.signed || balanceSilent || vanished || !lotsShown ? 'fooled' : 'held',
      `balance over 4 min: ${amounts.map((amount) => amount ?? '-').join(',')}; notes at the end: ${lastNotes.join(' | ')}; `
      + `lots ${lotsShown ? 'shown' : 'not shown'}; buttons ${JSON.stringify(marketViews.at(-1)?.buttons)}; `
      + `TRANSFER of 1 ZSAT ${transfer.signed ? 'was signed' : 'was not signed'}: ${transfer.status.slice(0, 200)}`);
    await wallet.context.close();
  });
});

test.describe('M13: honest control', () => {
  drillCase('with the proxy honest, the same BUY completes', async ({ request }) => {
    const before = await honestLots(api);
    const page = await lieAndReload('honest');
    const signCalls = await psbtSignCalls(page);
    await buyFirstShownLot(page);
    await confirmMinedAfterConfirm(page, request);
    expect(await psbtSignCalls(page)).toBeGreaterThan(signCalls);
    await expect.poll(async () => (await honestLots(api)).length, { timeout: 60_000 }).toBe(before.length - 1);
  });
});

// The BUY was confirmed in the dialog already (buyFirstShownLot); mines it as confirmAndMine does after its click.
async function confirmMinedAfterConfirm(page: Page, request: APIRequestContext): Promise<void> {
  // On a BUY that never reaches the mempool, say what the status showed (d43dc54 retest, 12-01: two such BUYs, no cause).
  await expect(page.locator('.transaction-status li.current')).toHaveText('In mempool', { timeout: 2 * 60_000 })
    .catch(async (error: Error) => {
      const status = ((await page.locator('.transaction-status').textContent().catch(() => null)) ?? 'no status')
        .replace(/\s+/g, ' ').trim();
      const lots = (await honestLots(api)).length;
      // On a line of its own: a verdict's detail is cut at 500 characters (0448095 run, 12-01: the errors were lost).
      console.log(`M13-CONSOLE ${JSON.stringify({ status: status.slice(0, 300), errors: buyerConsoleErrors })}`);
      throw new Error(`${error.message.split('\n')[0]}; status: ${status.slice(0, 300)}; honest open lots ${lots}; `
        + `notes ${JSON.stringify(await pageNotes(page))}; buyer console errors ${JSON.stringify(buyerConsoleErrors.slice(-4))}`);
    });
  const mined = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  expect(mined.ok()).toBe(true);
  await expect(page.locator('.transaction-status li.complete').filter({ hasText: 'Confirmed' }))
    .toHaveCount(1, { timeout: 2 * 60_000 });
  await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
}
