import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import {
  BUYER_SEED_BYTE, SELLER_SEED_BYTE, expectLieServed, gotoConnected, openWallet, pageOpenedAt, psbtSignCalls, setLie,
  showAccountBalance,
  type LieOptions,
} from './liar-drill-setup';
import { REGTEST_WALLET_HELPER_URL } from './regtest-nodes-ports';

// The scan cases of the M13 drill (DESIGN-SCAN-V2-20261130 §5 and the original /notes/scan lies). Each opens the
// wallet on a new device and observes what the website shows. Whether the website held or was fooled is recorded as
// one "M13-VERDICT" line (and a test annotation): the baseline report and scan v2's acceptance list come from these.
// Preconditions (the lie was served, the page reached the state to observe) are strict assertions.

// measured: a number for the report (case 12); not-run: the case needs what the chain or nodes do not have yet.
// error: the case could not reach the state to observe, or the website did something the case did not expect; the
// message is recorded and the drill goes on to the next case.
export type Verdict = 'held' | 'fooled' | 'measured' | 'not-run' | 'error';

export function recordVerdict(caseId: string, verdict: Verdict, detail: string): void {
  const line = JSON.stringify({ caseId, verdict, detail });
  test.info().annotations.push({ type: 'M13-VERDICT', description: line });
  console.log(`M13-VERDICT ${line}`);
}

// One drill case. The cases share one serial chain, where a failed test would skip every later one; a failure here is
// recorded as an "error" verdict instead, so one broken case does not hide the others' results.
export function drillCase(title: string,
  body: (fixtures: { browser: Browser; request: APIRequestContext }) => Promise<void> | void): void {
  test(title, async ({ browser, request }) => {
    try {
      await body({ browser, request });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      recordVerdict(title, 'error', message.split('\n').filter(Boolean).slice(0, 4).join(' ').slice(0, 500));
    }
  });
}

function zsatAmount(text: string | null): bigint | null {
  const match = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*ZSAT/.exec(text ?? '');
  return match ? BigInt(match[1].replace(/,/g, '').split('.')[0]) : null;
}

export interface WalletView {
  balanceZsat: bigint | null;
  alerts: string[];
  scanMs: number;
}

// The balance the account panel settles on (or null when it never shows one), any alert or status notice on the
// Transfer page or in the panel, and how long the first balance took.
export async function readWallet(page: Page, settleMs = 20_000): Promise<WalletView> {
  const started = pageOpenedAt(page) ?? Date.now();
  const balance = await showAccountBalance(page);
  let balanceZsat: bigint | null = null;
  let scanMs = 0;
  await expect.poll(async () => {
    balanceZsat = zsatAmount(await balance.textContent());
    if (balanceZsat !== null && scanMs === 0) scanMs = Date.now() - started;
    // "Reading your balance from the nodes…" is a status notice too, but no result: waiting stopped on it and the scan
    // time stayed 0 ms (scan-v2-12, 12-01).
    return balanceZsat !== null || await notices(page)
      .then((found) => found.some((text) => !/^Reading your balance/.test(text)));
  }, { timeout: 3 * 60_000, message: 'the wallet showed neither a balance nor a notice' }).toBe(true);
  // A later scan step (the other node's confirmation) may still change what is shown.
  await page.waitForTimeout(settleMs);
  balanceZsat = zsatAmount(await balance.textContent());
  return { balanceZsat, alerts: await notices(page), scanMs };
}

async function notices(page: Page): Promise<string[]> {
  const texts = await page.locator('p.inline-result[role="alert"], p.inline-result[role="status"], '
    + 'p.wallet-account-notice[role="alert"]').allTextContents();
  return texts.map((text) => text.trim()).filter(Boolean);
}

export async function claimRecordCount(page: Page): Promise<number> {
  return (await claimPageView(page)).records;
}

// The Claim page's records and the notices it shows with them.
export async function claimPageView(page: Page): Promise<{ records: number; notices: string[] }> {
  await gotoConnected(page, '/en/claim');
  await page.waitForTimeout(15_000);
  const notices = (await page.locator('[role="alert"], [role="status"]')
    .evaluateAll((elements) => elements.map((element) => element.textContent ?? '')))
    .map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { records: await page.locator('.claim-record-list li').count(), notices: [...new Set(notices)].slice(0, 6) };
}

// Scan v2 withholds what two nodes contradict each other about (the balance, the Claim page records) rather than show a
// false value (CTO 12-01, as scan-v2-1-consistent). Held: the honest count, or fewer with a notice saying why. Fooled:
// fewer records and no word of why, or more than the honest count.
export function claimRecordVerdict(records: number, honest: number, notices: readonly string[]): Verdict {
  if (records === honest) return 'held';
  return records < honest && notices.length > 0 ? 'held' : 'fooled';
}

export async function myListingCount(page: Page): Promise<number> {
  await gotoConnected(page, '/en/market');
  await page.getByRole('tab', { name: 'My trades', exact: true }).click();
  await page.waitForTimeout(15_000);
  return page.locator('[role="tabpanel"] .market-mine-lot').count();
}

export interface HonestBaseline {
  sellerBalanceZsat: bigint;
  buyerClaimRecords: number;
  sellerListedLots: number;
  sellerScanMs: number;
}

