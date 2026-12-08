import { spawn, type ChildProcess } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIdempotentCleanup, findFreePort, jsonSafe } from './regtest-utils';
import { stopRegtestResources } from './regtest-cleanup';
import { signPsbt } from './regtest-signer';
import type { MintRecord, WalletNotes } from './regtest-types';
import { validator, referralFixture, loadRegtestValidatorConfig, regtestValidatorConfigPath } from './regtest-paths';
import { MINT_DURATION_BLOCKS } from 'zerosats-validator/consensus/params';
import { buildDerivationMessage } from 'zerosats-validator/consensus/browser';
import { mintStartHeight } from '../node/network-params';
import { buildRegtestArgs, toPublicMarketSnapshot, toPublicRegtestStatus, readReferralDemoOrNull,
  type ReferralDemo, type PublicStatusInput } from './regtest-public';
import { createRegtestChainFollower } from './regtest-chain';
import { runRegtestMiningJob, type MiningJob } from './regtest-mining';
import { readRegtestDebugLogTail } from './regtest-debug-log';
import { restartRegtestNode, signRegtestUnstake, startRegtestNode, type RegtestNode } from './regtest-node';
import { RELAY_WALLET_NAME, fundRelayWallet } from './regtest-relay-wallet';
const STOP_RPC_TIMEOUT_MS = 10_000;
function regtestMintStartHeight(): number {
  const startHeight = mintStartHeight('regtest');
  if (startHeight === null) throw new Error('the validator has no regtest mint start height');
  return startHeight;
}
export class RegtestRuntime {
  constructor(private readonly options: { nodePort?: number } = {}) {}
  child: ChildProcess | null = null;
  private datadir = '';
  private rpcPort = 0;
  private rpcUrl = '';
  private cookiePath = '';
  private relayPayoutAddress = '';
  private tempRoot = '';
  private config: any;
  private follower: any = null;
  // The validator node the browser reads chain state, fees and the note scan from, as in nodes mode.
  private node: RegtestNode | null = null;
  private nodeStartOptions: Parameters<typeof startRegtestNode>[0] | null = null;
  private minerAddress = '';
  private firstWallet = 'zsat-web';
  private secondWallet = 'zsat-second';
  private firstAddress: string | null = null;
  private secondAddress: string | null = null;
  private firstNote: WalletNotes | null = null;
  private mint: MintRecord | null = null;
  private miningJob: MiningJob | null = null;
  private seedHex = '';
  secondWalletKeys: { spendSecret: string; viewSecretHex: string; ownerPk: string } | null = null;
  private marketSnapshotCache: { height: number; snapshot: any } | null = null;
  private referralDemo: ReferralDemo | null = null;
  private readonly stopOnce = createIdempotentCleanup(async () => {
    await stopRegtestResources({
      node: this.node, bitcoind: this.child, stopBitcoindRpc: () => this.rpc('stop'), datadir: this.tempRoot,
    });
  });
  private readonly mintWindowBlocks = MINT_DURATION_BLOCKS;
  async marketStatus() {
    if (!this.child) return { available: false, reason: 'local regtest wallet is not connected' };
    await this.syncFollower();
    const height = await this.rpc('getblockcount');
    const cached = this.marketSnapshotCache;
    if (cached && cached.height === height) return cached.snapshot;
    const replay = await this.replayMarket();
    const replayHeight = replay.marketPriceView.height;
    const [{ getMarketPriceView }, { nextTick, prevTick }] = await Promise.all([
      import(`${validator}/src/market-price-view.mjs`),
      import(`${validator}/src/price-ticks.mjs`),
    ]);
    const currentPrice = replay.marketPriceView.currentPrice;
    const prices: number[] = [];
    if (Number.isSafeInteger(currentPrice)) {
      let higher = currentPrice;
      let lower = currentPrice;
      for (let i = 0; i < 8; i += 1) {
        higher = nextTick(higher);
        prices.push(higher);
        const previous = prevTick(lower);
        if (previous === null) break;
        lower = previous;
        prices.push(lower);
      }
      prices.push(currentPrice);
    }
    const state = replay.state;
    const ledgerProjection = {
      currentPrice: state.marketPrice.currentPrice,
      resetHeight: state.marketPrice.resetHeight,
      priceHistory: state.marketPrice.priceHistory,
      priceEvents: state.marketPrice.priceEvents,
      listings: new Map((state.listings ?? []).map((listing: any) => [listing.id, listing])),
    };
    const marketPriceView = getMarketPriceView({ ledger: ledgerProjection, height: replayHeight, prices });
    const snapshot = toPublicMarketSnapshot(
      { ...replay, marketPriceView },
      undefined,
      this.referralDemo ?? undefined,
    );
    this.marketSnapshotCache = { height, snapshot };
    return snapshot;
  }
  async connect() {
    try {
      await this.ensureCore();
    } catch (error) {
      await this.stop();
      throw error;
    }
    if (this.firstAddress) return { ...(await this.publicStatus()), derivationSignature:
      this.derivationSignature, buyerKeyIndex: '0' };
    await this.rpc('createwallet', this.firstWallet);
    await this.rpc('createwallet', this.secondWallet);
    this.minerAddress = await this.rpc('getnewaddress', '', 'bech32', this.firstWallet);
    this.firstAddress = await this.rpc('getnewaddress', '', 'legacy', this.firstWallet);
    this.secondAddress = await this.rpc('getnewaddress', '', 'legacy', this.secondWallet);
    await this.rpc('generatetoaddress', 102, this.minerAddress);
    const relayPayoutAddress: string = await fundRelayWallet((method, ...args) => this.rpc(method, ...args), {
      relayWallet: RELAY_WALLET_NAME, fundingWallet: this.firstWallet, minerAddress: this.minerAddress! });
    this.relayPayoutAddress = relayPayoutAddress;
    const derivationMessage = buildDerivationMessage({ network: 'regtest', purpose: 'spend-key-v1' });
    const signature = await this.rpc('signmessage', this.firstAddress, derivationMessage, this.firstWallet);
    this.derivationSignature = signature;
    const browserKeys = await import(`${validator}/src/market-settlement-browser.mjs`);
    const seedHex = await browserKeys.seedHexFromSignature(signature);
    this.seedHex = seedHex;
    const settlement = await import(`${validator}/src/market-settlement.mjs`);
    const derived = await settlement.deriveBuyerOneTimeKey({ seedHex, keyIndex: '0' });
    this.firstNote = { spendSecret: derived.buyerSpendSecret, viewSecretHex: '', ownerPk: derived.buyerPk,
      address: this.firstAddress! };
    const startHeight = await this.rpc('getblockcount') + 1;
    this.follower = await createRegtestChainFollower({ config: this.config, rpcUrl: this.rpcUrl,
      cookiePath: this.cookiePath, startHeight });
    // A node replays from the consensus mint start height (validator f23b46bcf: regtest 0), whatever the tip.
    this.nodeStartOptions = { rpcUrl: this.rpcUrl, cookiePath: this.cookiePath,
      startHeight: regtestMintStartHeight(), port: this.options.nodePort,
      dataDirectory: join(this.tempRoot, 'node'), configPath: regtestValidatorConfigPath(this.tempRoot),
      relay: { walletName: RELAY_WALLET_NAME, payoutScriptHex: String((await this.rpc('validateaddress',
        relayPayoutAddress)).scriptPubKey) } };
    this.node = await startRegtestNode(this.nodeStartOptions);
    await this.syncFollower();
    return { ...(await this.publicStatus()), derivationSignature: signature, buyerKeyIndex: '0' };
  }
  async signPsbt(psbtBase64: unknown, toSignInputs: unknown, carrierInputIndexes?: unknown) {
    return signPsbt.call(this, psbtBase64, toSignInputs, carrierInputIndexes);
  }
  // Reaching the consensus mint close takes minutes because the follower applies every block, so mining runs in
  // the background and clients poll /status until `mining.active` is false.
  async mineToEnd() {
    if (!this.mint || !this.minerAddress) throw new Error('mint before advancing the local mint window');
    if (!this.miningJob || !this.miningJob.active) {
      const job = { targetHeight: this.mintHeight() + this.mintWindowBlocks, active: true, error: null, batches: [] };
      this.miningJob = job;
      void this.mineInBackground(job);
    }
    return this.publicStatus();
  }
  private mineInBackground(job: MiningJob) {
    return runRegtestMiningJob(job, {
      getHeight: () => this.rpc('getblockcount'),
      mineBatch: blockCount => this.rpc('generatetoaddress', blockCount, this.minerAddress),
      syncFollower: () => this.syncFollower(),
    });
  }
  nodeUrl() {
    if (!this.node) throw new Error('connect the regtest wallet first');
    return { url: this.node.url };
  }
  // `upgrade`: from now on the node signals this rule upgrade (the upgrade E2E); without it the setting stays.
  async restartNode(upgrade?: Parameters<typeof restartRegtestNode>[1]['upgrade']) {
    if (!this.node || !this.nodeStartOptions) throw new Error('connect the regtest wallet first');
    if (upgrade) this.nodeStartOptions = { ...this.nodeStartOptions, upgrade };
    const previous = this.node;
    this.node = null;
    this.node = await restartRegtestNode(previous, this.nodeStartOptions);
    return { url: this.node.url };
  }
  nodePublicKey() {
    if (!this.node) throw new Error('connect the regtest wallet first');
    return { publicKey: this.node.nodePublicKey, relayPayoutAddress: this.relayPayoutAddress };
  }
  signUnstake(stakeTxid: string) {
    if (!this.node) throw new Error('connect the regtest wallet first');
    return signRegtestUnstake(this.node, stakeTxid);
  }
  stop() {
    return this.stopOnce();
  }
  private async ensureCore() {
    if (this.child) return;
    this.referralDemo = await readReferralDemoOrNull(referralFixture);
    const binary = process.env.ZSAT_BITCOIND ?? 'bitcoind';
    this.tempRoot = await mkdtemp(join(tmpdir(), 'zerosats-web-regtest-'));
    this.datadir = join(this.tempRoot, 'core');
    await (await import('node:fs/promises')).mkdir(this.datadir, { recursive: true });
    this.rpcPort = await findFreePort();
    this.cookiePath = join(this.datadir, 'regtest', '.cookie');
    const args = buildRegtestArgs(this.datadir, this.rpcPort);
    const child = spawn(binary, args, { stdio: 'ignore' });
    this.child = child;
    child.once('error', () => { if (this.child === child) this.child = null; });
    this.rpcUrl = `http://127.0.0.1:${this.rpcPort}`;
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`bitcoind PID ${child.pid ?? 'unknown'} exited before RPC port ${this.rpcPort} startup`);
      }
      try {
        const version = await this.rpc('getnetworkinfo');
        if (!String(version.subversion).includes('/Satoshi:')) throw new Error('unexpected Bitcoin Core RPC identity');
        this.config = await loadRegtestValidatorConfig(this.tempRoot);
        if (this.config.protocol.network !== 'regtest' || this.config.protocol.mainnet_or_testnet_allowed !==
          false) throw new Error('validator config is not regtest-only');
        return;
      } catch (error) {
        if (String(error).includes('unexpected Bitcoin Core')) {
          throw new Error(`bitcoind PID ${child.pid ?? 'unknown'} answered RPC port ${this.rpcPort} unexpectedly`);
        }
        await new Promise(resolveWait => setTimeout(resolveWait, 250));
      }
    }
    await this.stop();
    throw new Error(`bitcoind PID ${child.pid ?? 'unknown'} RPC port ${this.rpcPort} startup timed out`);
  }
  async rpc(method: string, ...args: any[]) {
    let wallet: string | undefined;
    if (method !== 'createwallet' && typeof args.at(-1) === 'string' && [this.firstWallet,
      this.secondWallet, RELAY_WALLET_NAME].includes(args.at(-1))) wallet = args.pop();
    const cookie = await readFile(this.cookiePath, 'utf8');
    const response = await fetch(`${this.rpcUrl}${wallet ? `/wallet/${wallet}` : ''}`, {
      method: 'POST', headers: { authorization: `Basic ${Buffer.from(cookie).toString('base64')}`,
        'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '1.0', id: 'zerosats-web', method, params: args }),
      // Only the shutdown call is bounded: a 1,000-block generatetoaddress can take longer than any short limit.
      signal: method === 'stop' ? AbortSignal.timeout(STOP_RPC_TIMEOUT_MS) : undefined,
    });
    const data = await response.json() as { error?: { message?: string }; result?: any };
    if (data.error) throw new Error(`${method}: ${data.error.message ?? 'Core RPC error'}`);
    return data.result;
  }
  private async syncFollower() {
    if (!this.follower) throw new Error('regtest chain follower is not initialized');
    await this.follower.sync();
  }
  private async replayMarket() {
    await this.syncFollower();
    const { getMarketPriceView } = await import(`${validator}/src/market-price-view.mjs`);
    return this.follower.read(({ ledger, nodeLedger, height, stateRoot }: any) => {
      const state = {
        mintedShares: ledger.mintedShares,
        mintSoldAtomic: String(ledger.mintSoldAtomic ?? 0n),
        pendingEntitlements: [...ledger.pendingEntitlements],
        pendingClaimAtomic: String(ledger.pendingClaimAtomic ?? 0n),
        mintedAtomic: String(ledger.mintedAtomic ?? 0n),
        burnedAtomic: String(ledger.burnedAtomic ?? 0n),
        circulatingAtomic: String(ledger.circulatingAtomic ?? 0n),
        lockedAtomic: String(ledger.lockedAtomic ?? 0n),
        shieldedPoolAtomic: String(ledger.shieldedPoolAtomic ?? 0n),
        mintStartHeight: ledger.mintStartHeight ?? null,
        mintCloseHeight: ledger.mintCloseHeight ?? null,
        listings: [...ledger.listings.values()],
        marketPrice: {
          currentPrice: ledger.currentPrice ?? null,
          resetHeight: ledger.resetHeight ?? null,
          priceHistory: ledger.priceHistory ?? [],
          priceEvents: ledger.priceEvents ?? [],
        },
        noteCommitments: ledger.noteCommitments,
        referrers: jsonSafe([...(ledger.referrers ?? [])]),
        nodes: { marketOpenedAtHeight: nodeLedger.marketOpenedAtHeight ?? null,
          marketCandidateSinceHeight: nodeLedger.marketCandidateSinceHeight ?? null,
          stakeTxids: [...nodeLedger.stakes.keys()] },
      };
      const marketPriceView = getMarketPriceView({ ledger, height });
      return { state, marketPriceView, stateRoot, events: [] };
    });
  }
  private mintHeight() { return this.mint ? this.mintRevealHeight : 0; }
  private derivationSignature = '';
  private mintRevealHeight = 0;
  private publicStatusCache(): PublicStatusInput {
    return { connected: !!this.firstAddress, address: this.firstAddress, secondAddress: this.secondAddress,
      height: 0, mintStartHeight: this.mint ? this.mintHeight() : null, mintEndHeight: this.mint ?
        this.mintHeight() + this.mintWindowBlocks : null,
      // Balances are the browser wallet's (src/wallet/regtest-wallet-state.ts); the server knows only the chain.
      pending: 0,
      available: 0,
      ownerId: this.mint?.ownerId ?? this.firstNote?.ownerPk ?? null };
  }
  debugLogTail() {
    return readRegtestDebugLogTail(this.datadir);
  }
  async publicStatus() {
    const input = this.publicStatusCache();
    input.height = this.child ? await this.rpc('getblockcount') : 0;
    return { ...toPublicRegtestStatus(input), network: 'regtest', mint: this.mint ? { txid: this.mint.txid,
      height: this.mintHeight(), shares: this.mint.shares, maxShares: this.config.mint.max_shares } : null,
      mining: this.miningJob ? { ...this.miningJob } : null };
  }
}
