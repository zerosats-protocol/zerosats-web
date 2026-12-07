import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';

const validatorDirectory = resolve('node_modules/zerosats-validator');
const configPath = process.env.ZSAT_CONFIG;
const bitcoindBinary = process.env.ZSAT_BITCOIND ?? 'bitcoind';
const startHeight = Number(process.env.ZSAT_START_HEIGHT ?? 0);
// ZSAT_RECORD_FIXTURES=1 writes the node's raw answers to tests/fixtures/node-api-regtest (unit-test fixtures).
const recordFixtures = process.env.ZSAT_RECORD_FIXTURES === '1';
const fixtureDirectory = resolve('tests/fixtures/node-api-regtest');
const temporaryRoot = await mkdtemp(join(tmpdir(), 'zerosats-node-api-smoke-'));
const datadir = join(temporaryRoot, 'bitcoin');
const bitcoin = { child: null, rpcPort: 0, cookiePath: join(datadir, 'regtest', '.cookie'), spawnError: null };
const api = { child: null, port: 0, spawnError: null };
let clientModule;
let nodePoolModule;

try {
  if (!configPath) throw new Error('Set ZSAT_CONFIG to the validator regtest config.json path.');
  if (!Number.isSafeInteger(startHeight) || startHeight < 0) throw new Error('ZSAT_START_HEIGHT must be nonnegative.');
  await compileNodeTools();
  await startBitcoin();
  await startNodeApi();
  await bitcoinRpc('createwallet', ['node-api-smoke']);
  const miningAddress = await bitcoinRpc('getnewaddress', ['', 'bech32'], 'node-api-smoke');
  await bitcoinRpc('generatetoaddress', [Math.max(8, startHeight + 8), miningAddress]);
  await waitForNodeHeight();
  await printReadSummaries();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : 'node API smoke failed'}\n`);
  process.exitCode = 1;
} finally {
  await stopProcess(api.child, 'SIGTERM');
  await stopBitcoin();
  await rm(temporaryRoot, { recursive: true, force: true });
}

async function compileNodeTools() {
  const esbuildPath = resolve('node_modules/.bin/esbuild');
  await runCommand(esbuildPath, [
    resolve('src/api/node-client.ts'),
    resolve('src/api/node-pool.ts'),
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--target=node22',
    `--outdir=${temporaryRoot}`,
    '--out-extension:.js=.mjs',
  ]);
  clientModule = await import(pathToFileURL(join(temporaryRoot, 'node-client.mjs')).href);
  nodePoolModule = await import(pathToFileURL(join(temporaryRoot, 'node-pool.mjs')).href);
}

async function startBitcoin() {
  // bitcoind refuses a -datadir that does not exist yet.
  await mkdir(datadir, { recursive: true });
  bitcoin.rpcPort = await reservePort();
  bitcoin.child = spawn(bitcoindBinary, [
    '-regtest',
    `-datadir=${datadir}`,
    '-server=1',
    '-txindex=1',
    '-persistmempool=0',
    '-fallbackfee=0.0002',
    '-listen=0',
    '-connect=0',
    '-dnsseed=0',
    '-discover=0',
    '-rpcbind=127.0.0.1',
    '-rpcallowip=127.0.0.1',
    `-rpcport=${bitcoin.rpcPort}`,
  ], { stdio: 'ignore' });
  bitcoin.child.once('error', (error) => { bitcoin.spawnError = error; });
  await waitFor(async () => await bitcoinRpc('getblockcount') >= 0, 'Bitcoin Core RPC');
}

async function startNodeApi() {
  api.port = await reservePort();
  api.child = spawn(process.execPath, [join(validatorDirectory, 'node-api/main.mjs')], {
    cwd: validatorDirectory,
    stdio: 'ignore',
    env: {
      ...process.env,
      ZSAT_NETWORK: 'regtest',
      ZSAT_CONFIG: resolve(configPath),
      ZSAT_START_HEIGHT: String(startHeight),
      ZSAT_API_HOST: '127.0.0.1',
      ZSAT_API_PORT: String(api.port),
      ZSAT_BITCOIND_RPC_URL: `http://127.0.0.1:${bitcoin.rpcPort}`,
      ZSAT_BITCOIND_CREDENTIALS: bitcoin.cookiePath,
      ZSAT_POLL_SECONDS: '1',
    },
  });
  api.child.once('error', (error) => { api.spawnError = error; });
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${api.port}/status`);
    return response.ok;
  }, 'validator node API');
}

async function waitForNodeHeight() {
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${api.port}/status`);
    if (!response.ok) return false;
    const status = await response.json();
    return status.height >= 8;
  }, 'node API block sync');
}

