// A real validator node for the regtest-nodes E2E project: the regtest dev server's bitcoind and node-api
// (src/server/regtest-runtime.ts), with the node on a fixed port that the nodes-mode build is configured with.
// Runs until Playwright stops it, then stops both and removes the datadir. A second, test-only port serves what a
// browser wallet extension's own backend would: funding a test address, its UTXOs, and mining (chain helper).
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'vite';
import { setWalletNetwork } from 'zerosats-validator/wallet-api';

const port = Number(process.argv[2]);
const helperPort = Number(process.argv[3]);
for (const value of [port, helperPort]) {
  if (!Number.isSafeInteger(value) || value < 1024 || value > 65_535) {
    throw new RangeError('usage: e2e-regtest-node.mjs <node port> <wallet helper port>');
  }
}
const SATS_PER_BTC = 100_000_000;
const MAX_FUNDED_OUTPUTS = 8;
const NODE_SYNC_TIMEOUT_MS = 120_000;
// Replaying thousands of freshly mined blocks (to the mint close) takes the node longer than a startup catch-up.
const LONG_MINE_SYNC_TIMEOUT_MS = 30 * 60_000;
const MAX_HELPER_BODY_BYTES = 1024;

process.env.VITE_ZSAT_NETWORK = 'regtest';
// The node accepts whole seconds only (1 to 3600).
process.env.ZSAT_POLL_SECONDS = '1';
const vite = await createServer({ server: { middlewareMode: true }, logLevel: 'error' });
const { RegtestRuntime } = await vite.ssrLoadModule('/src/server/regtest-runtime.ts');
setWalletNetwork('regtest');
const runtime = new RegtestRuntime({ nodePort: port });
const MAX_MINE_BATCH_BLOCKS = 100;

let stopping = null;
let helper = null;
function stop(signal) {
  stopping ??= (async () => {
    if (helper?.listening) {
      const helperServer = helper;
      helperServer.closeAllConnections();
      await new Promise((resolveClose) => {
        const closeTimer = setTimeout(() => {
          process.stderr.write(`wallet helper port ${helperPort} did not close within 5000 ms\n`);
          resolveClose();
        }, 5_000);
        helperServer.close((error) => {
          clearTimeout(closeTimer);
          if (error) process.stderr.write(`wallet helper port ${helperPort} close failed: ${error.message}\n`);
          resolveClose();
        });
      });
      helper = null;
    }
    await runtime.stop();
    await vite.close();
  })();
  if (signal) process.exitCode = signal === 'SIGINT' ? 130 : 143;
  return stopping;
}
process.on('SIGTERM', () => { void stop('SIGTERM'); });
process.on('SIGINT', () => { void stop('SIGINT'); });
process.on('uncaughtException', (error) => {
  process.stderr.write(`${error.stack ?? String(error)}\n`);
  void stop().catch((cleanupError) => {
    process.stderr.write(`regtest cleanup failed: ${cleanupError instanceof Error ? cleanupError.stack : String(cleanupError)}\n`);
    process.exitCode = 1;
  });
  process.exitCode = 1;
});
process.on('unhandledRejection', (reason) => {
  process.stderr.write(`${reason instanceof Error ? reason.stack : String(reason)}\n`);
  void stop().catch((cleanupError) => {
    process.stderr.write(`regtest cleanup failed: ${cleanupError instanceof Error ? cleanupError.stack : String(cleanupError)}\n`);
    process.exitCode = 1;
  });
  process.exitCode = 1;
});
process.once('beforeExit', () => { void stop(); });

try {
  await runtime.connect();
  // One block after the node's start height, so the node has a chain state to serve.
  const address = await runtime.rpc('getnewaddress', '', 'bech32', 'zsat-web');
  await runtime.rpc('generatetoaddress', 1, address);
  // The node replays from the mint start height; the helper (and so the test run) starts once it reached the tip.
  await waitForNodeTip(await runtime.rpc('getblockcount'));
  helper = createHttpServer(handleHelperRequest).listen(helperPort, '127.0.0.1');
  process.stdout.write(`regtest node ready at http://127.0.0.1:${port}, wallet helper at ${helperPort}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  try {
    await stop();
  } catch (stopError) {
    process.stderr.write(`regtest cleanup failed: ${stopError instanceof Error ? stopError.stack : String(stopError)}\n`);
    process.exitCode = 1;
  }
}

async function waitForNodeTip(tipHeight, timeoutMs = NODE_SYNC_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let lastProblem = 'no answer yet';
  while (Date.now() <= deadline) {
    try {
      // A node still syncing with bitcoind answers { syncing: true } without a height.
      const status = await (await fetch(`http://127.0.0.1:${port}/status`, {
        signal: AbortSignal.timeout(2_000),
      })).json();
      if (status.height >= tipHeight) return;
      lastProblem = status.syncing ? 'still syncing' : `at height ${status.height}`;
    } catch (error) {
      // The node's API can be briefly unreachable while it finishes its startup sync.
      lastProblem = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
  }
  throw new Error(`node-api port ${port} did not reach height ${tipHeight}: ${lastProblem}`);
}

