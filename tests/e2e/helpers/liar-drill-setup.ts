import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { marketParameters } from '../../../src/node/network-params';
import { connectAcknowledgingBackup } from '../backup-prompt';
import { mineToMarketOpening, waitForAutomaticDigest } from './automatic-node-digest';
import { LIAR_CONTROL_URL, LIAR_NODE_URL, REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './regtest-nodes-ports';
import { TEST_LOT_ZSAT, claimAll, confirmAndMine, mineToHeight, mintShares } from './regtest-nodes-flow-helpers';
import { createTaprootTestWallet, injectTaprootTestWallet } from './taproot-test-wallet';

// The M13 drill's chain (regtest-liar.spec.ts): a seller who minted, claimed, staked the regtest node and listed
// several lots, and a connected buyer with BTC. Every lie is played against this one market.
export interface LiarDrill {
  sellerContext: BrowserContext;
  buyerContext: BrowserContext;
  sellerPage: Page;
  buyerPage: Page;
  lotCount: number;
}

export interface LiarProxyState {
  mode: string;
  rewritten: Record<string, number>;
  // Requests that reached the lying node, by path: none on /notes/scan means the wallet scanned the other node.
  requested: Record<string, number>;
}

// consistent: the lying node also recomputes its scanAcc or lotsDigest over the changed data (scan v2);
// replay: state-proof-stale plays back what it recorded.
export interface LieOptions { consistent?: boolean; replay?: boolean }

export async function setLie(request: APIRequestContext, mode: string, options: LieOptions = {}): Promise<void> {
  const response = await request.post(`${LIAR_CONTROL_URL}/mode`, { data: { mode, ...options } });
  expect(response.ok(), await response.text()).toBe(true);
}

export async function liarState(request: APIRequestContext): Promise<LiarProxyState> {
  return (await (await request.get(`${LIAR_CONTROL_URL}/state`)).json()) as LiarProxyState;
}

// The lie was actually served: the proxy rewrote at least one answer on this path since the mode was set.
export async function expectLieServed(request: APIRequestContext, path: RegExp, page?: Page): Promise<void> {
  await expect.poll(async () => Object.entries((await liarState(request)).rewritten)
    .filter(([served]) => path.test(served)).reduce((total, [, count]) => total + count, 0),
  { timeout: 60_000, message: `the lying node served no rewritten ${path} answer` }).toBeGreaterThan(0)
    .catch(async (error: Error) => {
      const { requested } = await liarState(request);
      throw new Error(`${error.message.split('\n')[0]}; requests it got: ${JSON.stringify(requested)}`
        + (page ? `; ${await whereReadsWent(page)}` : ''));
    });
}

// The reads a transaction relies on, by node port, as the page sent them (the proxy only sees what reaches the liar).
const TRANSACTION_READS = /^\/(notes\/scan|buy-proof|state-proof|digests|status)\b/;
const nodeReads = new WeakMap<Page, Map<string, number>>();

function recordNodeReads(page: Page): void {
  const reads = new Map<string, number>();
  nodeReads.set(page, reads);
  const origins = new Set([new URL(REGTEST_NODE_URL).origin, new URL(LIAR_NODE_URL).origin]);
  page.on('request', (sent) => {
    const url = new URL(sent.url());
    if (!origins.has(url.origin) || sent.method() === 'OPTIONS') return;
    const path = TRANSACTION_READS.exec(url.pathname)?.[0];
    if (!path) return;
    const key = `${url.port}${path}`;
    reads.set(key, (reads.get(key) ?? 0) + 1);
  });
}

// Which node the page asked for each transaction read, and what its Status page says about each node: why a lie was
// not served (the wallet read the other node, or the website left the lying node out).
export async function whereReadsWent(page: Page): Promise<string> {
  const reads = JSON.stringify(Object.fromEntries(nodeReads.get(page) ?? []));
  const statusPage = await page.context().newPage();
  let rows = '';
  try {
    await statusPage.goto('/en/status');
    await statusPage.locator('.node-list-row').first().waitFor({ timeout: 30_000 }).catch(() => undefined);
    rows = (await statusPage.locator('.node-list-row, .node-list-note, .status-data-error').allTextContents())
      .map((text) => text.replace(/\s+/g, ' ').trim()).join(' | ');
  } finally {
    await statusPage.close();
  }
  return `page reads by node port ${reads}; status page: ${rows.slice(0, 600)}`;
}

// Every PSBT the page asks the wallet to sign, kept across reloads in sessionStorage: a refused BUY must ask for none.
async function countPsbtSignCalls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const wallet = (window as unknown as { unisat: Record<string, (...args: unknown[]) => unknown> }).unisat;
    for (const name of ['signPsbt', 'signPsbts']) {
      const original = wallet[name];
      wallet[name] = (...args: unknown[]) => {
        sessionStorage.setItem('m13-sign-calls', String(Number(sessionStorage.getItem('m13-sign-calls') ?? 0) + 1));
        return original.apply(wallet, args);
      };
    }
  });
}