async function printReadSummaries() {
  const nodeUrl = `http://127.0.0.1:${api.port}`;
  const client = new clientModule.NodeApiClient(nodeUrl, { retryDelaysMs: [100, 250] });
  const pool = nodePoolModule.createNodePool([nodeUrl], { network: 'regtest' });
  const protocolCheck = await pool.checkNodes();
  if (protocolCheck.nodes.length !== 1 || protocolCheck.warnings.length !== 0) {
    throw new Error(`Node protocol check failed: ${JSON.stringify(protocolCheck.warnings)}`);
  }
  process.stdout.write(`protocol-check: ${JSON.stringify({ passed: true, warnings: protocolCheck.warnings })}\n`);
  const digestCheck = await pool.digestsAtCommonHeight();
  if (digestCheck.acceptedNodes.length !== 1 || digestCheck.excludedNodes.length !== 0
    || digestCheck.warnings.length !== 0) {
    throw new Error(`Node digest check failed: ${JSON.stringify(digestCheck.warnings)}`);
  }
  process.stdout.write(`node-pool-digests: ${JSON.stringify({
    height: digestCheck.height,
    acceptedNodes: digestCheck.acceptedNodes.length,
    excludedNodes: digestCheck.excludedNodes.length,
    warnings: digestCheck.warnings,
  })}\n`);
  const status = await client.status();
  const params = await client.params();
  const lots = await client.marketLots({ limit: 100 });
  const price = await client.marketPrice();
  const mint = await client.mintStage();
  const notes = await client.notesScan(Math.max(0, status.height - 7), 8);
  const digests = await client.digests(status.height);
  const payloadCount = notes.blocks.reduce((count, block) => count + block.payloads.length, 0);
  const summaries = [
    ['status', { network: status.network, height: status.height, ruleVersion: status.ruleVersion }],
    ['params', { constantCount: Object.keys(params).length }],
    ['market/lots', { height: lots.height, total: lots.total, pageSize: lots.lots.length }],
    ['market/price', { available: price !== null }],
    ['mint/stage', { height: mint.height, soldShares: mint.soldShares }],
    ['notes/scan', { blocks: notes.blocks.length, payloads: payloadCount }],
    ['digests', { height: digests.height, records: digests.digests.length }],
  ];
  for (const [name, summary] of summaries) process.stdout.write(`${name}: ${JSON.stringify(summary)}\n`);
  if (recordFixtures) await recordRawFixtures(nodeUrl, status.height);
}

// Raw bodies, before any client validation, so the unit tests check the client against what a node really sends.
async function recordRawFixtures(nodeUrl, height) {
  const paths = {
    status: '/status',
    params: '/params',
    'market-lots': '/market/lots?limit=100',
    'market-price': '/market/price',
    'mint-stage': '/mint/stage',
    'notes-scan': '/notes/scan?fromHeight=1&limit=144',
    [`digests-${height}`]: `/digests/${height}`,
    'merkle-path-unknown': '/merkle/path/1',
    nullifiers: '/nullifiers/1',
  };
  for (const [name, path] of Object.entries(paths)) {
    const body = await (await fetch(`${nodeUrl}${path}`)).json();
    await writeFile(join(fixtureDirectory, `${name}.json`), `${JSON.stringify(body)}\n`);
  }
  process.stdout.write(`fixtures: recorded ${Object.keys(paths).length} at height ${height}\n`);
}

async function bitcoinRpc(method, params = [], walletName = '') {
  const credentials = (await readFile(bitcoin.cookiePath, 'utf8')).trim();
  const walletPath = walletName ? `/wallet/${encodeURIComponent(walletName)}` : '';
  const response = await fetch(`http://127.0.0.1:${bitcoin.rpcPort}${walletPath}`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(credentials).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '1.0', id: 'node-api-smoke', method, params }),
  });
  const result = await response.json();
  if (result.error) throw new Error(`Bitcoin Core RPC ${method} failed.`);
  return result.result;
}

async function waitFor(check, label) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (bitcoin.spawnError) throw new Error('Bitcoin Core failed to start.');
    if (api.spawnError) throw new Error('Validator node API failed to start.');
    if (bitcoin.child?.exitCode !== null && bitcoin.child?.exitCode !== undefined) {
      throw new Error('Bitcoin Core exited before becoming ready.');
    }
    if (api.child?.exitCode !== null && api.child?.exitCode !== undefined) {
      throw new Error('Validator node API exited before becoming ready.');
    }
    try {
      if (await check()) return;
    } catch {
      // RPC cookie creation and HTTP listener startup are asynchronous readiness conditions.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(`${label} did not become ready within 60 seconds.`);
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a local TCP port.');
  await new Promise((resolveClose, rejectClose) => server.close((error) => error ? rejectClose(error) : resolveClose()));
  return address.port;
}

async function stopBitcoin() {
  if (!bitcoin.child || bitcoin.child.exitCode !== null) return;
  try {
    await bitcoinRpc('stop');
  } catch {
    process.stderr.write('Bitcoin Core RPC stop failed; requesting SIGTERM as a cleanup fallback.\n');
    bitcoin.child.kill('SIGTERM');
  }
  await stopProcess(bitcoin.child, 'SIGTERM');
}

async function stopProcess(child, signal) {
  if (!child || child.exitCode !== null) return;
  child.kill(signal);
  await new Promise((resolveExit) => {
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      resolveExit();
    }, 5_000);
    child.once('exit', () => {
      clearTimeout(timeout);
      resolveExit();
    });
  });
}

async function runCommand(command, args) {
  await new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { stdio: 'ignore' });
    child.once('error', rejectRun);
    child.once('close', (code) => code === 0 ? resolveRun() : rejectRun(new Error(`Client build exited with ${code}.`)));
  });
}
