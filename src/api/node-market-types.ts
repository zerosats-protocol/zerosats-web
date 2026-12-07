// Rows of a node's GET /market/lots answer.
export interface MarketLotView {
  listingTxid: string;
  lotIndex: number;
  unitPriceSats: number;
  priceSats: string;
  valueAtomic: string;
  status: 'open' | 'upgrade_expired';
  nodePayoutScriptHex: string | null;
  // Stake the replay assigned at LIST confirmation; null = none qualified (node share to the project address).
  assignedStakeTxid: string | null;
  // The LIST's confirmation height (validator ee396a377); absent from older nodes, null only on test ledgers.
  listedHeight?: number | null;
  anchorSpentInMempool?: boolean;
  anchorSpendingTxid?: string;
}
export interface MarketLotsView {
  height: number;
  total: number;
  offset: number;
  lots: MarketLotView[];
  // Scan v2 (validator a28947a89): the view's block and the digest over every lot of the query (node-market-lots.ts).
  blockHash?: string | null;
  lotsDigestVersion?: number;
  lotsDigest?: string;
}