export async function psbtSignCalls(page: Page): Promise<number> {
  return page.evaluate(() => Number(sessionStorage.getItem('m13-sign-calls') ?? 0));
}

export const SELLER_SEED_BYTE = 61;
export const BUYER_SEED_BYTE = 62;

async function connectedWalletPage(browser: Browser, request: APIRequestContext, seedByte: number) {
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(seedByte));
  const funded = await request.post(`${REGTEST_WALLET_HELPER_URL}/fund`, {
    data: { address: wallet.address, outputs: [5_000_000, 300_000] },
  });
  expect(funded.ok()).toBe(true);
  return openWallet(browser, seedByte);
}

// The same wallet in a new browser context: no scan cursor, no local records, as on a new device. With prefer set,
// the other node's /status answers 1.5 s late in this page, so the preferred node answers the full check first and
// the wallet scans it (node-wallet-balance.ts scanOrder: the fastest node, kept as the cursor's source).
// When each wallet page from openWallet started loading: a scan time counts from there (scan-v2-12 measured 0 ms when it
// counted from after the page had connected and already shown the balance, 12-01).
const openedAt = new WeakMap<Page, number>();
export function pageOpenedAt(page: Page): number | undefined {
  return openedAt.get(page);
}

export async function openWallet(browser: Browser, seedByte: number, options: { prefer?: 'lying' | 'honest' } = {}) {
  const wallet = await createTaprootTestWallet(new Uint8Array(32).fill(seedByte));
  const context = await browser.newContext();
  const page = await context.newPage();
  if (options.prefer) {
    const slowNode = options.prefer === 'lying' ? REGTEST_NODE_URL : LIAR_NODE_URL;
    await page.route(`${slowNode}/status`, async (route) => {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 1_500));
      await route.continue();
    });
  }
  recordNodeReads(page);
  await injectTaprootTestWallet(page, wallet, { provider: 'unisat', helperUrl: REGTEST_WALLET_HELPER_URL });
  await countPsbtSignCalls(page);
  openedAt.set(page, Date.now());
  await gotoConnected(page, '/en/transfer');
  return { context, page };
}

// A full page load forgets the connection (the website does not reconnect by itself): connect again when the header
// offers it, so the page shows this wallet's data.
export async function gotoConnected(page: Page, path: string): Promise<void> {
  await page.goto(path);
  const connect = page.getByRole('banner').getByRole('button', { name: 'Connect wallet', exact: true });
  if (await connect.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false)) {
    await connectAcknowledgingBackup(page);
  }
}

