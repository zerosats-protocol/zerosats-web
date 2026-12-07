import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { chromium } from '@playwright/test';
import englishMessages from '../src/i18n/en.json' with { type: 'json' };
import simplifiedChineseMessages from '../src/i18n/zh-CN.json' with { type: 'json' };
import traditionalChineseMessages from '../src/i18n/zh-TW.json' with { type: 'json' };
import japaneseMessages from '../src/i18n/ja.json' with { type: 'json' };
import koreanMessages from '../src/i18n/ko.json' with { type: 'json' };
import vietnameseMessages from '../src/i18n/vi.json' with { type: 'json' };
import { checkOrphanLine, groupRectsIntoLines } from './orphan-rules.mjs';

const LOCALES = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];
const WIDTHS = [360, 390, 430, 768, 1024, 1440];
const KNOWN_EXCEPTIONS = [];
const ROUTES = [
  { id: 'home', path: '', how: 'Open the locale home route; switch the demo stage control.' },
  { id: 'mint', path: 'mint', how: 'Open Mint from the route.' },
  // The wallet has no page of its own (/wallet redirects home): its account panel opens from the header's wallet
  // button, and transfers of ZSAT and privacy vouchers are the two tabs of /transfer.
  { id: 'transfer', path: 'transfer', how: 'Open Transfer from the route; with no wallet it asks to connect one.' },
  {
    id: 'wallet-panel',
    path: 'transfer',
    how: 'Open Transfer, connect the demo wallet with the header wallet button; its account panel opens.',
    wallet: 'account-panel',
  },
  {
    id: 'transfer-vouchers',
    path: 'transfer',
    how: 'Open Transfer, connect the demo wallet, close its account panel, then open the privacy voucher tab.',
    wallet: 'voucher-tab',
  },
  { id: 'vouchers-buy', path: 'vouchers/buy', how: 'Open the voucher purchase route.' },
  { id: 'claim', path: 'claim', how: 'Open Claim from the route.' },
  { id: 'market', path: 'market', how: 'Open Market from the route.' },
  { id: 'docs-abstract', path: 'docs/abstract', how: 'Open the abstract documentation route.' },
  { id: 'docs-market', path: 'docs/market', how: 'Open the market documentation route.' },
  { id: 'docs-vouchers', path: 'docs/vouchers', how: 'Open the vouchers documentation route.' },
  { id: 'docs-reference', path: 'docs/reference', how: 'Open the reference documentation route.' },
  { id: 'settings', path: 'settings', how: 'Open Settings from the route.' },
  { id: 'referral', path: 'referral', how: 'Open Referral from the route.' },
  { id: 'node', path: 'node', how: 'Open Node from the route.' },
  { id: 'status', path: 'status', how: 'Open Network status from the route.' },
  { id: 'not-found', path: 'web-08o-not-a-real-route', how: 'Open a nonexistent route and inspect its fallback.' },
];

const SKIP_SELECTOR = 'code, pre, math, .address-value, .sensitive-identifier';
const LOCALE_MESSAGES = {
  en: englishMessages,
  'zh-CN': simplifiedChineseMessages,
  'zh-TW': traditionalChineseMessages,
  ja: japaneseMessages,
  ko: koreanMessages,
  vi: vietnameseMessages,
};

function parseArguments(argumentsList) {
  const options = { baseUrl: null, routeIds: null, locales: LOCALES, widths: WIDTHS };
  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];
    const [flag, inlineValue] = argument.split('=', 2);
    if (!['--base-url', '--routes', '--locales', '--widths'].includes(flag)) {
      throw new Error(`Unknown option: ${argument}`);
    }
    const value = inlineValue ?? argumentsList[++index];
    if (!value) throw new Error(`Missing value for ${flag}`);
    if (flag === '--base-url') options.baseUrl = value.replace(/\/$/, '');
    if (flag === '--routes') options.routeIds = value.split(',').filter(Boolean);
    if (flag === '--locales') options.locales = value.split(',').filter(Boolean);
    if (flag === '--widths') options.widths = value.split(',').map(Number);
  }
  return options;
}

function selectRoutes(routeIds) {
  if (!routeIds) return ROUTES;
  const selected = ROUTES.filter((route) => routeIds.includes(route.id));
  const unknown = routeIds.filter((routeId) => !ROUTES.some((route) => route.id === routeId));
  if (unknown.length > 0) throw new Error(`Unknown route id(s): ${unknown.join(', ')}`);
  return selected;
}

