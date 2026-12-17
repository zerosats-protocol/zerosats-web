import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
// The regtest-nodes build reads this node (scripts/e2e-regtest-node.mjs); the port is fixed at build time.
import {
  LIAR_CONTROL_PORT, LIAR_CONTROL_URL, LIAR_NODE_PORT, LIAR_NODE_URL, LIAR_WEB_PORT,
  REGTEST_NODE_PORT, REGTEST_NODE_URL, REGTEST_WALLET_HELPER_PORT, REGTEST_WALLET_HELPER_URL,
} from './tests/e2e/helpers/regtest-nodes-ports';

for (const key of ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY']) delete process.env[key];
// From validator 9a1d46e31 the node refuses to start on any Node but the pinned release, so the regtest node runs on
// that binary (override with ZSAT_VALIDATOR_NODE; other servers keep the Node that runs Playwright).
const PINNED_NODE = process.env.ZSAT_VALIDATOR_NODE
  ?? `${process.env.HOME}/.local/node-v22.23.5-darwin-arm64/bin/node`;
const REGTEST_NODE_BINARY = existsSync(PINNED_NODE) ? PINNED_NODE : 'node';
process.env.no_proxy = '127.0.0.1,localhost';
process.env.NO_PROXY = '127.0.0.1,localhost';
// E2E builds are not deploys: they test against whatever archive is linked, so they take its own commit as
// WEB_VALIDATOR_REF. A deploy must still pass the ref it intends (scripts/validator-exports.mjs).
process.env.WEB_VALIDATOR_REF ??= readFileSync(
  join(dirname(realpathSync('node_modules/zerosats-validator')), '.zsat-validator-commit'), 'utf8').trim();

type WebServer = { command: string } & Record<string, unknown>;

// Every server starts in parallel (three of them are production builds), which is more than an 8 GB Mac can take
// alongside the rest. E2E_WEB_SERVERS limits a run to the servers whose command contains one of its comma-separated
// words, for example "e2e-regtest-node.mjs,dist-regtest-nodes" for the regtest-nodes project alone.
// E2E_PREBUILT=1 serves the build directories as they are, without the "node scripts/build.mjs <dir> && " step, so
// a run can build first (alone) and test after: the build and the chain never peak together.
function selectWebServers(servers: WebServer[]): WebServer[] {
  const words = (process.env.E2E_WEB_SERVERS ?? '').split(',').map((word) => word.trim()).filter(Boolean);
  const selected = words.length === 0
    ? servers
    : servers.filter((server) => words.some((word) => server.command.includes(word)));
  if (process.env.E2E_PREBUILT !== '1') return selected;
  return selected.map((server) => ({
    ...server,
    command: server.command.replace(/^node scripts\/build\.mjs \S+ && /, ''),
  }));
}

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  reporter: 'list',
  projects: [
    {
      name: 'development',
      testIgnore: ['**/production*.spec.ts', '**/regtest-flow.spec.ts', '**/regtest-liar*.spec.ts', '**/preview-build.spec.ts', '**/signet-nodes.spec.ts',
        '**/regtest-nodes.spec.ts', '**/regtest-nodes-voucher.spec.ts', '**/regtest-nodes-pending-spend.spec.ts', '**/regtest-nodes-referral.spec.ts',
        '**/regtest-nodes-referral-buy.spec.ts', '**/regtest-nodes-buy-only-referral.spec.ts',
        '**/regtest-nodes-navigation.spec.ts',
        '**/regtest-nodes-wallet-session.spec.ts', '**/regtest-nodes-single-utxo.spec.ts', '**/regtest-nodes-backup-prompt.spec.ts',
        '**/regtest-nodes-referral-batch.spec.ts', '**/regtest-nodes-wallet-panel-shots.spec.ts',
        '**/regtest-nodes-refund-spend.spec.ts', '**/regtest-nodes-btc-*.spec.ts',
        '**/regtest-nodes-mint-in-flight.spec.ts', '**/regtest-nodes-reorg.spec.ts',
        '**/regtest-nodes-sent-notice.spec.ts', '**/rehearsal-*.spec.ts',
        // Hours long (two rule upgrades): run on its own, not with the thirteen files above.
        '**/regtest-nodes-upgrade.spec.ts'],
    },
    {
      // The rehearsal's own proof keys and what its first phase shows, on a rehearsal dev server: E2E_WEB_SERVERS="--port 4280".
      name: 'rehearsal-proofs',
      testMatch: '**/rehearsal-*.spec.ts',
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: 'http://127.0.0.1:4280', trace: 'retain-on-failure',
        launchOptions: { args: ['--no-proxy-server'] } },
    },
    {
      name: 'regtest-flow',
      testMatch: '**/regtest-flow.spec.ts',
      fullyParallel: false,
      use: {
        ...devices['iPhone 13'],
        browserName: 'chromium',
        baseURL: 'http://127.0.0.1:4275',
        trace: 'retain-on-failure',
        launchOptions: { args: ['--no-proxy-server'] },
      },
    },
    {
      // The VPS internal-test build: signet, nodes mode, a node that is not reachable from the test.
      name: 'signet-nodes',
      testMatch: '**/signet-nodes.spec.ts',
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: 'http://127.0.0.1:4277', trace: 'retain-on-failure',
        launchOptions: { args: ['--no-proxy-server'] } },
    },
    {
      // Nodes mode against a real node-api over the browser's own fetch (the signet-nodes node is unreachable).
      name: 'regtest-nodes',
      testMatch: ['**/regtest-nodes.spec.ts', '**/regtest-nodes-referral.spec.ts',
        '**/regtest-nodes-voucher.spec.ts', '**/regtest-nodes-pending-spend.spec.ts',
        '**/regtest-nodes-wallet-session.spec.ts', '**/regtest-nodes-backup-prompt.spec.ts',
        '**/regtest-nodes-referral-buy.spec.ts', '**/regtest-nodes-buy-only-referral.spec.ts',
        '**/regtest-nodes-navigation.spec.ts', '**/regtest-nodes-single-utxo.spec.ts',
        '**/regtest-nodes-referral-batch.spec.ts', '**/regtest-nodes-wallet-panel-shots.spec.ts',
        '**/regtest-nodes-refund-spend.spec.ts',
        '**/regtest-nodes-mint-in-flight.spec.ts', '**/regtest-nodes-reorg.spec.ts',
        '**/regtest-nodes-sent-notice.spec.ts',
        // Hours long (two rule upgrades): run on its own, not with the thirteen files above.
        '**/regtest-nodes-upgrade.spec.ts'],
      // A wrong selector fails within a minute; only the chain-wait helpers in the spec wait longer.
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: 'http://127.0.0.1:4278', trace: 'retain-on-failure',
        screenshot: 'only-on-failure', actionTimeout: 60_000, launchOptions: { args: ['--no-proxy-server'] } },
    },
    {
      // The same build against a node under the "btc-10pct" MINT referral: start the run with
      // ZSAT_E2E_MINT_REFERRAL_MODE=btc-10pct (the node server inherits it) and run this project alone.
      name: 'regtest-nodes-btc',
      testMatch: '**/regtest-nodes-btc-*.spec.ts',
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: 'http://127.0.0.1:4278', trace: 'retain-on-failure',
        screenshot: 'only-on-failure', actionTimeout: 60_000, launchOptions: { args: ['--no-proxy-server'] } },
    },
    {
      name: 'preview-build',
      testMatch: '**/preview-build.spec.ts',
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: 'http://127.0.0.1:4276', trace: 'retain-on-failure',
        launchOptions: { args: ['--no-proxy-server'] } },
    },
    {
      // A lying node (MAINNET-CHECKLIST M13): the build lists the honest regtest node and a proxy that rewrites one kind
      // of answer. Run on its own: E2E_WEB_SERVERS="e2e-regtest-node.mjs,e2e-liar-proxy.mjs,dist-regtest-liar".
      name: 'regtest-liar',
      testMatch: '**/regtest-liar*.spec.ts',
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: `http://127.0.0.1:${LIAR_WEB_PORT}`,
        trace: 'retain-on-failure', screenshot: 'only-on-failure', actionTimeout: 60_000,
        launchOptions: { args: ['--no-proxy-server'] } },
    },
    { name: 'production', testMatch: '**/production*.spec.ts', use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: 'http://127.0.0.1:4274', trace: 'retain-on-failure', launchOptions: { args: ['--no-proxy-server'] } } },
  ],
  use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: 'http://127.0.0.1:4273', trace: 'retain-on-failure', launchOptions: { args: ['--no-proxy-server'] } },
  webServer: selectWebServers([
    {
      command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4273',
      url: 'http://127.0.0.1:4273',
      reuseExistingServer: false,
      timeout: 30_000,
      // SIGTERM lets a dev server stop any regtest bitcoind it started and remove the datadir. Vite runs directly, not
      // through npx: Playwright waits for the process it started, and npx would exit before Vite finished cleaning up.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 60_000 },
      env: { no_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost', ZSAT_E2E: '1' },
    },
    {
      command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4275',
      url: 'http://127.0.0.1:4275',
      reuseExistingServer: false,
      timeout: 30_000,
      // SIGTERM lets the dev server stop its regtest bitcoind and remove the datadir (Vite runs directly, see above).
      gracefulShutdown: { signal: 'SIGTERM', timeout: 60_000 },
      env: { no_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost', ZSAT_E2E: '1' },
    },
    {
      command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4280 --strictPort',
      url: 'http://127.0.0.1:4280',
      reuseExistingServer: false,
      timeout: 30_000,
      env: { no_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost',
        VITE_ZSAT_NETWORK: 'rehearsal', VITE_ZSAT_DATA_SOURCE: 'mock' },
    },
    { command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4274', url: 'http://127.0.0.1:4274', reuseExistingServer: false, timeout: 120_000, env: { no_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost', VITE_ZSAT_NETWORK: 'regtest' } },
    {
      command: 'npm run build:preview && npx vite preview --outDir dist-preview --host 127.0.0.1 --port 4276',
      url: 'http://127.0.0.1:4276',
      reuseExistingServer: false,
      timeout: 180_000,
      env: { no_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost' },
    },
    {
      command: 'node scripts/build.mjs dist-signet-nodes && npx vite preview --outDir dist-signet-nodes --host 127.0.0.1 --port 4277',
      url: 'http://127.0.0.1:4277',
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        no_proxy: '127.0.0.1,localhost',
        NO_PROXY: '127.0.0.1,localhost',
        VITE_ZSAT_NETWORK: 'signet',
        VITE_ZSAT_DATA_SOURCE: 'nodes',
        VITE_ZSAT_NODE_URLS: 'https://203.0.113.7:8443',
        ZSAT_EXTRA_SIGNET_ORIGINS: 'https://203.0.113.7',
      },
    },
    {
      command: `${REGTEST_NODE_BINARY} scripts/e2e-regtest-node.mjs ${REGTEST_NODE_PORT} ${REGTEST_WALLET_HELPER_PORT}`,
      // Ready once the node has replayed to the tip (the helper port opens then).
      url: `${REGTEST_WALLET_HELPER_URL}/ready`,
      reuseExistingServer: false,
      timeout: 120_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
      env: { no_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost',
        // btc-10pct runs the node under mainnet's MINT referral (project regtest-nodes-btc); unset, zsat-note-v1.
        ZSAT_E2E_MINT_REFERRAL_MODE: process.env.ZSAT_E2E_MINT_REFERRAL_MODE ?? '' },
    },
    {
      command: `node scripts/e2e-liar-proxy.mjs ${LIAR_NODE_PORT} ${REGTEST_NODE_URL} ${LIAR_CONTROL_PORT}`,
      url: `${LIAR_CONTROL_URL}/state`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { no_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost' },
    },
    {
      command: `node scripts/build.mjs dist-regtest-liar && npx vite preview --outDir dist-regtest-liar --host 127.0.0.1 --port ${LIAR_WEB_PORT}`,
      url: `http://127.0.0.1:${LIAR_WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        no_proxy: '127.0.0.1,localhost',
        NO_PROXY: '127.0.0.1,localhost',
        VITE_ZSAT_NETWORK: 'regtest',
        VITE_ZSAT_DATA_SOURCE: 'nodes',
        VITE_ZSAT_NODE_URLS: `${REGTEST_NODE_URL},${LIAR_NODE_URL}`,
      },
    },
    {
      command: 'node scripts/build.mjs dist-regtest-nodes && npx vite preview --outDir dist-regtest-nodes --host 127.0.0.1 --port 4278',
      url: 'http://127.0.0.1:4278',
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        no_proxy: '127.0.0.1,localhost',
        NO_PROXY: '127.0.0.1,localhost',
        VITE_ZSAT_NETWORK: 'regtest',
        VITE_ZSAT_DATA_SOURCE: 'nodes',
        VITE_ZSAT_NODE_URLS: REGTEST_NODE_URL,
      },
    },
  ]),
});
