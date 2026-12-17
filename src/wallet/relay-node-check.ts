// H1 (Fable, full privacy): a relayed transfer pays the relay node's payout script, so the script must belong to a
// node the agreed status view counts as valid (staked, not deviant, not behind a required upgrade). The validator
// computes that set; when the status view is too old to say which nodes are deviant or outdated, signet warns and
// mainnet refuses.
import { hasMainnetRules } from '../node/network-kind';
import { STATUS_DIGEST_INTERVAL_BLOCKS, type ZsatNetwork } from 'zerosats-validator/consensus/params';
import { codedError } from './node-transaction-shared';

export type ValidNodePayoutScripts = (
  statusView: never,
  height: number,
) => { payoutScripts: string[]; checkedDeviantAndOutdated: boolean };

export type RelayNodeCheck = { checked: boolean };

// The raw view's node lists. The validator has already refused malformed lists (validNodePayoutScripts throws) by the
// time the rejection is classified.
type RawNodeLists = {
  stakes?: Array<{ stakeTxid: string; nodePayoutScriptHex: string; unstakeCompleted?: boolean;
    unstakeRequestedHeight?: number | null }>;
  digests?: Array<{ stakeTxid: string; height: number }>;
  deviantStakeTxids?: string[];
};
type RawNodesView = { height: number; nodes?: unknown };

// A relayed transaction built now can first confirm in the next block, so the node must be valid at that height: its
// latest DIGEST has to be at most STATUS_DIGEST_INTERVAL_BLOCKS - 1 (143) blocks behind the status view's height.
function relayCheckHeight(rawStatusView: { height: number }): number {
  return rawStatusView.height + 1;
}

// Why a staked node is not valid yet, for the user: a stake whose first DIGEST is not mined yet becomes valid within a
// few blocks, and one whose latest DIGEST is older than the digest interval waits for the node's next DIGEST. Any other
// case keeps the generic code. Validity itself is decided by the validator, not here.
export function relayNodeRejectionCode(rawStatusView: RawNodesView, nodePayoutScriptHex: string): string {
  const script = String(nodePayoutScriptHex).toLowerCase();
  const nodes = (rawStatusView.nodes ?? {}) as RawNodeLists;
  const deviant = new Set(nodes.deviantStakeTxids ?? []);
  const activeStakeTxids = (nodes.stakes ?? [])
    .filter((stake) => stake.nodePayoutScriptHex.toLowerCase() === script && !stake.unstakeCompleted
      && (stake.unstakeRequestedHeight ?? null) === null && !deviant.has(stake.stakeTxid))
    .map((stake) => stake.stakeTxid);
  if (activeStakeTxids.length === 0) return 'RELAY_NODE_NOT_VALID';
  const digestHeights = (nodes.digests ?? [])
    .filter((digest) => activeStakeTxids.includes(digest.stakeTxid))
    .map((digest) => digest.height);
  if (digestHeights.length === 0) return 'RELAY_NODE_NO_DIGEST';
  if (relayCheckHeight(rawStatusView) - Math.max(...digestHeights) > STATUS_DIGEST_INTERVAL_BLOCKS) {
    return 'RELAY_NODE_DIGEST_STALE';
  }
  return 'RELAY_NODE_NOT_VALID';
}

export function checkRelayNodePayout(input: {
  validNodePayoutScripts: ValidNodePayoutScripts;
  rawStatusView: RawNodesView;
  nodePayoutScriptHex: string;
  network: ZsatNetwork;
}): RelayNodeCheck {
  const { payoutScripts, checkedDeviantAndOutdated } = input.validNodePayoutScripts(
    input.rawStatusView as never, relayCheckHeight(input.rawStatusView),
  );
  if (!payoutScripts.includes(String(input.nodePayoutScriptHex).toLowerCase())) {
    throw codedError(relayNodeRejectionCode(input.rawStatusView, input.nodePayoutScriptHex),
      'the relay node payout script is not a valid staked node');
  }
  if (!checkedDeviantAndOutdated && hasMainnetRules(input.network)) {
    throw codedError('RELAY_NODE_UNCHECKED', 'the status view cannot show whether the relay node is deviant');
  }
  return { checked: checkedDeviantAndOutdated };
}