async function waitForLayout(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function openRoute(page, baseUrl, locale, route) {
  const routePath = route.path ? `/${route.path}` : '';
  await page.goto(`${baseUrl}/${locale}${routePath}`);
  await waitForRouteReady(page, route);
  if (!route.wallet) return;
  await connectDemoWallet(page);
  if (route.wallet === 'voucher-tab') {
    await closeAccountPanel(page);
    const tabName = LOCALE_MESSAGES[locale].transfer.voucherTab;
    await page.getByRole('tab', { name: tabName, exact: true }).click();
    await page.locator('.voucher-transfer-card').waitFor({ state: 'visible' });
  }
  await waitForRouteReady(page, route);
}

// The dev server's demo build connects a demo wallet from the header button and opens the account panel.
async function connectDemoWallet(page) {
  await page.locator('.site-header .wallet-account-trigger').click();
  await page.locator('#wallet-account-panel').waitFor({ state: 'visible' });
}

async function closeAccountPanel(page) {
  await page.locator('.site-header .wallet-account-trigger').click();
  await page.locator('#wallet-account-panel').waitFor({ state: 'detached' });
}

async function waitForRouteReady(page, route) {
  await page.locator('main.main-content').waitFor({ state: 'visible' });
  await page.waitForFunction((routeId) => {
    const mainContent = document.querySelector('main.main-content');
    if (!mainContent?.textContent?.trim()) return false;
    if (!routeId.startsWith('docs-')) return true;
    const documentMain = mainContent.querySelector('main.docs-main');
    const documentArticle = documentMain?.querySelector('.docs-article');
    const hasHeading = Boolean(documentArticle?.querySelector('h1, h2, h3, h4'));
    return !documentMain?.querySelector('.docs-loading') && hasHeading;
  }, route.id);
}

async function setHomeStage(page, stage) {
  const stageControl = page.locator('[data-demo-stage-switch] select');
  if (await stageControl.count()) {
    await stageControl.selectOption(stage);
  }
}

async function inspectPage(page, route, locale, width, stage) {
  const inspection = await page.evaluate((options) => ({
    measurements: window.__orphanMeasurements.inspect(options),
    pageOverflow: window.__orphanMeasurements.pageOverflow(options.skipSelector),
  }), {
    skipSelector: SKIP_SELECTOR,
    routeId: route.id,
    language: locale,
    viewportWidth: width,
    stageName: stage,
  });
  const findings = inspection.measurements.flatMap((measurement) => {
    const lines = groupRectsIntoLines(measurement.characterRects);
    if (lines.length === 1) return [];
    const lastLine = lines.at(-1);
    const lastLineText = lastLine?.characters.join('').trim() ?? '';
    const ruleResult = checkOrphanLine({
      lastLineText,
      lastLineWidth: lastLine?.width ?? 0,
      contentWidth: measurement.contentWidth,
    });
    const overflow = measurement.scrollWidth > measurement.contentWidth + 1
      || measurement.characterRects.some((entry) => (
        entry.rect && entry.rect.right > measurement.rightEdge + 1
      ));
    const reason = ruleResult.reason === 'measure-error'
      ? 'measure-error'
      : overflow ? 'overflow' : ruleResult.reason;
    if (!reason) return [];
    return [{
      ...measurement,
      characterRects: undefined,
      lastLineText,
      lastLineWidth: lastLine?.width ?? 0,
      reason,
    }];
  });
  if (inspection.pageOverflow.documentWidth <= inspection.pageOverflow.viewportWidth) {
    return findings;
  }
  return [...findings, {
    route: route.id,
    locale,
    width,
    stage,
    element: 'html',
    selector: 'html',
    lastLineText: '',
    text: '',
    reason: 'page-overflow',
    documentWidth: inspection.pageOverflow.documentWidth,
    viewportWidth: inspection.pageOverflow.viewportWidth,
    overflowingTextNodes: inspection.pageOverflow.textNodes,
  }];
}

async function inspectRoute(page, baseUrl, route, locale, widths) {
  try {
    await openRoute(page, baseUrl, locale, route);
    const findings = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const stages = route.id === 'home' ? ['mint', 'premarket', 'market'] : [null];
      for (const stage of stages) {
        if (stage) await setHomeStage(page, stage);
        await waitForLayout(page);
        findings.push(...await inspectPage(page, route, locale, width, stage));
      }
    }
    return findings;
  } catch (error) {
    const errorFirstLine = (error instanceof Error ? error.message : String(error)).split(/\r?\n/u)[0];
    return [{
      route: route.id,
      locale,
      width: null,
      stage: null,
      element: null,
      selector: null,
      lastLineText: '',
      text: '',
      reason: 'navigation-error',
      error: errorFirstLine,
    }];
  }
}

