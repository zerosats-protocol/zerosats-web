import { isPhaseTwoOpen } from '../node/launch-phase';
import { ACTIVE_NETWORK } from '../node/network';
import { marketParameters, mintParameters } from '../node/network-params';
import { getNodeSnapshot, numericOrNull } from './node-backed-reads';
import { getAgreeingNodesForDisplay, getNodeWarnings, isSingleNodeSetup, readNodeView } from './node-data-source';
import type { ApiNetworkStatus } from './types';

type NodeRecord = Record<string, unknown>;

// The status page's and the market page's network summary. Loaded when first asked for (api/index.ts), so it stays
// out of the entry bundle.
export async function getNodeNetworkStatus(): Promise<ApiNetworkStatus> {
  const [snapshot, status, mint, price, agreeing] = await Promise.all([
    getNodeSnapshot(),
    readNodeView((client) => client.status()),
    readNodeView((client) => client.mintStage()),
    readNodeView((client) => client.marketPrice()),
    getAgreeingNodesForDisplay(),
  ]);
  const digests = await readNodeView((client) => client.digests(Math.max(0, snapshot.height)));
  const digestView = digests as NodeRecord & {
    height: number;
    localRoot: string | null;
    digests: Array<{ height: number; stateRoot: string; matchesLocalRoot: boolean | null }>;
  };
  const market = status.market as NodeRecord | null;
  const currentPrice = numericOrNull(price?.currentPrice);
  const currentMintStage = numericOrNull(mint.currentStage);
  const currentMintPrice = currentMintStage === null
    ? null
    : numericOrNull((mint.stages[currentMintStage - 1] as NodeRecord | undefined)?.priceSatsPerZsat);
  const mintCloseHeight = numericOrNull(mint.mintCloseHeight);
  const candidateHeight = numericOrNull(market?.candidateSinceHeight);
  const phaseTwoOpen = isPhaseTwoOpen(ACTIVE_NETWORK, snapshot.launchPhase);
  const matchingDigests = digestView.digests.filter((item) => item.matchesLocalRoot === true).length;
  return {
    nodeWarnings: getNodeWarnings(),
    displayNodes: { compared: agreeing.nodes.length, configured: agreeing.configuredCount },
    nodeDigest: status.digest,
    ruleVersion: status.ruleVersion,
    minimumStakeAtomic: status.stats.minimumStakeAtomic ?? null,
    singleNode: isSingleNodeSetup(),
    stage: snapshot.nodeStage ?? (snapshot.marketOpened
      ? 'market'
      : snapshot.marketCandidateSinceHeight === null ? 'mint' : 'premarket'),
    phaseTwoOpen,
    digestConsensusRecord: {
      status: 'confirmed',
      activeStakeCount: digestView.digests.length,
      height: digestView.height,
      computedStateRoot: digestView.localRoot,
      digests: digestView.digests.map((item) => ({ height: item.height, stateRoot: item.stateRoot })),
    },
    bitcoinHeight: snapshot.height,
    nodeCount: null,
    observerNodeCount: null,
    stakedNodeCount: numericOrNull(market?.validNodeCount),
    // No opening threshold to show while the market waits for phase two.
    openingNodeThreshold: phaseTwoOpen ? numericOrNull(market?.requiredNodes) : null,
    openingWarmupBlocks: marketParameters().marketWarmupBlocks,
    openingWarmupElapsedBlocks: candidateHeight === null ? null : Math.max(0, snapshot.height - candidateHeight),
    fallbackHeight: numericOrNull(market?.fallbackHeight),
    totalStakedAtomic: null,
    statusRoot: snapshot.node.statusRoot,
    matchingNodeCount: matchingDigests,
    mintedShares: snapshot.mintedShares,
    totalShares: snapshot.totalShares,
    currentMintStage,
    currentMintPriceSatsPerZsat: currentMintPrice,
    mintRemainingBlocks: mintCloseHeight === null ? null : Math.max(0, mintCloseHeight - snapshot.height),
    raisedSats: null,
    treasuryAddress: mintParameters().treasuryAddress,
    marketPriceSatsPerZsat: currentPrice,
    nextPriceEvaluationHeight: numericOrNull(price?.nextEvaluationHeight),
    recentTrades: null,
    volume24hSats: null,
    cumulativeBurnAtomic: null,
    totalSupplyAtomic: null,
    issuedAtomic: null,
  };
}
