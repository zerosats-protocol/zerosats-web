import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { openWallet, psbtSignCalls, setLie, showAccountBalance, zsatAddressOf } from './helpers/liar-drill-setup';
import { attemptTransfer, readWallet } from './helpers/liar-scan-cases';
import { claimAll, mineToHeight, mintShares } from './helpers/regtest-nodes-flow-helpers';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './helpers/regtest-nodes-ports';
import { createTaprootTestWallet } from './helpers/taproot-test-wallet';

// Scan v2, item 7 (CTO 2026-11-30, decision 2): the regtest-liar build is configured with two nodes, the honest regtest
// node and the proxy in front of it (scripts/e2e-liar-proxy.mjs). While both answer, a MINT and a TRANSFER are signed.
// While the proxy answers nothing (mode "silent"), the wallet still shows its balance from the one node left, but a
// MINT and a TRANSFER stop before the wallet is asked to sign anything.
test.describe.configure({ mode: 'serial', timeout: 10 * 60_000 });

const SEED_BYTE = 63;
const RECIPIENT_SEED_BYTE = 64;
const HELD_BACK = /^(MINT_SCAN_UNCONFIRMED|SINGLE_NODE_SPEND_BLOCKED)$/;
let api: APIRequestContext;
let page: Page;
let closeContext: () => Promise<void>;

test.beforeAll(async ({ browser, playwright }) => {
  api = await playwright.request.newContext();
  await setLie(api, 'honest');
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(SEED_BYTE));
  const funded = await api.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: [5_000_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  const opened = await openWallet(browser, SEED_BYTE);
  page = opened.page;
  closeContext = () => opened.context.close();
});

test.afterAll(async () => {
  await closeContext?.();
  await api?.dispose();
});

test.afterEach(async () => {
  await setLie(api, 'honest');
});

// The wallet on a new device (no scan cursor) while the proxy answers nothing.
async function walletWithOneNodeLeft(browser: Parameters<typeof openWallet>[0]) {
  await setLie(api, 'silent');
  return openWallet(browser, SEED_BYTE);
}

test('with both nodes answering, a MINT is signed', async () => {
  await mintShares(page, 2, 20);
});

test('with one node silent, a MINT stops before the wallet signs', async ({ browser }) => {
  const silent = await walletWithOneNodeLeft(browser);
  try {
    await silent.page.getByRole('navigation', { name: 'Mobile navigation' })
      .getByRole('link', { name: 'Mint', exact: true }).click();
    await silent.page.locator('#mint-units').fill('20');
    await silent.page.getByRole('button', { name: 'Review mint' }).click();
    await silent.page.getByRole('button', { name: 'Sign and send the mint transaction' }).click();
    await silent.page.getByRole('button', { name: 'Confirm signature' }).click();
    await expect(silent.page.locator('.transaction-status .transaction-reason-code')).toHaveText(HELD_BACK,
      { timeout: 3 * 60_000 });
    expect(await psbtSignCalls(silent.page)).toBe(0);
  } finally {
    await silent.context.close();
  }
});

test('with both nodes answering, a TRANSFER is signed', async ({ browser }) => {
  // Mining to the mint close (about 12,000 regtest blocks) takes 20 to 30 minutes, as in the regtest-nodes specs that
  // do it; the describe's 10 minutes stopped this case inside mineToHeight (run on b0be86a, 12-01).
  test.setTimeout(60 * 60_000);
  const closeHeight = (await (await api.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(api, closeHeight);
  await claimAll(page);
  const recipient = await openWallet(browser, RECIPIENT_SEED_BYTE);
  const address = await zsatAddressOf(recipient.page);
  await recipient.context.close();
  expect((await attemptTransfer(page, api, address, 1n)).signed).toBe(true);
});

test('with one node silent, the balance is shown but a TRANSFER stops before the wallet signs', async ({ browser }) => {
  const recipient = await openWallet(browser, RECIPIENT_SEED_BYTE);
  const address = await zsatAddressOf(recipient.page);
  await recipient.context.close();
  const silent = await walletWithOneNodeLeft(browser);
  try {
    const view = await readWallet(silent.page);
    expect(view.balanceZsat).not.toBeNull();
    const { signed, status } = await attemptTransfer(silent.page, api, address, 1n);
    expect(signed).toBe(false);
    expect(status).toContain('SINGLE_NODE_SPEND_BLOCKED');
  } finally {
    await silent.context.close();
  }
});

// Seventeenth Fable review, hung node (fix list item 7): the proxy accepts every request and never answers. The full
// check stops waiting for it 10 s after the honest node answers (FULL_CHECK_GRACE_MS), so the balance is read from the
// honest node alone. The transfer page says so and that spends wait; across the 15 s refreshes the balance is kept,
// not cleared back to "reading"; a TRANSFER stops before the wallet signs.
test('with one node hanging, the transfer page keeps the balance, says spends wait, and a TRANSFER stops', async ({
  browser }) => {
  test.setTimeout(20 * 60_000);
  const recipient = await openWallet(browser, RECIPIENT_SEED_BYTE);
  const address = await zsatAddressOf(recipient.page);
  await recipient.context.close();
  await setLie(api, 'hang');
  const hung = await openWallet(browser, SEED_BYTE);
  try {
    const notices = hung.page.locator('main p.inline-result[role="status"], main p.inline-result[role="alert"]');
    const read = async () => (await notices.evaluateAll((elements) => elements.map((element) => element.textContent
      ?? ''))).join(' | ');
    const oneNode = /Balance read from 1 node.*sending, minting and buying wait/;
    const started = Date.now();
    await expect.poll(read, { timeout: 5 * 60_000, intervals: [2_000] }).toMatch(oneNode);
    console.log(`hang: one-node notice after ${Date.now() - started} ms`);
    // Two snapshot refreshes: the read keeps the last balance, so neither "reading" nor a failure comes back.
    for (let sample = 0; sample < 20; sample += 1) {
      await hung.page.waitForTimeout(2_000);
      const shown = await read();
      expect(shown, `sample ${sample}`).not.toMatch(/Reading your balance|could not be read/);
    }
    // M13 on 8ff9221: the account panel went back to its skeleton on every refresh. It keeps the balance now.
    const panelBalance = await showAccountBalance(hung.page);
    await expect(panelBalance).toContainText('ZSAT', { timeout: 2 * 60_000 });
    for (let sample = 0; sample < 12; sample += 1) {
      await hung.page.waitForTimeout(2_500);
      const shown = await panelBalance.evaluateAll((elements) => elements.map((element) => element.textContent ?? ''));
      expect(shown.join(''), `panel sample ${sample}`).toContain('ZSAT');
    }
    await hung.page.locator('.wallet-account-trigger').click();
    const signCalls = await psbtSignCalls(hung.page);
    const transferStarted = Date.now();
    const { signed } = await attemptTransfer(hung.page, api, address, 1n);
    expect(signed).toBe(false);
    // attemptTransfer reads the status 10 s after the first step shows; with a hanging node each full check waits its
    // 10 s grace, and an unconfirmed scan is read once more first (readNodeWalletSpendState), so the refusal comes
    // later (run on 332036f, 12-01: still "Generating the proof" at the 10 s read).
    await expect(hung.page.locator('.transaction-status .transaction-reason-code'))
      .toHaveText('SINGLE_NODE_SPEND_BLOCKED', { timeout: 3 * 60_000 });
    console.log(`hang: TRANSFER refused ${Date.now() - transferStarted} ms after it was started`);
    expect(await psbtSignCalls(hung.page)).toBe(signCalls);
  } finally {
    await hung.context.close();
    await setLie(api, 'honest');
  }
});
