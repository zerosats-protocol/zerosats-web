import { pageRoutes } from './scenarios.mjs';
import { navigateInApp } from './routes.mjs';
import englishMessages from '../../src/i18n/en.json' with { type: 'json' };
import chineseMessages from '../../src/i18n/zh-CN.json' with { type: 'json' };

function marketBuyAction(locale) {
  const messages = locale === 'en' ? englishMessages : chineseMessages;
  return messages.market.buyAction;
}

export async function resetPage(page, locale, scenario, width, hashRoutes) {
  const brand = page.locator('.site-header .brand');
  await brand.click();
  const stageLabel = locale === 'en' ? 'Mock network stage' : '模拟网络阶段';
  const stageSelect = page.getByLabel(stageLabel);
  await page.waitForFunction(() => Boolean(window.__zsatMockControls));
  if (scenario.action === 'listing-shortfall' || scenario.action === 'insufficient-balance') {
    await setMockBalance(page, '0');
  }
  await stageSelect.selectOption(scenario.stage);
  if (scenario.page === 'status') {
    await navigateInApp(page, locale, 'status', hashRoutes);
  } else if (['node', 'referral'].includes(scenario.page)) {
    await navigateInApp(page, locale, scenario.page, hashRoutes);
  } else if (scenario.page === 'claim') {
    await createDemoMint(page, locale, hashRoutes);
    const stageLabel = locale === 'en' ? 'Mock network stage' : '模拟网络阶段';
    await page.getByLabel(stageLabel).selectOption('premarket');
    await page.locator('main[data-stage="premarket"]').waitFor();
    await navigateInApp(page, locale, 'wallet', hashRoutes);
    await page.locator('main[data-stage="premarket"]').waitFor();
    const claimCard = page.locator('.wallet-pending-card');
    await claimCard.waitFor();
    const claimButtonName = locale === 'en'
      ? /^Claim\s+[\d,.\s\u00a0\u202f]+\s+ZSAT$/
      : /^领取\s+[\d,.\s\u00a0\u202f]+\s+ZSAT$/;
    const claimButtons = claimCard.getByRole('button', { name: claimButtonName, exact: true });
    await claimButtons.waitFor({ state: 'visible', timeout: 15_000 });
    const claimButtonCount = await claimButtons.count();
    if (claimButtonCount === 0) {
      const cardText = (await claimCard.innerText()).replace(/\s+/g, ' ').trim();
      throw new Error(`wallet.claimNow CTA not found at premarket for ${locale}; card text: ${cardText}`);
    }
    await claimButtons.first().click();
    if (scenario.stage === 'market') {
      await page.getByLabel(stageLabel).selectOption('market');
      await page.locator('main[data-stage="market"]').waitFor();
    }
    const claimActionName = locale === 'en' ? 'Generate claim (demo)' : '生成领取请求（演示）';
    const claimAction = page.locator('.claim-state-card').getByRole('button', {
      name: claimActionName,
      exact: true,
    });
    await claimAction.waitFor({ state: 'visible', timeout: 15_000 });
    const claimActionCount = await claimAction.count();
    if (claimActionCount === 0) {
      const cardText = (await page.locator('.claim-state-card').innerText()).replace(/\s+/g, ' ').trim();
      throw new Error(`claim.action CTA not found for ${locale}; claim card text: ${cardText}`);
    }
  } else if (scenario.page === 'transfer' || scenario.page === 'voucher-transfer') {
    if (scenario.state === 'signature-summary') await createDemoMint(page, locale, hashRoutes);
    await navigateInApp(page, locale, 'wallet', hashRoutes);
    if (scenario.page === 'voucher-transfer') {
      const label = locale === 'en' ? /transfer privacy vouchers/i : /转出隐私券/;
      const openVouchers = page.getByRole('button', { name: label });
      if (await openVouchers.count()) await openVouchers.click();
    } else {
      const label = locale === 'en' ? /shielded transfer/i : /私密转账/;
      const transferButton = page.getByRole('button', { name: label });
      if (await transferButton.count()) await transferButton.click();
    }
  } else if (scenario.page === 'my-listings') {
    await navigateInApp(page, locale, 'market', hashRoutes);
    const listingsTab = page.getByRole('tab', { name: locale === 'en' ? /my listings/i : /我的挂单/ });
    if (await listingsTab.count()) await listingsTab.click();
  } else {
    await navigateInApp(page, locale, pageRoutes[scenario.page], hashRoutes);
  }
  await page.waitForTimeout(120);
  if (scenario.action) await runScenarioAction(page, locale, scenario.action, width, hashRoutes);
}

