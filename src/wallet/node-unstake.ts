import type { TransactionState } from '../api/types';
import { getActiveDerivedWallet } from './key-derivation';
import { readNodeWalletCursor } from '../api/node-wallet-balance';
import { nodeWriteBackend } from './node-tx-backend';
import { codedError, sendAndFollow, splitCarrierFunding } from './node-transaction-shared';
import { loadWalletBrowser } from './wallet-browser-loader';
import { builderUtxo } from './wallet-utxos';
import { verifyUnstakeSignature } from './unstake-signature';
import { stakeRevealFunding } from './commit-change-reveal';

// confirmedAtomic: the stake the confirmation said is returned. It must be what the agreed stake record states.
export async function *nodeUnstake(stakeTxid: string, signatureHex: string, confirmedAtomic: bigint | undefined,
  confirmedFeeRate: number | undefined): AsyncGenerator<TransactionState> {
  const derived = getActiveDerivedWallet();
  if (!derived) throw codedError('WALLET_NOT_CONNECTED', 'connect a wallet first');
  if (!/^[0-9a-f]{64}$/.test(stakeTxid)) throw codedError('STAKE_TXID_INVALID', 'invalid stake transaction id');
  const { backend } = await nodeWriteBackend('UNSTAKE');
  const [statusView, fee, utxos, cursor] = await Promise.all([
    backend.statusView(), backend.feeRate(confirmedFeeRate), backend.fundingUtxos(),
    readNodeWalletCursor(),
  ]);
  const nodes = statusView.nodes as { stakes?: Array<Record<string, unknown>> } | undefined;
  const stake = nodes?.stakes?.find((candidate) => candidate.stakeTxid === stakeTxid);
  if (!stake || typeof stake.nodeSignPk !== 'string') {
    throw codedError('UNSTAKE_NOT_OWNED', 'stake is absent or has no signing public key');
  }
  if (confirmedAtomic === undefined || typeof stake.stakeAtomic !== 'string' || !/^[1-9][0-9]*$/.test(stake.stakeAtomic)
    || BigInt(stake.stakeAtomic) !== confirmedAtomic) {
    throw codedError('UNSTAKE_TERMS_CHANGED', `the stake is ${String(stake.stakeAtomic)} atomic, confirmed `
      + `${String(confirmedAtomic)}`);
  }
  const signature = await verifyUnstakeSignature(stakeTxid, signatureHex, stake.nodeSignPk);
  const walletBrowser = await loadWalletBrowser();
  const { carrier, funding } = splitCarrierFunding(utxos, statusView, fee.feeRateSatPerVb, cursor.listings);
  const context = statusView as {
    config: Parameters<typeof stakeRevealFunding>[0]['config'];
  } & Record<string, unknown>;
  const { outputs, builderFunding } = await stakeRevealFunding({
    walletBrowser, operation: 'UNSTAKE', carrier, funding, config: context.config,
    feeRateSatVb: fee.feeRateSatPerVb,
  });
  const draft = await walletBrowser.buildUnstake({
    stakeTxid,
    sig: signature,
    outputs,
    ...builderFunding,
    carrierFundingUtxo: builderUtxo(carrier),
    carrierSigningPubKeyHex: await backend.carrierSigningPubKeyHex(),
    feeRateSatVb: fee.feeRateSatPerVb,
    statusView,
  });
  yield* sendAndFollow(backend, await backend.sign(draft.psbts, draft.signingPlan));
}
