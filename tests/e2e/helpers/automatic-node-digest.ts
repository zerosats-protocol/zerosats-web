import { expect, type APIRequestContext } from '@playwright/test';
import { REGTEST_NODE_URL, REGTEST_WALLET_HELPER_URL } from './regtest-nodes-ports';
import { STATUS_DIGEST_INTERVAL_BLOCKS } from 'zerosats-validator/consensus/params';

export async function waitForAutomaticDigest(request: APIRequestContext, stakeTxid: string) {
  await expect.poll(async () => {
    const status = await (await request.get(`${REGTEST_NODE_URL}/status`)).json();
    const digest = status.digest;
    if (digest.state === 'error' || digest.state === 'no_stake') {
      return `${digest.state}: ${digest.lastError ?? 'no error details'}`;
    }
    if ((digest.state === 'ready' || digest.state === 'pending') && digest.stakeTxid === stakeTxid) {
      return 'ready';
    }
    return `${digest.state}: waiting for STAKE ${stakeTxid}`;
  }, { timeout: 2 * 60_000, message: `automatic DIGEST was not accepted for STAKE ${stakeTxid}` })
    .toBe('ready');
}

// The node sends its next DIGEST once the tip is 120 blocks past the last accepted one (144 minus its 24-block safety
// margin), so mining in steps of 20 lets each DIGEST be mined before the stake goes stale.
const MINING_STEP_BLOCKS = 20;

export async function mineToMarketOpening(request: APIRequestContext, targetHeight: number) {
  let height = (await (await request.get(`${REGTEST_WALLET_HELPER_URL}/height`)).json()).height as number;
  while (height < targetHeight) {
    height = await mineAndWait(request, Math.min(MINING_STEP_BLOCKS, targetHeight - height));
    await waitForFreshDigest(request, height);
  }
}

async function mineAndWait(request: APIRequestContext, blocks: number): Promise<number> {
  const response = await request.post(`${REGTEST_WALLET_HELPER_URL}/mine-and-wait`, {
    data: { blocks },
    timeout: 16 * 60_000,
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).tipHeight as number;
}

// Polls until the node's last accepted DIGEST covers the height, mining one block whenever a DIGEST waits in the
// mempool; a failure names the node's real digest state.
async function waitForFreshDigest(request: APIRequestContext, startHeight: number) {
  const deadline = Date.now() + 2 * 60_000;
  let height = startHeight;
  let latestDigestState = 'no /status answer yet';
  while (Date.now() < deadline) {
    const digest = (await (await request.get(`${REGTEST_NODE_URL}/status`)).json()).digest;
    latestDigestState = `${digest.state}: ${digest.lastError ?? 'no error details'}, `
      + `lastAcceptedHeight=${digest.lastAcceptedHeight}`;
    if (digest.state === 'error' || digest.state === 'no_stake') break;
    const acceptedHeight = digest.lastAcceptedHeight;
    const fresh = typeof acceptedHeight === 'number' && height - acceptedHeight <= STATUS_DIGEST_INTERVAL_BLOCKS;
    if (fresh && digest.state !== 'pending' && digest.state !== 'sending') return height;
    if (digest.state === 'pending') height = await mineAndWait(request, 1);
    else await new Promise((resolveWait) => setTimeout(resolveWait, 1_000));
  }
  throw new Error(`DIGEST fell behind at height ${height}: ${latestDigestState}`);
}