export function describeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\b(bc1|tb1|bcrt1|zs1)[a-z0-9]{20,}\b/gi, '$1[redacted]');
}

export function addScenarioFailure(findings, filename, scenario, detail) {
  findings.push({
    filename,
    check: 'scenario-failed',
    detail: `page=${scenario.page}; state=${scenario.state}; stage=${scenario.stage}; ${detail}`,
  });
}

async function clickByText(page, messageKey) {
  const textByKey = {
    'mint.submit': ['Review mint', '查看铸造'],
    'mint.simulateSuccess': ['Record demo mint', '记录演示铸造'],
    'wallet.learnClaim': ['Learn how to claim', '了解如何领取'],
  }[messageKey];
  const localeIndex = page.url().includes('/zh-CN/') ? 1 : 0;
  await page.getByRole('button', { name: new RegExp(textByKey[localeIndex]) }).click()
    .catch(async () => page.getByText(textByKey[localeIndex], { exact: true }).click());
}

async function createDemoMint(page, locale, hashRoutes) {
  await navigateInApp(page, locale, 'mint', hashRoutes);
  await clickByText(page, 'mint.submit');
  await clickByText(page, 'mint.simulateSuccess');
  const confirmedCount = await page.evaluate(() => (
    window.__zsatMockControls.getConfirmedTransactionCount()
  ));
  const confirmation = locale === 'en' ? 'Confirm signature' : '确认签名';
  await page.getByRole('button', { name: confirmation }).click();
  await page.waitForFunction(async (previousCount) => {
    const controls = window.__zsatMockControls;
    return controls && await controls.getConfirmedTransactionCount() > previousCount;
  }, confirmedCount, { timeout: 30_000 });
}