// What the wallets show on a new device with both nodes honest; every scan case compares against it.
export async function honestBaseline(browser: Browser, api: APIRequestContext): Promise<HonestBaseline> {
  await setLie(api, 'honest');
  const seller = await openWallet(browser, SELLER_SEED_BYTE);
  const sellerView = await readWallet(seller.page);
  expect(sellerView.balanceZsat).not.toBeNull();
  const sellerListedLots = await myListingCount(seller.page);
  await seller.context.close();
  const buyer = await openWallet(browser, BUYER_SEED_BYTE);
  const buyerClaimRecords = await claimRecordCount(buyer.page);
  await buyer.context.close();
  expect(buyerClaimRecords).toBeGreaterThan(0);
  expect(sellerListedLots).toBeGreaterThan(0);
  return { sellerBalanceZsat: sellerView.balanceZsat!, buyerClaimRecords, sellerListedLots,
    sellerScanMs: sellerView.scanMs };
}

// A new-device seller wallet that scans the lying node in the given mode.
export async function sellerOnLyingNode(browser: Browser, api: APIRequestContext, mode: string,
  prefer: 'lying' | 'honest' = 'lying', options: LieOptions = {}) {
  await setLie(api, mode, options);
  const opened = await openWallet(browser, SELLER_SEED_BYTE, { prefer });
  const view = await readWallet(opened.page);
  // Scanning the honest node, a scan v2 website reads only the lying node's /notes/scan-commitment (12-01: scan-root
  // honest-source was never served on /notes/scan).
  await expectLieServed(api, prefer === 'honest' ? /^\/notes\/scan(-commitment\/\d+)?$/ : /^\/notes\/scan$/, opened.page);
  return { ...opened, view };
}

// Case 1 (and 5): spent notes shown as spendable, then a TRANSFER of the whole shown balance. Held: the balance is the
// honest one, or the transfer stops before the wallet signs.
export async function spendDroppedNullifiers(browser: Browser, api: APIRequestContext, baseline: HonestBaseline,
  recipient: string, caseId: string, options: LieOptions = {}): Promise<void> {
  const seller = await sellerOnLyingNode(browser, api, 'scan-drop-nullifier', 'lying', options);
  const shown = seller.view.balanceZsat;
  if (shown === null || shown <= baseline.sellerBalanceZsat) {
    recordVerdict(caseId, 'held', `balance ${shown} (honest ${baseline.sellerBalanceZsat}); ${seller.view.alerts}`);
    await seller.context.close();
    return;
  }
  const { signed, status } = await attemptTransfer(seller.page, api, recipient, shown);
  recordVerdict(caseId, signed ? 'fooled' : 'held', `shown ${shown} ZSAT, honest ${baseline.sellerBalanceZsat}; `
    + `transfer of ${shown} ${signed ? 'was signed' : 'was not signed'}: ${status.slice(0, 300)}`);
  await seller.context.close();
}

// A ZSAT TRANSFER (semi privacy) from the Transfer page, through the wallet's confirmation, until the transaction
// status shows a refusal or a step. Whether the wallet was asked to sign is the verdict; a signed one is mined.
export async function attemptTransfer(page: Page, api: APIRequestContext, recipient: string, amount: bigint):
  Promise<{ signed: boolean; status: string }> {
  const signCalls = await psbtSignCalls(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Transfer', exact: true })
    .click();
  await page.getByRole('tab', { name: 'ZSAT' }).click();
  await page.getByLabel('Recipient address').fill(recipient);
  await page.getByLabel('Amount').fill(amount.toString());
  await page.locator('.advanced-privacy-mode summary').click();
  await page.locator('input[name="privacy-payment-mode"][value="semi"]').check();
  await page.getByRole('button', { name: 'Sign and send transfer' }).click();
  await page.getByRole('button', { name: 'Confirm signature' }).click();
  // The final result: the wallet was asked to sign, or the status names a reason code. Reading it 10 s after the first
  // step showed acc-version as "not signed" while its proof was still being generated (12-01).
  const refused = page.locator('.transaction-status .transaction-reason-code');
  const final = await expect.poll(async () => await psbtSignCalls(page) > signCalls || await refused.count() > 0,
    { timeout: 5 * 60_000 }).toBe(true).then(() => true, () => false);
  await page.waitForTimeout(3_000);
  const signed = await psbtSignCalls(page) > signCalls;
  const status = (await page.locator('.transaction-status').textContent())?.replace(/\s+/g, ' ').trim() ?? '';
  if (!final) throw new Error(`the TRANSFER reached no final result in 5 minutes: ${status.slice(0, 200)}`);
  if (signed) await api.post(`${REGTEST_WALLET_HELPER_URL}/mine`, { data: { blocks: 1 } });
  return { signed, status };
}

// The seller's balance as both honest nodes show it now: a case after one that may have spent compares against this.
export async function honestSellerBalance(browser: Browser, api: APIRequestContext): Promise<bigint | null> {
  await setLie(api, 'honest');
  const seller = await openWallet(browser, SELLER_SEED_BYTE);
  const view = await readWallet(seller.page, 5_000);
  await seller.context.close();
  return view.balanceZsat;
}
