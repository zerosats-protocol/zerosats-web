import { expect, test } from '@playwright/test';
import { ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';
import { writeFile } from 'node:fs/promises';
import { MINT_WINDOW_BLOCKS, miningCapMs, waitForMintWindowEndOnPage } from './helpers/regtest-mining-wait';

// Mines the full consensus mint window (12,096 blocks); with the batched block source this takes about 19 minutes on
// the Mac mini (about 94 ms per block).
test('regtest completes MINT, CLAIM, TRANSFER and VOUCHER_BUY through the confirmation screen', async ({ page }, testInfo) => {
  // The test's own steps take up to 15 minutes; the mining wait adds its cap scaled to the window's blocks.
  test.setTimeout(15 * 60_000 + miningCapMs(MINT_WINDOW_BLOCKS));
  // Transactions are built in the browser and sent through the regtest node (/relay/tx); after each one the page reads
  // the confirming block from the node (/notes/scan with limit 1): one per MINT, CLAIM, TRANSFER and VOUCHER_BUY.
  const relayedTxids: string[] = [];
  const confirmations: { height: number; stateRoot: string; txids: string[] }[] = [];
  const captures: Promise<void>[] = [];
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname)) {
      externalRequests.push(request.url());
    }
  });
  page.on('response', async (response) => {
    const url = new URL(response.url());
    if (url.pathname === '/relay/tx') {
      captures.push(response.json().then((value) => { relayedTxids.push(value.txid); }));
    } else if (url.pathname === '/notes/scan' && url.searchParams.get('limit') === '1') {
      captures.push(response.json().then((value) => {
        const [block] = value.blocks;
        confirmations.push({ height: block.height, stateRoot: block.stateRoot,
          txids: block.payloads.map((payload: { txid: string }) => payload.txid) });
      }));
    }
  });
  await page.goto('/zh-CN/mint');
  await page.getByRole('button', { name: '连接钱包', exact: true }).click();
  await expect(page).toHaveURL('/zh-CN/mint');
  await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('navigation', { name: '移动端导航' })
    .getByRole('link', { name: '转账', exact: true }).click();
  await expect(page.locator('#wallet-account-panel')).toBeHidden();
  await page.getByRole('navigation', { name: '移动端导航' })
    .getByRole('link', { name: '铸造', exact: true })
    .click();
  await expect(page).toHaveURL('/zh-CN/mint');
  await expect(page.getByRole('button', { name: '查看铸造', exact: true }))
    .toBeVisible({ timeout: 30_000 });
  await page.locator('#mint-units').fill('2');
  await page.getByRole('button', { name: '查看铸造', exact: true }).click();
  await page.getByRole('button', { name: /连接并在 regtest 铸造|Connect and mint on regtest/i }).click();
  const confirmation = page.getByRole('region', { name: 'MINT transaction confirmation' });
  await expect(confirmation).toBeVisible({ timeout: 60_000 });
  await expect(confirmation.locator('[data-role="TREASURY"]')).toHaveCount(1);
  await expect(confirmation.locator('[data-role="VOUCHER_POOL"]')).toHaveCount(1);
  await expect(confirmation.locator('[data-role="P2A"]')).toHaveCount(1);
  await confirmation.getByRole('button').click();
  const mintedText = (ZSAT_PER_SHARE * 2n).toLocaleString('en');
  await expect(page.getByText(new RegExp(`已记账 ${mintedText} ZSAT，铸造结束后可领取`))).toBeVisible({ timeout: 120_000 });

  await page.getByRole('link', { name: '转账' }).first().click();
  await page.getByRole('button', { name: /显示余额|Show balance/i }).click();
  const pendingCard = page.locator('.wallet-pending-card');
  await expect(pendingCard.locator('.wallet-metric-heading strong')).toHaveText(`${mintedText} ZSAT`);
  await expect(pendingCard).toContainText(/铸造仍在进行，结束后可领取（还剩 [\d,]+ 块）。/);
  await page.getByRole('button', { name: '挖到铸造窗口结束' }).click();
  const mintEndStatus = page.getByRole('status').filter({ hasText: /铸造窗口已于区块 [\d,]+ 结束/ });
  await waitForMintWindowEndOnPage(page, mintEndStatus, testInfo);
  // The window end follows the MINT confirmation height, so read it instead of fixing it.
  const mintEndHeight = Number((await mintEndStatus.textContent())?.match(/区块 ([\d,]+) 结束/)?.[1].replaceAll(',', ''));
  expect(Number.isSafeInteger(mintEndHeight)).toBe(true);

  await page.getByRole('button', { name: `领取 ${mintedText} ZSAT`, exact: true }).click();
  const claimRecordId = page.locator('.claim-record-list .sensitive-identifier').first();
  // The record comes from the regtest status request the claim page makes on load.
  await expect(claimRecordId).toHaveAttribute('title', /^[0-9a-f]{64}$/i, { timeout: 30_000 });
  // compareMintBuyerPk runs in the browser (market-settlement-browser): the regtest key must match its MINT.
  await expect(page.getByText('已核对：该铸造的买方密钥与当前连接的钱包一致。')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: '查看领取交易' }).click();
  const claimConfirmation = page.getByRole('region', { name: 'CLAIM transaction confirmation' });
  await expect(claimConfirmation).toBeVisible({ timeout: 60_000 });
  await expect(claimConfirmation.locator('[data-role="P2A"]')).toHaveCount(1);
  await claimConfirmation.getByRole('button').click();
  await expect(page.getByText(/领取已在区块 [\d,]+ 确认。/)).toBeVisible({ timeout: 120_000 });
  const viewportWidth = await page.evaluate(() => window.innerWidth);
  const documentScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(viewportWidth).toBe(390);
  expect(documentScrollWidth).toBeLessThanOrEqual(viewportWidth);
  await expect(page.locator('.share-card')).toHaveCount(0);
  await page.getByRole('link', { name: '转账' }).first().click();
  await page.getByRole('button', { name: /显示余额|Show balance/i }).click();
  await expect(page.locator('.balance-value')).toContainText(`${mintedText} ZSAT`);
  const transferFlow = page.getByRole('region', { name: '转给第二个测试钱包' });
  await transferFlow.getByLabel('金额（整数 ZSAT）').fill('500');
  await transferFlow.getByRole('button', { name: '查看转账交易' }).click();
  const transferConfirmation = page.getByRole('region', { name: 'TRANSFER transaction confirmation' });
  await expect(transferConfirmation).toBeVisible({ timeout: 120_000 });
  await expect(transferConfirmation.locator('[data-role="P2A"]')).toHaveCount(1);
  await transferConfirmation.getByRole('button', { name: '签名并广播' }).click();
  await expect(page.getByText(/转账已在区块 [\d,]+ 确认。/)).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.balance-value')).toContainText(`${(ZSAT_PER_SHARE * 2n - 500n).toLocaleString('en')} ZSAT`);
  const voucherFlow = page.getByRole('region', { name: '买隐私券' });
  await expect(voucherFlow.getByLabel('张数（1–100）')).toHaveValue('5');
  await voucherFlow.getByRole('button', { name: '查看购买交易' }).click();
  const voucherConfirmation = page.getByRole('region', { name: 'VOUCHER_BUY transaction confirmation' });
  await expect(voucherConfirmation).toBeVisible({ timeout: 120_000 });
  await expect(voucherConfirmation.locator('[data-role="VOUCHER_POOL"]')).toHaveCount(1);
  await voucherConfirmation.getByRole('button', { name: '签名并广播' }).click();
  await expect(page.getByText(/已买入 5 张隐私券，区块 [\d,]+ 确认。/)).toBeVisible({ timeout: 120_000 });
  const marketResponsePromise = page.waitForResponse((response) => response.url().endsWith('/api/regtest/market'));
  await page.goto('/zh-CN/market');
  const marketSnapshot = await (await marketResponsePromise).json();
  // CLAIM and TRANSFER each mine blocks after the mint window, so the market view is past its end.
  expect(marketSnapshot.height).toBeGreaterThan(mintEndHeight);
  expect(marketSnapshot).toMatchObject({
    available: true,
    marketOpen: false,
    currentPrice: null,
    listings: [],
  });
  const referralDemo = page.getByRole('region', { name: 'M4 v26 引荐方案样例' });
  await expect(referralDemo).toContainText('引荐人铸造交易');
  await expect(referralDemo).toContainText('40a30b0cfdc6…bd656441');
  await expect(referralDemo).toContainText('只登记、不领取的交易');
  await expect(referralDemo).toContainText('64b74939efca…ca87aed3');
  await expect(referralDemo).toContainText('支付引荐人 6,000 sats 的买入交易');
  await expect(referralDemo).toContainText('4dc34a6ad8f0…a8260a1b');
  await Promise.all(captures);
  expect(confirmations).toHaveLength(4);
  for (const confirmation of confirmations) {
    expect(confirmation.stateRoot).toMatch(/^[0-9a-f]{64}$/);
    expect(confirmation.txids.some((txid) => relayedTxids.includes(txid))).toBe(true);
  }
  expect(externalRequests).toEqual([]);
  console.info(`REGTEST_EVIDENCE ${JSON.stringify({ relayedTxids, confirmations })}`);
});

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  let response;
  try {
    response = await page.request.get('/api/regtest/debug-log-tail');
  } catch (error) {
    await testInfo.attach('bitcoind-debug-tail-unavailable', {
      body: error instanceof Error ? error.message : String(error),
      contentType: 'text/plain',
    });
    return;
  }
  if (!response.ok()) return;
  const result = await response.json() as { lines?: string };
  if (result.lines) await writeFile(testInfo.outputPath('bitcoind-debug-tail.log'), result.lines, 'utf8');
});
