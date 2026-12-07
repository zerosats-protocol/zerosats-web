// Scan v2, item 5 (mainnet checklist M18): the scan's own record of which notes are spent comes from the nodes that
// served it. Before a spend is built, one agreeing node proves that the nullifiers of the notes it may spend are
// absent from the agreed chain state: GET /state-proof, checked with the validator's verifyStateProof and against
// the (height, blockHash, stateRoot) the nodes agree on. A node that gives no valid proof is followed by one more;
// when neither does, the spend stops (NOTE_SPENT_UNCHECKED). A proof that a nullifier is present means a note is
// already spent: the spend stops and the wallet scans again (NOTE_ALREADY_SPENT).
import { stateProofItemText, verifyStateProof } from 'zerosats-validator/consensus/browser';
import { getAgreeingNodesForWallet } from '../api/node-data-source';
import { forgetNodeWalletScan } from '../api/node-wallet-balance';
import { requireSecondAgreeingNode } from './second-node-rule';
import type { AgreedTip } from './verify-buy';
import { agreedTip } from './verify-buy-deps';

// The validator's STATE_PROOF_MAX_ITEMS: the items one /state-proof request may name.
const MAX_ITEMS_PER_PROOF = 32;
const NODES_TRIED = 2;

export type ProofSource = { get(path: string): Promise<unknown> };
export type UnspentProofDeps = {
  nodes: readonly ProofSource[];
  tip(): Promise<AgreedTip>;
  verify(response: unknown): ReturnType<typeof verifyStateProof>;
};

type Outcome = 'unspent' | 'spent' | null;
// resolveSelectedInputs (node-transaction-shared.ts) calls this module, so it does not import that one back.
const codedError = (code: string, message: string) => Object.assign(new Error(message), { code });

// One node's proof for `nullifiers`, at the agreed tip; null when it gives none that holds. A proof one block past
// the agreed tip (a block arrived between the reads) is asked for once more.
async function proveOnNode(node: ProofSource, nullifiers: readonly string[], deps: UnspentProofDeps): Promise<Outcome> {
  const items = nullifiers.map((nullifier) => ['item', stateProofItemText('nullifiers', nullifier)]);
  const query = new URLSearchParams(items);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const tip = await deps.tip();
    let verdict: ReturnType<typeof verifyStateProof>;
    try {
      verdict = deps.verify(await node.get(`/state-proof?${query}`));
    } catch {
      return null;
    }
    if (!verdict.ok) return null;
    if (verdict.height !== tip.height) continue;
    if (verdict.stateRoot !== tip.stateRoot || tip.blockHash === null
      || verdict.blockHash.toLowerCase() !== tip.blockHash.toLowerCase()) return null;
    const present = new Map(verdict.items.flatMap((item) => ('key' in item && item.group === 'nullifiers'
      ? [[String(item.key), item.present] as const] : [])));
    if (nullifiers.some((nullifier) => !present.has(nullifier))) return null;
    return nullifiers.some((nullifier) => present.get(nullifier)) ? 'spent' : 'unspent';
  }
  return null;
}

// onNode: the only node asked for the proof (seventeenth review L-3: a relayed TRANSFER asks the node that quoted it,
// which holds these nullifiers already, so no second node learns them). It must be an agreeing node.
export async function requireUnspentNotes(notes: readonly Record<string, unknown>[], given?: UnspentProofDeps,
  onNode?: string): Promise<void> {
  if (notes.length === 0) return;
  if (notes.some((note) => note.nullifier === undefined || note.nullifier === null)) {
    throw codedError('NOTE_SPENT_UNCHECKED', 'a spendable note has no nullifier to prove unspent');
  }
  const nullifiers = notes.map((note) => String(note.nullifier));
  const deps = given ?? await defaultDeps(onNode);
  for (let start = 0; start < nullifiers.length; start += MAX_ITEMS_PER_PROOF) {
    const batch = nullifiers.slice(start, start + MAX_ITEMS_PER_PROOF);
    let outcome: Outcome = null;
    for (const node of deps.nodes.slice(0, NODES_TRIED)) {
      outcome = await proveOnNode(node, batch, deps);
      if (outcome !== null) break;
    }
    if (outcome === null) throw codedError('NOTE_SPENT_UNCHECKED', 'no agreeing node proved the notes unspent');
    if (outcome === 'spent') {
      forgetNodeWalletScan();
      throw codedError('NOTE_ALREADY_SPENT', 'a note this wallet would spend is already spent; scanning again');
    }
  }
}

// Seventeenth review N-3: the proof's own full check applies the second-node rule too, so a pool that shrank to one
// node since the spend began does not prove the notes on that node's word.
async function defaultDeps(onNode?: string): Promise<UnspentProofDeps> {
  const clients = (await getAgreeingNodesForWallet()).nodes.map((node) => node.client);
  requireSecondAgreeingNode(clients.length);
  const asked = onNode === undefined ? clients : clients.filter((client) => client.url === onNode);
  return { nodes: asked, tip: () => agreedTip(clients), verify: verifyStateProof };
}