async function stakeTheRegtestNode(page: Page, request: APIRequestContext): Promise<string> {
  await page.getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Transfer', exact: true }).click();
  await page.getByRole('button', { name: /Run a node/ }).click();
  const nodeKeys = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/node-public-key`)).json()) as {
    publicKey: string; relayPayoutAddress: string;
  };
  await page.getByLabel('Node public key').fill(nodeKeys.publicKey);
  await page.locator('.node-payout-preview').getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByLabel('Bitcoin payout address').fill(nodeKeys.relayPayoutAddress);
  await page.getByRole('button', { name: 'Stake', exact: true }).click();
  await confirmAndMine(page, request);
  const stakes = (await (await request.get(`${REGTEST_NODE_URL}/status-view`)).json()).nodes.stakes as Array<{
    stakeTxid: string;
  }>;
  expect(stakes).toHaveLength(1);
  return stakes[0].stakeTxid;
}

// Two listings of three minimum lots each, so every listing has at least two lots (the presignature swap needs two)
// and the drill has lots to spare for the cases that buy.
// Four listings of two lots each. Five BUYs now complete (lots-price, lots-size, case 6 lying-node-only, presigs-corrupt,
// the honest control) and later cases still need a lot to select: with four lots the market ran out after
// presigs-corrupt (ca1de7e run, 12-02).
const DRILL_LISTINGS = 4;
async function listLots(page: Page, request: APIRequestContext): Promise<number> {
  for (let listing = 0; listing < DRILL_LISTINGS; listing += 1) {
    await page.getByRole('navigation', { name: 'Mobile navigation' })
      .getByRole('link', { name: 'Trade', exact: true }).click();
    await page.getByRole('tab', { name: 'List', exact: true }).click();
    await page.getByLabel('ZSAT to list').fill((TEST_LOT_ZSAT * 3n).toString());
    await page.getByRole('button', { name: 'Submit listing', exact: true }).click();
    await confirmAndMine(page, request);
    await page.getByRole('button', { name: 'Dismiss transaction status' }).click();
  }
  const lots = await honestLots(request);
  expect(lots.length).toBeGreaterThanOrEqual(2 * DRILL_LISTINGS);
  return lots.length;
}

export interface HonestLot {
  listingTxid: string;
  lotIndex: number;
  unitPriceSats: number;
  priceSats: string;
  valueAtomic: string;
  listedHeight?: number | null;
}

export async function honestLots(request: APIRequestContext): Promise<HonestLot[]> {
  return (await (await request.get(`${REGTEST_NODE_URL}/market/lots?limit=100`)).json()).lots as HonestLot[];
}

export async function setUpLiarDrill(browser: Browser, request: APIRequestContext): Promise<LiarDrill> {
  await setLie(request, 'honest');
  const seller = await connectedWalletPage(browser, request, SELLER_SEED_BYTE);
  const buyer = await connectedWalletPage(browser, request, BUYER_SEED_BYTE);
  await mintShares(seller.page, 2, 20);
  // The buyer's one MINT stays unclaimed: the Claim page record the scan v2 mint cases look for.
  await mintShares(buyer.page, 1, 1);
  const closeHeight = (await (await request.get(`${REGTEST_NODE_URL}/mint/stage`)).json()).mintCloseHeight as number;
  await mineToHeight(request, closeHeight);
  await claimAll(seller.page);
  const stakeTxid = await stakeTheRegtestNode(seller.page, request);
  await waitForAutomaticDigest(request, stakeTxid);
  const market = marketParameters('regtest');
  const height = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  await mineToMarketOpening(request, height + market.openFallbackDelayBlocks + market.marketWarmupBlocks);
  const lotCount = await listLots(seller.page, request);
  return { sellerContext: seller.context, buyerContext: buyer.context, sellerPage: seller.page,
    buyerPage: buyer.page, lotCount };
}

// Opens the account panel and shows the balance (as regtest-nodes-single-utxo.spec.ts does); returns its element.
export async function showAccountBalance(page: Page) {
  const trigger = page.locator('.wallet-account-trigger');
  const openedByItself = await page.locator('#wallet-account-panel')
    .waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false);
  if (!openedByItself && await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  const show = page.getByRole('button', { name: 'Show balance' });
  if (await show.count()) await show.click();
  return page.locator('#wallet-account-panel .wallet-balance-main');
}

export async function zsatAddressOf(page: Page): Promise<string> {
  await showAccountBalance(page);
  const row = page.locator('#wallet-account-panel .wallet-address-row').filter({ hasText: 'My ZSAT address' });
  await expect(row).toBeVisible({ timeout: 60_000 });
  const address = await row.locator('code').first().getAttribute('title');
  expect(address).toMatch(/^rzsat1/);
  await page.locator('.wallet-account-trigger').click();
  return address!;
}
