// Shared steps of every regtest transaction built in the browser: chain state and fees from the validator node the
// dev server runs next to its bitcoind (as in nodes mode), funding and signing from the dev server's wallet; the
// signed PSBTs are finalized here and the raw transactions handed back for broadcast.
import { NodeApiClient, type NoteScanBlock } from '../api/node-client';
import { regtestRequest, type RegtestStatus } from './regtest-client';
import { agreedStatusView, nodeFeeRate } from './tx-backend';
import { loadWalletBrowser } from './wallet-browser-loader';

export type FundingUtxo = { txid: string; index: number; address: string } & Record<string, unknown>;
export type EntitlementRow = { id: string; ownerId: string; txid: string; claimed: boolean };
export type WalletContext = {
  statusView: Record<string, unknown>;
  fundingUtxos: FundingUtxo[];
  carrierSigningPubKeyHex: string;
  feeRateSatVb: number;
  noteCommitments: string[];
  pendingEntitlements: EntitlementRow[];
  // ZSAT address of the dev server's second test wallet, the regtest TRANSFER recipient.
  secondWalletAddress: string;
};
export type SigningPlan = { toSignInputs: { index: number; address: string }[][]; carrierInputIndexes: number[][] };
export type BroadcastResult = RegtestStatus & {
  broadcast: {
    txids: string[];
    height: number;
    stateRoot: string;
    // The confirming block as the node's note scan reports it: its new note-tree leaves, accepted MINTs and CLAIMs.
    block: NoteScanBlock;
    pendingEntitlements: EntitlementRow[];
    stakeTxids: string[];
  };
};
export type BrowserDraft = { draftId: string; psbts: string[] } & SigningPlan;

type WalletContextAnswer = Omit<WalletContext, 'statusView' | 'feeRateSatVb'> & { height: number };

const NODE_CATCH_UP_TIMEOUT_MS = 60_000;
const NODE_CATCH_UP_POLL_MS = 250;

let regtestNodeClient: Promise<NodeApiClient> | null = null;

// The local regtest node; its URL comes from the dev server, which started it.
export function regtestNode(): Promise<NodeApiClient> {
  regtestNodeClient ??= regtestRequest<{ url: string }>('node').then(({ url }) => new NodeApiClient(url));
  regtestNodeClient.catch(() => { regtestNodeClient = null; });
  return regtestNodeClient;
}

// The node polls bitcoind about once a second; a transaction must not be built on a view older than the chain tip.
export async function awaitNodeHeight(node: NodeApiClient, height: number) {
  const deadline = Date.now() + NODE_CATCH_UP_TIMEOUT_MS;
  while (Date.now() <= deadline) {
    try {
      if ((await node.status()).height >= height) return;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'NODE_SYNCING')) throw error;
    }
    if (Date.now() > deadline) throw new Error(`the regtest node did not reach height ${height}`);
    await new Promise((resolveWait) => setTimeout(resolveWait, NODE_CATCH_UP_POLL_MS));
  }
  throw new Error(`the regtest node did not reach height ${height}`);
}

export async function loadWalletContext(): Promise<WalletContext> {
  const { height, ...context } = await regtestRequest<WalletContextAnswer>('wallet-context');
  const node = await regtestNode();
  await awaitNodeHeight(node, height);
  const [statusView, fee] = await Promise.all([agreedStatusView([node], 'regtest'), nodeFeeRate(node)]);
  return { ...context, statusView, feeRateSatVb: fee.feeRateSatPerVb };
}

// The browser builders take UTXOs without the address; the dev server's wallet needs it to sign.
export function withoutAddress({ address: _address, ...utxo }: FundingUtxo) {
  return utxo;
}

// The wallet's send-to-self of a small output that funds a proof-carrier reveal.
export function createSmallFunding(amountSats: bigint): Promise<FundingUtxo> {
  return regtestRequest<FundingUtxo>('small-funding', { amountSats: amountSats.toString() });
}

export async function addressScriptHex(address: string): Promise<string> {
  return (await regtestRequest<{ scriptHex: string }>('address-script', { address })).scriptHex;
}

export async function createPayoutScript(): Promise<string> {
  return (await regtestRequest<{ scriptHex: string }>('payout-script', {})).scriptHex;
}

// What the regtest wallet signs, read from the builder's signingPlan: its funding inputs by address (Bitcoin Core
// checks that each is its own) and the proof-carrier inputs, which the dev server's session carrier key signs.
// The fields of a validator signing-plan entry this wallet reads.
type PlanEntry = { psbtIndex: number; inputIndex: number; role: string; address?: string | null };

export function walletSigning(draft: { psbts: string[]; signingPlan?: readonly PlanEntry[] }): BrowserDraft {
  const plan = draft.signingPlan;
  if (!Array.isArray(plan)) throw new Error('the builder returned no signing plan');
  const entriesOf = (psbtIndex: number, role: 'funding' | 'carrier') => plan
    .filter((entry) => entry.psbtIndex === psbtIndex && entry.role === role);
  const toSignInputs = draft.psbts.map((_psbt, psbtIndex) => entriesOf(psbtIndex, 'funding').map((entry) => {
    if (!entry.address) throw new Error(`the signing plan names no address for input ${entry.inputIndex}`);
    return { index: entry.inputIndex, address: entry.address };
  }));
  const carrierInputIndexes = draft.psbts.map((_psbt, psbtIndex) => entriesOf(psbtIndex, 'carrier')
    .map((entry) => entry.inputIndex));
  return { draftId: globalThis.crypto.randomUUID(), psbts: draft.psbts, toSignInputs, carrierInputIndexes };
}

type RawChainState = {
  mint: { entitlements: Array<Record<string, unknown>> };
  nodes: { stakes: Array<{ stakeTxid: string }> };
};

// Sends the transactions through the regtest node in the builder's order (commit before reveal), has the dev server
// mine a block, and reads the confirming block and the chain state from the node.
export async function finalizeAndBroadcast(signedPsbts: string[]): Promise<BroadcastResult> {
  const walletBrowser = await loadWalletBrowser();
  const finalized = walletBrowser.finalize(signedPsbts);
  const rawTransactions: string[] = (Array.isArray(finalized) ? finalized : [finalized])
    .map((transaction: any) => (typeof transaction === 'string' ? transaction : transaction.rawTransactionHex));
  const node = await regtestNode();
  const txids: string[] = [];
  for (const rawTransaction of rawTransactions) txids.push((await node.relayTransaction(rawTransaction)).txid);
  const status = await regtestRequest('mine', { blocks: 1 });
  await awaitNodeHeight(node, status.height);
  const [scan, raw] = await Promise.all([
    node.notesScan(status.height, 1),
    node.statusViewRaw() as Promise<unknown> as Promise<RawChainState>,
  ]);
  const block = scan.blocks.find((entry) => entry.height === status.height);
  const revealTxid = txids[txids.length - 1];
  if (!block || !block.payloads.some((payload) => payload.txid === revealTxid)) {
    throw new Error(`the regtest node did not confirm ${revealTxid} at height ${status.height}`);
  }
  return {
    ...status,
    broadcast: {
      txids,
      height: block.height,
      stateRoot: block.stateRoot,
      block,
      pendingEntitlements: raw.mint.entitlements.map((row) => ({
        id: String(row.id),
        ownerId: String(row.ownerId),
        txid: String(row.txid ?? ''),
        claimed: row.claimed === true,
      })),
      stakeTxids: raw.nodes.stakes.map((stake) => stake.stakeTxid),
    },
  };
}
