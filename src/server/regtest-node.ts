// A real validator node (node-api/main.mjs) on the dev server's regtest bitcoind, so the browser reads chain state,
// fees and the note scan, and broadcasts, exactly as in nodes mode. The dev server itself stays the regtest wallet.
// The E2E runtime funds the relay from its mature regtest wallet so node transactions can use full privacy.
import { execFile as execFileCallback, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { findFreePort, stopChildProcess } from './regtest-utils';
import { validator, validatorConfig } from './regtest-paths';

const NODE_READY_TIMEOUT_MS = 60_000;
const NODE_POLL_SECONDS = process.env.ZSAT_POLL_SECONDS ?? '1';
const execFile = promisify(execFileCallback);

// The CLI runs only when started by its real path (it compares argv[1] with import.meta.url), and the validator package
// is reached through a symlink, as is /tmp on macOS.
function nodeSignKeyCli() {
  return realpathSync(join(validator, 'node-api/node-sign-key.mjs'));
}

export type RegtestNodeOptions = {
  rpcUrl: string;
  cookiePath: string;
  startHeight: number;
  dataDirectory: string;
  // The validator config the node runs (ZSAT_CONFIG); the validator's own regtest config by default.
  configPath?: string;
  // A fixed API port, for a build whose node URL is set at build time (the regtest-nodes E2E); any free port otherwise.
  port?: number;
  // The bitcoind wallet the relay funds node-paid transactions from.
  relay?: { walletName: string; payoutScriptHex: string };
  existingNodePublicKey?: string;
  // The rule upgrade the node signals in its DIGESTs (ZSAT_DIGEST_UPGRADE_SIGNAL), for the upgrade E2E.
  upgrade?: RegtestUpgradeSignal;
};

export type RegtestUpgradeSignal = { lane: 'normal' | 'emergency'; version: number };

// ZSAT_DIGEST_UPGRADE_SIGNAL is lane:V:rule_hash. The hash is the linked validator's own for V, read from its checkout
// by path (no browser entry exports it): a rule hash can be confidential until its proposal is on chain, so it stays
// in this process and the node's environment, and is never returned or logged.
async function upgradeSignalSetting(upgrade: RegtestUpgradeSignal): Promise<string> {
  // The package is reached through node_modules/zerosats-validator, a link to the checkout's e2e1 directory.
  const checkout = join(realpathSync(validator), '..');
  const hashes = await import(join(checkout, 'packages/zsat-core/src/params/upgrade-rule-hashes.mjs'));
  const ruleHash = hashes.implementedUpgradeRuleHash(upgrade.version) as string | null;
  if (!ruleHash) throw new Error(`the linked validator implements no rule version ${upgrade.version}`);
  return `${upgrade.lane}:${upgrade.version}:${ruleHash}`;
}

export type RegtestNode = {
  url: string;
  child: ChildProcess;
  nodePublicKey: string;
  nodeSigningKeyPath: string;
};

async function waitForStatus(url: string, child: ChildProcess) {
  const deadline = Date.now() + NODE_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`node-api PID ${child.pid ?? 'unknown'} exited while waiting on port ${new URL(url).port}`);
    }
    try {
      if ((await fetch(`${url}/status`, { signal: AbortSignal.timeout(2_000) })).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(`node-api PID ${child.pid ?? 'unknown'} did not answer port ${new URL(url).port} before timeout`);
}

export async function startRegtestNode(options: RegtestNodeOptions): Promise<RegtestNode> {
  const port = options.port ?? await findFreePort();
  const relayEnvironment = options.relay
    ? {
      ZSAT_RELAY_ENABLED: 'true',
      ZSAT_RELAY_NODE_PAYOUT_SCRIPT_HEX: options.relay.payoutScriptHex,
      // A fresh key per session; relay carrier keys never leave this regtest run.
      ZSAT_RELAY_CARRIER_SEED_HEX: randomBytes(32).toString('hex'),
      ZSAT_RELAY_CARRIER_INDEX_FILE: join(options.dataDirectory, 'relay-carrier-index.json'),
      ZSAT_RELAY_QUOTES_FILE: join(options.dataDirectory, 'relay-quotes.json'),
    }
    : {};
  await mkdir(options.dataDirectory, { recursive: true, mode: 0o700 });
  // A seed-based relay refuses to start without its counter file (validator 6da6221b7): this run starts at index 0.
  if (options.relay && !options.existingNodePublicKey) {
    await writeFile(join(options.dataDirectory, 'relay-carrier-index.json'),
      'zsat-relay-carrier-index-v1\nnext_index=0\n', { mode: 0o600 });
  }
  const nodeSigningKeyPath = join(options.dataDirectory, 'node-sign.key');
  const keyGeneratorPath = nodeSignKeyCli();
  const generatedKey = options.existingNodePublicKey ? null
    : await execFile(process.execPath, [keyGeneratorPath, 'generate', '--out', nodeSigningKeyPath], {
      cwd: validator,
    });
  const nodePublicKey = options.existingNodePublicKey ?? generatedKey!.stdout.trim();
  if (!/^[0-9a-f]{64}$/.test(nodePublicKey)) throw new Error('node-sign-key printed an invalid public key');
  const walletPath = options.relay ? `/wallet/${options.relay.walletName}` : '';
  const child = spawn(process.execPath, [join(validator, 'node-api/main.mjs')], {
    cwd: validator,
    stdio: process.env.ZSAT_REGTEST_NODE_LOG === '1' ? 'inherit' : 'ignore',
    env: {
      ...process.env,
      ZSAT_NETWORK: 'regtest',
      ZSAT_CONFIG: options.configPath ?? validatorConfig,
      ZSAT_START_HEIGHT: String(options.startHeight),
      ZSAT_API_HOST: '127.0.0.1',
      ZSAT_API_PORT: String(port),
      ZSAT_BITCOIND_RPC_URL: `${options.rpcUrl}${walletPath}`,
      ZSAT_BITCOIND_CREDENTIALS: options.cookiePath,
      ZSAT_POLL_SECONDS: NODE_POLL_SECONDS,
      ZSAT_NODE_SIGN_KEY_FILE: nodeSigningKeyPath,
      // Per run, like the key: the default ./node-digest-state.json in the package would carry a finished run's
      // pending DIGEST inputs into the next run.
      ZSAT_DIGEST_STATE_FILE: join(options.dataDirectory, 'digest-state.json'),
      ZSAT_PUBLIC_API_URL: `http://127.0.0.1:${port}`,
      ...relayEnvironment,
      ...(options.upgrade ? { ZSAT_DIGEST_UPGRADE_SIGNAL: await upgradeSignalSetting(options.upgrade) } : {}),
    },
  });
  const url = `http://127.0.0.1:${port}`;
  try {
    await waitForStatus(url, child);
  } catch (error) {
    await stopChildProcess(child, 'node-api');
    throw error;
  }
  return { url, child, nodePublicKey, nodeSigningKeyPath };
}

export async function signRegtestUnstake(node: RegtestNode, stakeTxid: string): Promise<string> {
  if (!/^[0-9a-f]{64}$/.test(stakeTxid)) throw new Error('STAKE_TXID_INVALID');
  const keyGeneratorPath = nodeSignKeyCli();
  let result: { stdout: string };
  try {
    result = await execFile(process.execPath, [keyGeneratorPath, 'unstake', '--in', node.nodeSigningKeyPath,
      '--stake-txid', stakeTxid], { cwd: validator });
  } catch (error) {
    const stderr = typeof error === 'object' && error !== null && 'stderr' in error
      ? String(error.stderr).trim() : '';
    const cliErrors = ['USAGE', 'STAKE_TXID_INVALID', 'NODE_SIGN_KEY_PERMISSIONS', 'NODE_SIGN_KEY_INVALID'];
    throw new Error(cliErrors.includes(stderr) ? stderr : 'NODE_SIGN_KEY_INVALID');
  }
  if (!/^[0-9a-f]{128}\n$/.test(result.stdout)) throw new Error('NODE_SIGN_KEY_INVALID');
  return result.stdout.trim();
}

// The same node on its port with its signing key, data directory and DIGEST state, under new options (the upgrade it
// signals): the node only reads them at start.
export async function restartRegtestNode(previous: RegtestNode, options: RegtestNodeOptions): Promise<RegtestNode> {
  await stopRegtestNode(previous);
  return startRegtestNode({ ...options, port: Number(new URL(previous.url).port),
    existingNodePublicKey: previous.nodePublicKey });
}

export async function stopRegtestNode(node: RegtestNode | null) {
  if (!node) return;
  await stopChildProcess(node.child, 'node-api');
}