async function installMeasurementHelpers(page) {
  await page.addInitScript(() => {
    function selectorFor(element) {
      const parts = [];
      let current = element;
      while (current && current !== document.body && parts.length < 4) {
        const classes = typeof current.className === 'string'
          ? current.className.trim().split(/\s+/u).filter(Boolean).slice(0, 2)
          : [];
        parts.unshift(`${current.tagName.toLowerCase()}${classes.map((name) => `.${name}`).join('')}`);
        current = current.parentElement;
      }
      return parts.join(' > ');
    }

    function getRowContainer(textNode, scope) {
      let current = textNode.parentElement;
      while (current && current !== scope.parentElement) {
        const display = getComputedStyle(current).display;
        const parentDisplay = current.parentElement ? getComputedStyle(current.parentElement).display : '';
        const isFlexOrGridChild = ['flex', 'inline-flex', 'grid', 'inline-grid'].includes(parentDisplay);
        if (isFlexOrGridChild || (display !== 'inline' && display !== 'contents')) return current;
        current = current.parentElement;
      }
      return scope;
    }

    function getRowMeasurement(element, rows, options) {
      if (element.getClientRects().length === 0 || getComputedStyle(element).visibility === 'hidden') {
        return null;
      }
      let row = rows.get(element);
      if (row) return row;
      const className = typeof element.className === 'string' ? element.className.trim() : '';
      row = {
        route: options.routeId,
        locale: options.language,
        width: options.viewportWidth,
        stage: options.stageName,
        element: `${element.tagName.toLowerCase()}${className ? `.${className.split(/\s+/u).join('.')}` : ''}`,
        selector: selectorFor(element),
        contentWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        rightEdge: element.getBoundingClientRect().right,
        characterRects: [],
        text: '',
      };
      rows.set(element, row);
      return row;
    }

    function appendTextNodeCharacters(textNode, row) {
      const text = textNode.textContent ?? '';
      row.text += text;
      let offset = 0;
      for (const character of text) {
        if (!character.trim()) {
          row.characterRects.push({ character, rect: null });
          offset += character.length;
          continue;
        }
        const range = document.createRange();
        range.setStart(textNode, offset);
        range.setEnd(textNode, offset + character.length);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          row.characterRects.push({
            character,
            rect: {
              top: rect.top,
              bottom: rect.bottom,
              left: rect.left,
              right: rect.right,
              width: rect.width,
              height: rect.height,
            },
          });
        }
        offset += character.length;
      }
    }

    function collectScopeText(scope, rows, options) {
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      let textNode;
      while ((textNode = walker.nextNode())) {
        if (!textNode.textContent || textNode.parentElement?.closest(options.skipSelector)) continue;
        const rowContainer = getRowContainer(textNode, scope);
        const row = getRowMeasurement(rowContainer, rows, options);
        if (row) appendTextNodeCharacters(textNode, row);
      }
    }

    function isSkippedPageOverflowText(textNode, skipSelector) {
      let current = textNode.parentElement;
      while (current) {
        if (current.matches(skipSelector)) return true;
        const style = getComputedStyle(current);
        if (style.position === 'fixed' || style.visibility === 'hidden') return true;
        const canScrollHorizontally = ['auto', 'scroll', 'overlay'].includes(style.overflowX);
        if (canScrollHorizontally && current.scrollWidth > current.clientWidth + 1) return true;
        current = current.parentElement;
      }
      return false;
    }

    function collectPageOverflowTextNodes(skipSelector) {
      const textNodes = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let textNode;
      while ((textNode = walker.nextNode())) {
        const text = textNode.textContent ?? '';
        if (!text.trim() || isSkippedPageOverflowText(textNode, skipSelector)) continue;
        const range = document.createRange();
        range.selectNodeContents(textNode);
        const extendsPastViewport = [...range.getClientRects()].some((rect) => (
          rect.width > 0 && rect.height > 0 && rect.right > document.documentElement.clientWidth + 1
        ));
        if (!extendsPastViewport || !textNode.parentElement) continue;
        const parent = textNode.parentElement;
        const className = typeof parent.className === 'string' ? parent.className.trim() : '';
        textNodes.push({
          parent: `${parent.tagName.toLowerCase()}${className ? `.${className.split(/\s+/u).join('.')}` : ''}`,
          selector: selectorFor(parent),
          text: [...text].slice(0, 40).join(''),
        });
      }
      return textNodes;
    }

    function inspect(options) {
      const rows = new Map();
      const scopes = document.querySelectorAll('main.main-content, header, footer');
      for (const scope of scopes) collectScopeText(scope, rows, options);
      return [...rows.values()]
        .filter((row) => row.characterRects.some((entry) => entry.rect))
        .map((row) => ({
          ...row,
          text: row.text.replace(/\s+/gu, ' ').trim().slice(0, 60),
        }));
    }

    function pageOverflow(skipSelector) {
      return {
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
        textNodes: collectPageOverflowTextNodes(skipSelector),
      };
    }

    window.__orphanMeasurements = { inspect, pageOverflow };
  });
}

