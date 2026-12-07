import { writeFileSync } from 'node:fs';
const A = process.env.VALIDATOR_ARCHIVE;
if (!A) throw new Error('VALIDATOR_ARCHIVE must name the validator archive root (the folder with e2e1/ and packages/)');
const imp = (p) => import(A + '/' + p);
const { pubSchnorr } = await import(A + '/e2e1/node_modules/@scure/btc-signer/utils.js');
const { p2tr } = await import(A + '/e2e1/node_modules/@scure/btc-signer/index.js');
const config = (await import(A + '/e2e1/config.json', { with: { type: 'json' } })).default;
const { createMarketLedger, registerMarketListing } = await imp('packages/zsat-core/src/state/market-ledger.mjs');
const { createNodeLedger, registerStakedNode } = await imp('packages/zsat-core/src/state/node-ledger.mjs');
const { stateDigest } = await imp('packages/zsat-core/src/state/market-state.mjs');
const { associateNodeLedgerRootCache } = await imp('packages/zsat-core/src/state/state-root-v2-cache.mjs');
const { referralBindingKeyForScriptHex } = await imp('packages/zsat-core/src/state/buy-proof-view.mjs');
const { buyProofView } = await imp('e2e1/node-api/views.mjs');
const HEIGHT = 300, BLOCK_HASH = 'ab'.repeat(32), LISTING = 'cd'.repeat(32), OTHER = 'ce'.repeat(32), STAKE = '5a'.repeat(32);
const REFERRER_PK = '4242', PAYER = '0014' + '44'.repeat(20), REF_SCRIPT = '0014' + '55'.repeat(20);
const secret = (b) => { const s = new Uint8Array(32); s[31] = b; return s; };
const hex = (u8) => Buffer.from(u8).toString('hex');
const NODE_SCRIPT = '5120' + hex(pubSchnorr(secret(10)));
const ANCHOR_SCRIPT = hex(p2tr(pubSchnorr(secret(7))).script);
const ledger = createMarketLedger();
const nodeLedger = createNodeLedger(config);
associateNodeLedgerRootCache(ledger, nodeLedger);
registerStakedNode(nodeLedger, { stakeTxid: STAKE, stakeAtomic: String(config.nodes.stake_atomic_zsat), nodePayoutScriptHex: NODE_SCRIPT,
  nodeSignPk: '65'.repeat(32), unstakeRefundPk: '3', unstakeRefundViewPkHex: '04'.repeat(32), height: 10, proofValid: true });
for (const [txid, count] of [[LISTING, 2], [OTHER, 1]]) {
  registerMarketListing(ledger, { listingTxid: txid, lots: Array.from({ length: count }, (_, i) => ({
    valueAtomic: '1000000000000', priceSats: 120000, unitPriceSats: 12, anchorScriptHex: ANCHOR_SCRIPT, anchorOutpoint: { txid, vout: i } })),
    sellerRefundPk: '9', sellerRefundViewPkHex: '06'.repeat(32), sellerRecognitionCiphertextHex: '07'.repeat(176),
    assignedStakeTxid: STAKE, nodePayoutScriptHex: NODE_SCRIPT });
}
ledger.referrers.set(REFERRER_PK, { payoutScriptHex: REF_SCRIPT, eligible: true,
  qualification: { type: 'BUY', txid: 'e1'.repeat(32), grossSats: '150000', payerBindingKey: null },
  registrationHeight: 50, payoutRegistration: { type: 'CLAIM', txid: 'e2'.repeat(32) }, payoutSeq: '1' });
ledger.referralBindings.set(referralBindingKeyForScriptHex(PAYER), REFERRER_PK);
const { stateRoot } = stateDigest(ledger, nodeLedger);
const snapshot = { ledger, nodeLedger, height: HEIGHT, stateRoot, blockRecords: new Map([[HEIGHT, { height: HEIGHT, hash: BLOCK_HASH.toUpperCase(), stateRoot }]]) };
const out = { meta: { height: HEIGHT, blockHash: BLOCK_HASH, stateRoot, listing: LISTING, otherListing: OTHER, stake: STAKE,
  payerScriptHex: PAYER, referrerPk: REFERRER_PK, nodeScriptHex: NODE_SCRIPT },
  lot0: buyProofView(snapshot, { listingTxid: LISTING, lotIndex: 0, payerScriptHex: PAYER }),
  other0: buyProofView(snapshot, { listingTxid: OTHER, lotIndex: 0, payerScriptHex: PAYER }) };
// A proof of a lot index the listing does not have (non-membership), and of a lot that was sold.
const absent = buyProofView(snapshot, { listingTxid: LISTING, lotIndex: 5, payerScriptHex: PAYER });
ledger.listings.get(LISTING).lots[1].status = 'filled';
const filledRoot = stateDigest(ledger, nodeLedger).stateRoot;
const filledSnapshot = { ...snapshot, stateRoot: filledRoot,
  blockRecords: new Map([[HEIGHT, { height: HEIGHT, hash: BLOCK_HASH.toUpperCase(), stateRoot: filledRoot }]]) };
out.absentLot = absent;
out.filledLot = buyProofView(filledSnapshot, { listingTxid: LISTING, lotIndex: 1, payerScriptHex: PAYER });
out.meta.filledStateRoot = filledRoot;
writeFileSync('tests/fixtures/buy-proof/proofs.json', JSON.stringify(out));
console.log('written', stateRoot, out.lot0.items.map((i) => i.group).join(','));