async function runScenarioAction(page, locale, action, width, hashRoutes) {
  const buttonName = (english, chinese) => locale === 'en' ? english : chinese;
  const clickIfPresent = async (locator) => {
    if (await locator.count() && await locator.first().isEnabled()) await locator.first().click();
  };
  if (action === 'connect') {
    await clickIfPresent(page.getByRole('button', { name: buttonName('Connect wallet', '连接钱包') }));
  }
  if (action === 'divergence') {
    await navigateInApp(page, locale, 'settings', hashRoutes);
    const checkbox = page.getByLabel(buttonName('Simulate node divergence', '模拟节点分歧'));
    if (await checkbox.count()) await checkbox.check();
    await navigateInApp(page, locale, 'status', hashRoutes);
  }
  if (action === 'listing-shortfall') {
    await clickIfPresent(page.getByRole('tab', { name: buttonName('List', '挂单') }));
    await fillIfPresent(page.locator('#market-parts'), '2');
    await fillIfPresent(page.locator('#market-amount'), '5000');
  }
  if (action === 'race-error') {
    await page.evaluate(() => window.__zsatMockControls?.setDemoRaceMode('disabled'));
    const stageLabel = locale === 'en' ? 'Mock network stage' : '模拟网络阶段';
    await page.getByLabel(stageLabel).selectOption('market');
    await page.locator('main[data-stage="market"]').waitFor({ timeout: 30_000 });
    const buyTabs = page.getByRole('tab', {
      name: buttonName('Buy', '买入'),
      exact: true,
    });
    const buyTabCount = await buyTabs.count();
    if (buyTabCount === 0) throw new Error('Market buy tab is not available.');
    await buyTabs.first().click();

    const marketPrice = page.locator('.market-ladder-price').first();
    await marketPrice.waitFor({ state: 'visible', timeout: 30_000 });
    const availableBuyButtons = page.locator(
      '.market-ladder-actions button:nth-child(2):not(:disabled)',
    );
    const availableBuyCount = await availableBuyButtons.count();
    if (availableBuyCount === 0) throw new Error('Market ladder has no available lot to select.');
    const firstAvailableBuy = availableBuyButtons.first();
    const priceText = await firstAvailableBuy.locator('xpath=ancestor::tr')
      .locator('.market-ladder-price').textContent();
    const price = Number(priceText?.replaceAll(',', '').match(/[0-9]+/)?.[0]);
    if (!Number.isSafeInteger(price)) throw new Error(`Could not parse selected market price: ${priceText}`);

    await firstAvailableBuy.click();
    await page.getByRole('button', { name: marketBuyAction(locale) }).click();
    const lotWasTaken = await page.evaluate((priceSatsPerZsat) => (
      window.__zsatMockControls?.simulateSelectedLotRace(priceSatsPerZsat) ?? false
    ), price);
    if (!lotWasTaken) throw new Error(`Mock race control found no open lot at price ${price}.`);
    await clickIfPresent(page.getByRole('button', { name: buttonName('Confirm signature', '确认签名') }));
    await page.waitForTimeout(300);
  }
  if (action === 'invalid-address' || action === 'insufficient-balance'
    || action === 'transfer-summary' || action === 'transfer-status') {
    if (action === 'transfer-summary' || action === 'transfer-status') {
      const label = buttonName('Add demo spendable balance', '添加演示可用余额');
      await clickIfPresent(page.getByRole('button', { name: label }));
    }
    const recipient = action === 'invalid-address' ? 'invalid-address' : await getExampleAddress(page);
    await fillIfPresent(page.locator('#recipient'), recipient);
    await fillIfPresent(page.locator('#amount'), action === 'invalid-address' ? '1' : '100');
    await clickIfPresent(page.getByRole('button', { name: buttonName('Review transfer', '检查转账') }));
    if (action === 'transfer-summary' || action === 'transfer-status') {
      await page.waitForTimeout(2_000);
    }
    if (action === 'transfer-status') {
      await clickIfPresent(page.getByRole('button', { name: buttonName('Confirm signature', '确认签名') }));
    }
  }
  if (action.endsWith('-summary')) {
    if (action === 'mint-summary') {
      await clickIfPresent(page.getByRole('button', { name: buttonName('Review mint', '查看铸造') }));
      await clickIfPresent(page.getByRole('button', { name: buttonName('Record demo mint', '记录演示铸造') }));
    } else if (action === 'buy-summary') {
      await clickIfPresent(page.locator('.market-ladder-actions button').nth(1));
      await clickIfPresent(page.getByRole('button', { name: marketBuyAction(locale) }));
    } else if (action === 'voucher-summary') {
      await fillIfPresent(page.locator('#voucher-recipient'), await getExampleAddress(page));
      await fillIfPresent(page.locator('#voucher-amount'), '1');
      const label = buttonName('Review voucher transfer', '检查隐私券转账');
      await clickIfPresent(page.getByRole('button', { name: label }));
    }
  }
  await page.waitForTimeout(width < 500 ? 80 : 30);
}

async function getExampleAddress(page) {
  return await page.locator('.demo-input-note [title]').first().getAttribute('title') ?? '';
}

async function fillIfPresent(locator, value) {
  if (await locator.count()) await locator.first().fill(value);
}

async function setMockBalance(page, amount) {
  await page.evaluate((available) => window.__zsatMockControls?.setAvailableZsat(available), amount);
}