function reportMarkdown(findings) {
  const lines = ['# Web 08o orphan and overflow report', ''];
  if (findings.length === 0) lines.push('No orphan or overflow findings.', '');
  for (const finding of findings) {
    lines.push(`- **${finding.reason}** · ${finding.route} · ${finding.locale} · ${finding.width}px`
      + `${finding.stage ? ` · ${finding.stage}` : ''}`);
    lines.push(`  - Element: \`${finding.element}\` (${finding.selector})`);
    lines.push(`  - Last line: ${JSON.stringify(finding.lastLineText)}`);
    lines.push(`  - Text: ${JSON.stringify(finding.text)}`);
    if (finding.reason === 'page-overflow') {
      lines.push(`  - Document width: ${finding.documentWidth}px / viewport ${finding.viewportWidth}px`);
      lines.push('  - Text nodes beyond viewport:');
      if (finding.overflowingTextNodes.length === 0) lines.push('    - None identified.');
      for (const textNode of finding.overflowingTextNodes) {
        lines.push(`    - Parent: \`${textNode.parent}\` (${textNode.selector}); `
          + `Text: ${JSON.stringify(textNode.text)}`);
      }
    }
    if (finding.error) lines.push(`  - Error: ${JSON.stringify(finding.error)}`);
  }
  lines.push('', '## Known unfixable exceptions', '');
  if (KNOWN_EXCEPTIONS.length === 0) lines.push('None listed.', '');
  for (const exception of KNOWN_EXCEPTIONS) lines.push(`- \`${exception.selector}\`: ${exception.reason}`);
  lines.push('', `Total failures: ${findings.length}`);
  return `${lines.join('\n')}\n`;
}

async function startServer() {
  const server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '4276'], {
    env: { ...process.env, ZSAT_E2E: '1', no_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout.setEncoding('utf8');
  server.stderr.setEncoding('utf8');
  server.stdout.on('data', (chunk) => { output += chunk; });
  server.stderr.on('data', (chunk) => { output += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(output || `Vite exited with ${server.exitCode}.`);
    try {
      const response = await fetch('http://127.0.0.1:4276');
      if (response.ok) return { server, output };
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  server.kill('SIGTERM');
  throw new Error(`Timed out waiting for Vite.\n${output}`);
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const routes = selectRoutes(options.routeIds);
  for (const locale of options.locales) {
    if (!LOCALES.includes(locale)) throw new Error(`Unknown locale: ${locale}`);
  }
  let server = null;
  let browser = null;
  const findings = [];
  try {
    let baseUrl = options.baseUrl;
    if (!baseUrl) {
      const startedServer = await startServer();
      server = startedServer.server;
      baseUrl = 'http://127.0.0.1:4276';
    }
    browser = await chromium.launch();
    for (const locale of options.locales) {
      const context = await browser.newContext({ viewport: { width: 390, height: 900 }, locale });
      const page = await context.newPage();
      await installMeasurementHelpers(page);
      for (const route of routes) {
        findings.push(...await inspectRoute(page, baseUrl, route, locale, options.widths));
      }
      await context.close();
    }
  } finally {
    if (browser) await browser.close();
    if (server && server.exitCode === null) {
      server.kill('SIGTERM');
      await new Promise((resolve) => server.once('exit', resolve));
    }
  }
  const reportDirectory = 'reports/web-08o';
  await mkdir(reportDirectory, { recursive: true });
  await writeFile(`${reportDirectory}/orphans.json`, `${JSON.stringify({
    findings,
    knownExceptions: KNOWN_EXCEPTIONS,
    totalFailures: findings.length,
  }, null, 2)}\n`);
  await writeFile(`${reportDirectory}/orphans.md`, reportMarkdown(findings));
  console.log(`Orphan check completed: ${findings.length} finding(s).`);
  if (findings.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
