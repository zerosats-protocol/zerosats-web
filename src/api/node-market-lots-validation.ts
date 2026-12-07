// The /market/lots answer check, loaded with the first lot read (validateLotsResponse) instead of with the page.
import { isSafeIntegerAtLeast, pick, requireDecimal, requireHash, requireRecord, throwInvalid }
  from './node-validation-helpers';
import { MAX_LOTS_PER_PAGE } from './node-client-validation';

export function validateLots(value: unknown): unknown {
  const view = requireRecord(value, 'market lots');
  if (!isSafeIntegerAtLeast(view.height, -1) || !isSafeIntegerAtLeast(view.total) || !isSafeIntegerAtLeast(view.offset)
    || !Array.isArray(view.lots) || view.lots.length > MAX_LOTS_PER_PAGE) {
    throwInvalid('market.lots', 'must be an array of at most 500 rows with valid pagination fields');
  }
  const lots = view.lots.map((item, index) => {
    const field = `market.lots[${index}]`;
    const row = requireRecord(item, field);
    requireHash(row.listingTxid, `${field}.listingTxid`);
    if (!isSafeIntegerAtLeast(row.unitPriceSats)) {
      throwInvalid(`${field}.unitPriceSats`, 'must be a nonnegative safe integer');
    }
    requireDecimal(row.priceSats, `${field}.priceSats`);
    requireDecimal(row.valueAtomic, `${field}.valueAtomic`);
    if (!isSafeIntegerAtLeast(row.lotIndex)) throwInvalid(`${field}.lotIndex`, 'must be nonnegative');
    if (row.status !== 'open' && row.status !== 'upgrade_expired') {
      throwInvalid(`${field}.status`, 'has an unsupported value');
    }
    if (!(row.nodePayoutScriptHex === null || typeof row.nodePayoutScriptHex === 'string'
      && /^(?:[0-9a-f]{2})*$/.test(row.nodePayoutScriptHex))) {
      throwInvalid(`${field}.nodePayoutScriptHex`, 'must be null or lowercase hex');
    }
    if (row.assignedStakeTxid !== null) requireHash(row.assignedStakeTxid, `${field}.assignedStakeTxid`);
    if (!(row.listedHeight === undefined || row.listedHeight === null
      || isSafeIntegerAtLeast(row.listedHeight) && (row.listedHeight as number) <= (view.height as number))) {
      throwInvalid(`${field}.listedHeight`, 'must be absent, null or a whole height no later than the view');
    }
    // Non-consensus mempool report (validator FRONTEND-NOTES): both absent means unknown. False comes without a
    // spending txid (validator 21d53ce6c) or, from earlier nodes, with null or a txid; true must name its spender.
    const hasSpent = row.anchorSpentInMempool !== undefined;
    const hasTxid = row.anchorSpendingTxid !== undefined && row.anchorSpendingTxid !== null;
    if (hasSpent && typeof row.anchorSpentInMempool !== 'boolean'
      || row.anchorSpentInMempool === true && row.anchorSpendingTxid === undefined
      || !hasSpent && row.anchorSpendingTxid !== undefined) {
      throwInvalid(`${field}.anchorSpentInMempool`, 'must be a boolean; true needs a spending txid');
    }
    if (row.anchorSpentInMempool === true || hasTxid) {
      requireHash(row.anchorSpendingTxid, `${field}.anchorSpendingTxid`);
    }
    return { ...pick(row, ['listingTxid', 'lotIndex', 'priceSats', 'valueAtomic', 'status',
      'nodePayoutScriptHex', 'assignedStakeTxid', 'listedHeight', 'anchorSpentInMempool', 'anchorSpendingTxid']),
      unitPriceSats: row.unitPriceSats };
  });
  // Scan v2 (validator a28947a89): the view's block and its digest over every lot the query matches.
  if (!(view.blockHash === undefined || view.blockHash === null)) requireHash(view.blockHash, 'market.blockHash');
  if (view.lotsDigest !== undefined) requireHash(view.lotsDigest, 'market.lotsDigest');
  if (!(view.lotsDigestVersion === undefined || isSafeIntegerAtLeast(view.lotsDigestVersion, 1))) {
    throwInvalid('market.lotsDigestVersion', 'must be a positive whole number');
  }
  return { height: view.height, total: view.total, offset: view.offset, lots,
    ...pick(view, ['blockHash', 'lotsDigestVersion', 'lotsDigest']) };
}
