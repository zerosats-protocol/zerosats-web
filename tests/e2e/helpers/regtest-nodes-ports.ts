// The regtest-nodes E2E project's fixed ports (playwright.config.ts starts both, the specs use them).
export const REGTEST_NODE_PORT = 4290;
export const REGTEST_NODE_URL = `http://127.0.0.1:${REGTEST_NODE_PORT}`;
// Test-only: funds the injected test wallet, lists its outputs and mines (scripts/e2e-regtest-node.mjs).
export const REGTEST_WALLET_HELPER_PORT = 4291;
export const REGTEST_WALLET_HELPER_URL = `http://127.0.0.1:${REGTEST_WALLET_HELPER_PORT}`;
// The regtest-liar project (MAINNET-CHECKLIST M13): a lying node in front of the honest one
// (scripts/e2e-liar-proxy.mjs), its control port, and the build that lists both nodes.
export const LIAR_NODE_PORT = 4292;
export const LIAR_NODE_URL = `http://127.0.0.1:${LIAR_NODE_PORT}`;
export const LIAR_CONTROL_PORT = 4293;
export const LIAR_CONTROL_URL = `http://127.0.0.1:${LIAR_CONTROL_PORT}`;
export const LIAR_WEB_PORT = 4279;