async function minerAddress() {
  return runtime.rpc('getnewaddress', '', 'bech32', 'zsat-web');
}

// POST /fund {address, outputs: [sats…]} pays each amount to the address and mines it; GET /utxos?address= lists the
// address's confirmed outputs; GET /mempool lists the mempool's txids; POST /mine {blocks} mines; GET /ready answers once
// the node has caught up.
async function helperResult(request, url) {
  if (request.method === 'GET' && url.pathname === '/ready') return { ready: true };
  if (request.method === 'GET' && url.pathname === '/height') {
    return { height: await runtime.rpc('getblockcount') };
  }
  // The txids waiting in the mempool: a drill case that leaves one there (a signed BUY that was never mined) makes the
  // next BUY of the same wallet spend the same confirmed output again (GET /utxos lists the confirmed set only).
  if (request.method === 'GET' && url.pathname === '/mempool') {
    return { txids: await runtime.rpc('getrawmempool') };
  }
  if (request.method === 'GET' && url.pathname === '/node-public-key') {
    return runtime.nodePublicKey();
  }
  if (request.method === 'GET' && url.pathname === '/transaction') {
    const txid = url.searchParams.get('txid') ?? '';
    const height = Number(url.searchParams.get('height'));
    if (!/^[0-9a-f]{64}$/.test(txid) || !Number.isSafeInteger(height) || height < 0) {
      throw new RangeError('transaction query needs a txid and block height');
    }
    const blockHash = await runtime.rpc('getblockhash', height);
    const block = await runtime.rpc('getblock', blockHash, 2);
    const transaction = block.tx.find((entry) => entry.txid === txid);
    if (!transaction) throw new RangeError('transaction is absent from the requested block');
    return { vout: transaction.vout };
  }
  if (request.method === 'GET' && url.pathname === '/raw-tx') {
    const txid = url.searchParams.get('txid');
    if (!txid || !/^[0-9a-f]{64}$/.test(txid)) throw new RangeError('TXID_INVALID');
    return runtime.rpc('getrawtransaction', txid, true);
  }
  if (request.method === 'GET' && url.pathname === '/utxos') {
    const address = url.searchParams.get('address') ?? '';
    const scan = await runtime.rpc('scantxoutset', 'start', [`addr(${address})`]);
    return scan.unspents.map((unspent) => ({
      txid: unspent.txid,
      vout: unspent.vout,
      satoshis: Math.round(unspent.amount * SATS_PER_BTC),
      scriptPk: unspent.scriptPubKey,
      address,
    }));
  }
  if (request.method === 'POST' && url.pathname === '/unstake-signature') {
    const body = await readHelperJson(request);
    if (typeof body.stakeTxid !== 'string' || !/^[0-9a-f]{64}$/.test(body.stakeTxid)) {
      throw new RangeError('STAKE_TXID_INVALID');
    }
    return { signature: await runtime.signUnstake(body.stakeTxid) };
  }
  const body = JSON.parse(await new Promise((resolveBody) => {
    let text = '';
    request.on('data', (chunk) => { text += chunk; });
    request.on('end', () => resolveBody(text || '{}'));
  }));
  if (request.method === 'POST' && url.pathname === '/fund') {
    if (!Array.isArray(body.outputs) || body.outputs.length < 1 || body.outputs.length > MAX_FUNDED_OUTPUTS) {
      throw new RangeError(`outputs must list 1 to ${MAX_FUNDED_OUTPUTS} amounts`);
    }
    const txids = [];
    for (const sats of body.outputs) {
      txids.push(await runtime.rpc('sendtoaddress', body.address, sats / SATS_PER_BTC, 'zsat-web'));
    }
    await runtime.rpc('generatetoaddress', 1, await minerAddress());
    return { txids };
  }
  if (request.method === 'POST' && url.pathname === '/mine') {
    const hashes = await mineBlocks(Number(body.blocks ?? 1));
    return { hashes };
  }
  if (request.method === 'POST' && url.pathname === '/mine-and-wait') {
    const hashes = await mineBlocks(Number(body.blocks ?? 1));
    const tipHeight = await runtime.rpc('getblockcount');
    await waitForNodeTip(tipHeight, LONG_MINE_SYNC_TIMEOUT_MS);
    return { hashes, tipHeight };
  }
  // POST /mine-transactions {txids} mines one block holding exactly these mempool transactions, in this order.
  if (request.method === 'POST' && url.pathname === '/mine-transactions') {
    return mineExactly(body.txids);
  }
  // POST /reorg {depth} replaces the last `depth` blocks with depth + 1 empty ones; their transactions go back to the
  // mempool and stay there until a later block takes them.
  if (request.method === 'POST' && url.pathname === '/reorg') {
    return reorg(Number(body.depth));
  }
  // POST /restart-node {upgrade?: {lane, version}}: with `upgrade`, the node signals that rule upgrade from now on.
  if (request.method === 'POST' && url.pathname === '/restart-node') {
    const restarted = await runtime.restartNode(upgradeSignalRequest(body.upgrade));
    await waitForNodeTip(await runtime.rpc('getblockcount'), LONG_MINE_SYNC_TIMEOUT_MS);
    return restarted;
  }
  throw new RangeError(`unknown wallet helper route ${url.pathname}`);
}

