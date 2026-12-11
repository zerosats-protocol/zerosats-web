import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium } from '@playwright/test';
import { buildNodeOrigins, deployContentSecurityPolicy } from './csp-node-origins.mjs';

const distDirectory = resolve('dist');
const headersText = await readFile(resolve('public/_headers'), 'utf8');
const headers = parseNetlifyHeaders(headersText);
if (!headers['Content-Security-Policy']) throw new Error('public/_headers has no Content-Security-Policy.');
// A build that reads the nodes is served by the VPS, whose install.sh adds the node origins to connect-src.
const nodeOrigins = buildNodeOrigins(process.env);
headers['Content-Security-Policy'] = deployContentSecurityPolicy(headers['Content-Security-Policy'], nodeOrigins);
await assertBuildListsNodeOrigins(nodeOrigins);
// A request the policy must block: the check fails unless the browser reports it, so the allowance for the node
// origins cannot hide a missing connect-src restriction.
const CANARY_ORIGIN = 'https://csp-canary.invalid';
const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
]);

const server = createServer(async (request, response) => {
  const requestedPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const resolvedPath = resolve(distDirectory, `.${requestedPath}`);
  const safePath = resolvedPath.startsWith(`${distDirectory}${sep}`)
    ? resolvedPath
    : resolve(distDirectory, 'index.html');
  let filePath = safePath;
  try {
    if ((await stat(filePath)).isDirectory()) filePath = resolve(filePath, 'index.html');
  } catch {
    filePath = resolve(distDirectory, 'index.html');
  }
  for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
  response.setHeader('Content-Type', contentTypes.get(extname(filePath)) ?? 'application/octet-stream');
  createReadStream(filePath).on('error', () => {
    response.statusCode = 404;
    response.end('Not found');
  }).pipe(response);
});

await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
const address = server.address();
if (!address || typeof address === 'string') throw new Error('Static server did not bind to a TCP port.');

const browser = await chromium.launch({ headless: true });
// Pages the app renders under these paths (no redirect): the wallet's transfers are /transfer since /wallet went.
const routes = [
  '/en',
  '/en/transfer',
  '/en/market',
  '/en/mint',
  '/en/claim',
  '/en/node',
  '/en/vouchers/buy',
  '/en/referral',
  '/en/settings',
  '/en/docs/market',
  '/zh-CN/docs/vouchers',
];
const formulaRoutes = new Set(['/en/docs/market', '/zh-CN/docs/vouchers']);

// The home page loads its particle ring and the sections under the first screen as separate files after the first
// paint, and some of them start drawing only when scrolled into view: wait for both and scroll through the page.
async function loadWholeHomePage(page) {
  await page.locator('.home-hero.is-ring-ready').waitFor();
  await page.locator('.home-sections .home-source').waitFor();
  await page.evaluate(async () => {
    for (let top = 0; top < document.documentElement.scrollHeight; top += window.innerHeight / 2) {
      window.scrollTo(0, top);
      await new Promise((resolveFrame) => setTimeout(resolveFrame, 50));
    }
  });
  await page.waitForLoadState('networkidle');
  const inlineStyles = await page.locator('.home-page [style]').count();
  if (inlineStyles > 0) failures.push(`/en: the home page has ${inlineStyles} inline style attributes`);
}
const failures = [];
try {
  const page = await browser.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error' && /content security policy|csp/i.test(message.text())
      && !message.text().includes(CANARY_ORIGIN)) {
      failures.push(`console: ${message.text()}`);
    }
  });
  await page.addInitScript(() => {
    window.addEventListener('securitypolicyviolation', (event) => {
      const violation = `${event.violatedDirective}: ${event.blockedURI}`;
      window.__cspViolations ??= [];
      window.__cspViolations.push(violation);
    });
  });
  for (const route of routes) {
    await page.goto(`http://127.0.0.1:${address.port}${route}`);
    await page.waitForLoadState('networkidle');
    const landedPath = new URL(page.url()).pathname;
    if (landedPath !== route) failures.push(`${route}: redirected to ${landedPath}, so its page was not checked`);
    if (route === '/en') await loadWholeHomePage(page);
    if (formulaRoutes.has(route)) {
      await page.locator('.docs-article math').waitFor();
      const hasInlineStyles = await page.locator('.docs-article [style]').count();
      if (hasInlineStyles > 0) failures.push(`${route}: generated document includes inline style attributes`);
    }
    const violations = await page.evaluate(() =>
      window.__cspViolations ?? []);
    failures.push(...violations.map((violation) => `${route}: ${violation}`));
  }
  // The proof library runs in blob workers; without this no CLAIM, TRANSFER, LIST or STAKE ever reaches the wallet.
  const workerAnswer = await page.evaluate(() => new Promise((resolveWorker) => {
    const code = "WebAssembly.compile(new Uint8Array([0,97,115,109,1,0,0,0])).then(() => self.postMessage('ran'))";
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    worker.onmessage = (event) => resolveWorker(event.data);
    worker.onerror = () => resolveWorker('blocked');
    setTimeout(() => resolveWorker('no answer'), 5_000);
  }));
  if (workerAnswer !== 'ran') failures.push(`blob worker: ${workerAnswer}`);
  const canaryViolations = await page.evaluate(async (origin) => {
    const before = window.__cspViolations?.length ?? 0;
    await fetch(`${origin}/`).catch(() => undefined);
    await new Promise((resolveTick) => setTimeout(resolveTick, 100));
    return (window.__cspViolations ?? []).slice(before);
  }, CANARY_ORIGIN);
  if (!canaryViolations.some((violation) => violation.startsWith('connect-src') && violation.includes(CANARY_ORIGIN))) {
    failures.push(`canary: a request to ${CANARY_ORIGIN} was not reported as a connect-src violation`);
  }
} finally {
  await browser.close();
  await new Promise((resolveClose, rejectClose) => server.close((error) => error
    ? rejectClose(error)
    : resolveClose()));
}

if (failures.length > 0) throw new Error(`CSP violations detected:\n${failures.join('\n')}`);
console.log(`CSP check passed for ${routes.length} production routes with ${nodeOrigins.length > 0
  ? `the VPS policy (connect-src adds ${nodeOrigins.join(', ')})`
  : 'Netlify headers'}; a request to a non-node origin was blocked.`);

// The node origins come from this process's environment; the dist being checked must be the build made with them.
async function assertBuildListsNodeOrigins(origins) {
  if (origins.length === 0) return;
  const assetsDirectory = resolve(distDirectory, 'assets');
  const scripts = (await readdir(assetsDirectory)).filter((name) => name.endsWith('.js'));
  const sources = await Promise.all(scripts.map((name) => readFile(resolve(assetsDirectory, name), 'utf8')));
  const missing = origins.filter((origin) => !sources.some((source) => source.includes(origin)));
  if (missing.length > 0) {
    throw new Error(`dist was not built with VITE_ZSAT_NODE_URLS ${origins.join(',')}: no script names ${missing}`);
  }
}

function parseNetlifyHeaders(contents) {
  const responseHeaders = {};
  let isWildcardRule = false;
  for (const line of contents.split(/\r?\n/)) {
    if (line.trim() === '/*') {
      isWildcardRule = true;
      continue;
    }
    if (line && !/^\s|#/.test(line)) isWildcardRule = false;
    if (!isWildcardRule || !line.trim() || line.trimStart().startsWith('#')) continue;
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    responseHeaders[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return responseHeaders;
}
