import { MAX_VOUCHERS_PER_BUY } from 'zerosats-validator/consensus/params';
import type { TransactionState } from '../api/types';
import { ACTIVE_NETWORK } from '../node/network';
import { getActiveDerivedWallet } from './key-derivation';
import { getUsedViewKeyIndexes, recordUsedVoucherKeyIndex,
  recordUsedViewKeyIndex } from './view-key-indexes';
import { nodeWriteBackend } from './node-tx-backend';
import { usedVoucherKeyIndexesFromScan } from './voucher-spend-keys';
import { readNodeWalletSpendState } from '../api/node-wallet-balance';
import { requireSecondNode } from './second-node-rule';
import { loadWalletBrowser } from './wallet-browser-loader';
import type { SigningPlanEntry } from './signing-plan';
import { codedError, sendAndFollow, splitCarrierFunding } from './node-transaction-shared';
import { builderUtxo } from './wallet-utxos';

type VoucherBuyDraft = {
  psbts: string[];
  signingPlan: SigningPlanEntry[];
  voucherKeyIndex: number;
  viewKeyIndex: number;
  voucherPaymentSats: bigint;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function voucherBuyDraft(value: unknown): VoucherBuyDraft {
  if (!isRecord(value) || !Array.isArray(value.psbts) || value.psbts.length !== 2
    || !value.psbts.every((psbt) => typeof psbt === 'string' && psbt.length > 0)
    || !Array.isArray(value.signingPlan) || !Number.isSafeInteger(value.voucherKeyIndex)
    || Number(value.voucherKeyIndex) < 0 || !Number.isSafeInteger(value.viewKeyIndex)
    || Number(value.viewKeyIndex) < 0 || typeof value.voucherPaymentSats !== 'string'
    || !/^(0|[1-9][0-9]*)$/.test(value.voucherPaymentSats)) {
    throw codedError('TRANSACTION_BUILD_INVALID', 'the VOUCHER_BUY builder returned invalid data');
  }
  const signingPlan = value.signingPlan.map(validatorSigningEntry);
  return {
    psbts: value.psbts,
    signingPlan,
    voucherKeyIndex: Number(value.voucherKeyIndex),
    viewKeyIndex: Number(value.viewKeyIndex),
    voucherPaymentSats: BigInt(value.voucherPaymentSats),
  };
}

function validatorSigningEntry(value: unknown): SigningPlanEntry {
  if (!isRecord(value) || !Number.isSafeInteger(value.psbtIndex) || !Number.isSafeInteger(value.inputIndex)
    || Number(value.psbtIndex) < 0 || Number(value.inputIndex) < 0
    || !isSigningRole(value.role)
    || !(typeof value.address === 'string' || value.address === null)
    || !(typeof value.scriptHex === 'string' || value.scriptHex === null)
    || !Number.isSafeInteger(value.sighashType) || Number(value.sighashType) < 0
    || Number(value.sighashType) > 0xff || typeof value.disableTweak !== 'boolean'
    || (value.tapLeafHashHex !== undefined && typeof value.tapLeafHashHex !== 'string')
    || (value.tapInternalKeyHex !== undefined && typeof value.tapInternalKeyHex !== 'string')) {
    throw codedError('TRANSACTION_BUILD_INVALID', 'the VOUCHER_BUY builder returned an invalid signing plan');
  }
  return {
    psbtIndex: Number(value.psbtIndex),
    inputIndex: Number(value.inputIndex),
    role: value.role,
    address: value.address,
    scriptHex: value.scriptHex,
    sighashType: Number(value.sighashType),
    ...(typeof value.tapLeafHashHex === 'string' ? { tapLeafHashHex: value.tapLeafHashHex } : {}),
    ...(typeof value.tapInternalKeyHex === 'string' ? { tapInternalKeyHex: value.tapInternalKeyHex } : {}),
    disableTweak: value.disableTweak,
  };
}

function isSigningRole(value: unknown): value is SigningPlanEntry['role'] {
  return value === 'funding' || value === 'carrier' || value === 'anchor-presig';
}

// confirmedPaymentSats: the payment the confirmation showed. The builder prices the vouchers from the same consensus
// constant; it is compared anyway, as every amount a confirmation shows is (Fable review 2026-11-25, audit after C1).
export async function *nodeVoucherBuy(count: number, confirmedPaymentSats: bigint | undefined,
  confirmedFeeRate: number | undefined): AsyncGenerator<TransactionState> {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_VOUCHERS_PER_BUY) {
    throw codedError('VOUCHER_BUY_INVALID_COUNT', 'voucher count is outside the validator limit');
  }
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  const { backend, agreeingNodes } = await nodeWriteBackend('VOUCHER_BUY');
  const [statusView, fee, utxos, cursor] = await Promise.all([
    backend.statusView(),
    backend.feeRate(confirmedFeeRate),
    backend.fundingUtxos(),
    readNodeWalletSpendState().then((state) => state.cursor),
  ]);
  // Seventeenth review M-1: the voucher key index comes from the scan, so one node hiding this wallet's earlier
  // purchases would have it reuse a key; with two or more nodes configured, another node must confirm (item 7).
  requireSecondNode(cursor, agreeingNodes);
  const { carrier: carrierUtxo, funding: fundingUtxos } = splitCarrierFunding(
    utxos, statusView, fee.feeRateSatPerVb, cursor.listings,
  );
  const walletBrowser = await loadWalletBrowser();
  const usedVoucherKeyIndexes = await usedVoucherKeyIndexesFromScan(
    derived.seed, ACTIVE_NETWORK, derived.ownerPk, cursor.notes,
  );
  // Keep the indexes found on chain, so the local record matches the chain for later purchases and scans.
  for (const keyIndex of usedVoucherKeyIndexes) {
    await recordUsedVoucherKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, keyIndex);
  }
  const usedViewKeyIndexes = await getUsedViewKeyIndexes(ACTIVE_NETWORK, { ownerPk: derived.ownerPk });
  const draft = voucherBuyDraft(await walletBrowser.buildVoucherBuy({
    fundingUtxos: fundingUtxos.map(builderUtxo),
    carrierFundingUtxo: builderUtxo(carrierUtxo),
    carrierSigningPubKeyHex: await backend.carrierSigningPubKeyHex(),
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
    walletSeedHex: derived.seed,
    usedVoucherKeyIndexes,
    usedViewKeyIndexes,
    count,
  }));
  // count × the voucher price: the same payment is the same count.
  if (draft.voucherPaymentSats !== confirmedPaymentSats) {
    throw codedError('VOUCHER_BUY_TERMS_CHANGED',
      `the VOUCHER_BUY pays ${draft.voucherPaymentSats} sats, confirmed ${String(confirmedPaymentSats)}`);
  }
  const signed = await backend.sign(draft.psbts, draft.signingPlan);
  yield* sendAndFollow(backend, signed, async () => {
    await recordUsedVoucherKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, draft.voucherKeyIndex);
    await recordUsedViewKeyIndex(ACTIVE_NETWORK, { ownerPk: derived.ownerPk }, draft.viewKeyIndex);
  });
}