function upgradeSignalRequest(upgrade) {
  if (upgrade === undefined) return undefined;
  if (!['normal', 'emergency'].includes(upgrade?.lane) || !Number.isSafeInteger(upgrade?.version)
    || upgrade.version < 2 || upgrade.version > 0xffff) {
    throw new RangeError('upgrade must be {lane: "normal" | "emergency", version: 2 to 65535}');
  }
  return { lane: upgrade.lane, version: upgrade.version };
}

async function readHelperJson(request) {
  let text = '';
  let byteLength = 0;
  for await (const chunk of request) {
    byteLength += chunk.length;
    if (byteLength > MAX_HELPER_BODY_BYTES) throw new RangeError('request body is too large');
    text += chunk.toString('utf8');
  }
  return JSON.parse(text || '{}');
}

async function mineBlocks(blockCount) {
  if (!Number.isSafeInteger(blockCount) || blockCount < 1) {
    throw new RangeError('blocks must be a positive safe integer');
  }
  const hashes = [];
  let remainingBlocks = blockCount;
  while (remainingBlocks > 0) {
    const batchBlocks = Math.min(MAX_MINE_BATCH_BLOCKS, remainingBlocks);
    hashes.push(...await runtime.rpc('generatetoaddress', batchBlocks, await minerAddress()));
    remainingBlocks -= batchBlocks;
  }
  return hashes;
}

async function mineExactly(txids) {
  if (!Array.isArray(txids) || txids.some((txid) => typeof txid !== 'string' || !/^[0-9a-f]{64}$/.test(txid))) {
    throw new RangeError('txids must list transaction ids');
  }
  const { hash } = await runtime.rpc('generateblock', await minerAddress(), txids);
  const tipHeight = await runtime.rpc('getblockcount');
  await waitForNodeBlock(tipHeight, hash);
  return { hash, tipHeight };
}

async function reorg(depth) {
  const height = await runtime.rpc('getblockcount');
  if (!Number.isSafeInteger(depth) || depth < 1 || depth >= height) throw new RangeError('depth is out of range');
  await runtime.rpc('invalidateblock', await runtime.rpc('getblockhash', height - depth + 1));
  for (let block = 0; block < depth; block += 1) await runtime.rpc('generateblock', await minerAddress(), []);
  return mineExactly([]);
}

// The node is on the new branch once it serves the block with this hash.
async function waitForNodeBlock(height, hash) {
  await waitForNodeTip(height);
  const deadline = Date.now() + NODE_SYNC_TIMEOUT_MS;
  while (Date.now() <= deadline) {
    const scan = await (await fetch(`http://127.0.0.1:${port}/notes/scan?fromHeight=${height}`, {
      signal: AbortSignal.timeout(5_000),
    })).json();
    if (scan.blocks?.some((block) => block.height === height && block.hash === hash)) return;
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
  }
  throw new Error(`node-api port ${port} did not reach block ${hash}`);
}

async function handleHelperRequest(request, response) {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  try {
    const result = await helperResult(request, url);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(result));
  } catch (error) {
    response.writeHead(400, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
}
