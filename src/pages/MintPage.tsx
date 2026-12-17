import { useEffect, useState } from 'preact/hooks';
import { recordDemoMint } from '../wallet/claim-ledger';
import { MAX_MINT_SHARES_PER_TX, MIN_MINT_SHARES_PER_TX, VOUCHER_PRICE_SATS, VOUCHERS_PER_MINT }
  from 'zerosats-validator/consensus/params';
import { shownMintRule } from '../mint/referral-mode';
import { MintReferralSplit } from '../components/MintReferralSplit';
import { buildRegtestMint, finalizeRegtestMint, requestRegtestConnect, requestRegtestStatus, subscribeToRegtest }
  from '../wallet/regtest-actions';
import type { RegtestStatus } from '../wallet/regtest-client';
import { MintProgress } from '../components/MintProgress';
import { MintStagePrices } from '../components/MintStagePrices';
import { getMintPricing } from '../mint/pricing';
import { getMintSoldShares } from '../mint/sold-shares';
import { PageFrame } from '../components/PageFrame';
import { LineTailText } from '../components/LineTailText';
import { MintCarrierNotice } from '../components/MintCarrierNotice';
import type { PageProps } from './page-types';
import { getPluralCategory } from '../i18n';
import { NetworkFee } from '../components/NetworkFee';
import { estimateNetworkFee, getMintTotalSats } from '../fees/network-fee';
import { useP2aMarkerSats } from '../fees/p2a-marker';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { IS_DEMO_BUILD } from '../build-mode';
import { isNodeDataSource } from '../api/node-data-source';
import { createMintTransactionOutputs } from '../api/transaction-output-builders';
import { isWalletConnected, subscribeToCurrentWalletConnection } from '../wallet/wallet-connection-state';
import { ACTIVE_NETWORK } from '../node/network';
import { getPendingReferralCode } from '../referral/pending-referral-code';
import { RegtestWalletAdapter } from '../wallet/adapters';
import { prepareSigning, signPreparedPsbt, type PreparedSigning } from '../wallet/psbt-confirmation';
import { MintRegtestControls } from '../components/MintRegtestControls';
import { validateReferralCode } from '../referral/referral-code';
import { mintEnded, mintStartState } from '../mint/mint-start';
import { MintStartNotice } from '../components/MintStartNotice';
import { canSubmitMint, isMintLocked } from '../mint/can-submit-mint';
import { isPhaseTwoOpen } from '../node/launch-phase';
import { MintJourney } from '../components/MintJourney';
import { MintCostDetails } from '../components/MintCostDetails';
import { MintShortfallNotices } from '../components/MintShortfallNotices';
import { MintEndedResults } from '../components/MintEndedResults';
import { activeApi } from '../api';
import { useReferralPageState } from '../referral/use-referral-page-state';
import { MintReferralField, MintReferralNotices, shouldKeepReferralFieldOpen } from '../referral/ReferralNotices';
import { requestWalletReconnect } from '../wallet/wallet-reconnect-request';
const voucherFeeSats = VOUCHER_PRICE_SATS * BigInt(VOUCHERS_PER_MINT);

export function MintPage({ locale, t, stage, snapshot, onNavigate, onTransaction }: PageProps) {
  const rule = shownMintRule(snapshot.mintReferralMode, ACTIVE_NETWORK);
  const { mode: referralMode, btc: btcReferral, zsatPerShare } = rule;
  const [units, setUnits] = useState(1);
  const mintedZsat = (zsatPerShare * BigInt(units)).toLocaleString(locale);
  const [review, setReview] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [regtest, setRegtest] = useState<RegtestStatus | null>(null);
  const [regtestBusy, setRegtestBusy] = useState(false);
  const [regtestNotice, setRegtestNotice] = useState('');
  const [regtestMintTxid, setRegtestMintTxid] = useState('');
  const [walletConnected, setWalletConnected] = useState(isWalletConnected);
  const { code: mintReferralCode, updateCode: updateReferralCode, bindingStatus: referralBindingStatus,
    ownCode: ownReferralCode } = useReferralPageState(ACTIVE_NETWORK);
  const getReferralError = (code: string) => {
    if (!isNodeDataSource || !code) return '';
    const error = validateReferralCode(code, ACTIVE_NETWORK);
    return error === 'payment-address' ? t('referral.paymentAddressError')
      : error === 'invalid' ? t('referral.invalidCodeError') : '';
  };
  const [mintReferralError, setMintReferralError] = useState(() => getReferralError(mintReferralCode));
  const [referralFieldOpen, setReferralFieldOpen] = useState(Boolean(mintReferralCode));
  useEffect(() => {
    setReferralFieldOpen((open) => shouldKeepReferralFieldOpen(open, mintReferralCode));
    setMintReferralError(getReferralError(mintReferralCode));
  }, [mintReferralCode]);
  const [regtestDraft, setRegtestDraft] = useState<{
    draftId: string;
    prepared: PreparedSigning[];
    toSignInputs: { index: number; address: string }[][];
    carrierInputIndexes: number[][];
  } | null>(null);
  useEffect(() => subscribeToCurrentWalletConnection(setWalletConnected), []);
  useEffect(() => {
    const unsubscribe = subscribeToRegtest(setRegtest);
    if (import.meta.env.DEV) {
      void requestRegtestStatus().catch(() => setRegtest(null));
    }
    return unsubscribe;
  }, []);
  const runRegtestMint = async () => {
    setRegtestBusy(true);
    setRegtestNotice('');
    setRegtestMintTxid('');
    try {
      if (!regtest?.connected) await requestRegtestConnect();
      const draft = await buildRegtestMint(units);
      setRegtestDraft({
        draftId: draft.draftId,
        prepared: draft.psbts.map((psbtBase64) => prepareSigning(psbtBase64, { network: 'regtest' })),
        toSignInputs: draft.toSignInputs,
        carrierInputIndexes: draft.carrierInputIndexes,
      });
    } catch (error) {
      setRegtestNotice((error as Error).message);
    } finally {
      setRegtestBusy(false);
    }
  };
  const signAndBroadcastRegtestMint = async () => {
    if (!regtestDraft) return;
    setRegtestBusy(true);
    setRegtestNotice('');
    try {
      const adapter = new RegtestWalletAdapter();
      const signedPsbts = await Promise.all(regtestDraft.prepared.map((prepared, index) =>
        signPreparedPsbt(adapter, prepared, {
          toSignInputs: regtestDraft.toSignInputs[index] ?? [],
          regtestCarrierInputIndexes: regtestDraft.carrierInputIndexes[index] ?? [],
        }),
      ));
      const result = await finalizeRegtestMint(regtestDraft.draftId, signedPsbts);
      setRegtest(result);
      setRegtestMintTxid(result.mint.txid);
      setRegtestNotice(t('regtest.mintRecorded', {
        amount: (BigInt(units) * zsatPerShare).toLocaleString(),
        txid: formatSensitiveIdentifier(result.mint.txid),
      }));
      setRegtestDraft(null);
      setReview(false);
    } catch (error) {
      setRegtestNotice((error as Error).message);
    } finally {
      setRegtestBusy(false);
    }
  };
  const soldShares = getMintSoldShares(snapshot, regtest);
  const mintPricing = getMintPricing(soldShares, units, referralMode);
  const networkFeeSats = estimateNetworkFee('MINT', {}, snapshot.feeRateSatPerVb);
  const p2aMarkerSats = useP2aMarkerSats();
  const totalSats = networkFeeSats === null
    ? null
    : getMintTotalSats(mintPricing.mintCostSats, voucherFeeSats, networkFeeSats, p2aMarkerSats ?? 0n);
  const mintAvailability = mintStartState(snapshot.mintStartHeight, snapshot.height);
  const mintClosed = isNodeDataSource
    ? mintEnded(snapshot.height, snapshot.mintCloseHeight, snapshot.mintedShares, snapshot.totalShares)
    : stage !== 'mint';
  const mintLocked = isMintLocked(isNodeDataSource, mintClosed, mintAvailability.status);
  const mintSubmissionAllowed = canSubmitMint(mintLocked, networkFeeSats, mintReferralError);
  const recordMint = () => {
    if (mintLocked) return;
    if (networkFeeSats === null) {
      setRegtestNotice(t('fees.estimateUnavailable'));
      return;
    }
    if (!mintSubmissionAllowed) return;
    onTransaction?.({
      kind: 'mint',
      outputs: createMintTransactionOutputs({
        treasuryAddress: mintPricing.treasuryAddress,
        voucherWalletAddress: mintPricing.voucherWalletAddress,
        notConfiguredLabel: t('mint.notConfigured'),
        mintCostSats: mintPricing.mintCostSats,
        voucherFeeSats,
        mintPurpose: t('transaction.purposeMint'),
        voucherPurpose: t('transaction.purposeVoucher'),
      }),
      networkFeeSats,
      burnSats: 0n,
      mintShares: units,
      details: [{ label: t('mint.youReceive'), value: `${mintedZsat} ZSAT` }],
      ...(isNodeDataSource && mintReferralCode ? { mintReferralCode } : {}),
    }, () => {
      // Nodes mode: the balance comes from the next scan of the chain, not from a demo record.
      if (isNodeDataSource) {
        // The confirmed MINT has used the code; keeping it would attach it to later MINTs. A code stored since then
        // (a new referral link) is kept.
        if (mintReferralCode && getPendingReferralCode(ACTIVE_NETWORK) === mintReferralCode) {
          updateReferralCode('');
        }
        onNavigate('wallet');
        return;
      }
      const amountZsat = recordDemoMint(BigInt(units));
      setRecorded(true);
      if (amountZsat > 0) onNavigate('wallet');
    });
  };
  const clampUnits = (value: number) => Math.max(MIN_MINT_SHARES_PER_TX, Math.min(MAX_MINT_SHARES_PER_TX, value));
  const decreaseUnits = () => setUnits(clampUnits(units - 1));
  const increaseUnits = () => setUnits(clampUnits(units + 1));
  const updateUnits = (value: string) => setUnits(clampUnits(Number(value) || MIN_MINT_SHARES_PER_TX));
  const updateMintReferralCode = (value: string) => {
    const code = value.trim();
    updateReferralCode(code);
    setMintReferralError(getReferralError(code));
  };
  if (mintClosed) return <PageFrame locale={locale} t={t} eyebrow={t('mint.eyebrow')}
    title={t('mint.title')} subtitle={t('mint.subtitle')}>
    <MintEndedResults api={activeApi} dataVersion={snapshot.height} locale={locale} t={t}
      snapshot={snapshot} soldShares={soldShares} onNavigate={onNavigate} />
  </PageFrame>;
  return <PageFrame locale={locale} t={t} eyebrow={t('mint.eyebrow')} title={t('mint.title')}
    subtitle={t('mint.subtitle')}>
    <MintShortfallNotices dataVersion={snapshot.height} locale={locale} t={t} />
    <div class="mint-workspace">
      <section class="form-card mint-primary-form">
        <label class="field-label" for="mint-units">{t('mint.quantity')}</label>
        <div class="number-field">
          <button aria-label={t('common.decrease')} onClick={decreaseUnits}>−</button>
          <input
            id="mint-units"
            type="number"
            min={MIN_MINT_SHARES_PER_TX}
            max={MAX_MINT_SHARES_PER_TX}
            value={units}
            onInput={(event) => updateUnits((event.currentTarget as HTMLInputElement).value)}
          />
          <span>{t('mint.unit')}</span>
          <button aria-label={t('common.increase')} onClick={increaseUnits}>+</button>
        </div>
        <p class="form-note">{t('mint.quantityRange', { min: MIN_MINT_SHARES_PER_TX, max: MAX_MINT_SHARES_PER_TX })}</p>
        <div class="fee-row">
          <span>{t(`mint.shareCost.${getPluralCategory(locale, units)}`, { count: units })}</span>
          <strong>{mintPricing.mintCostSats.toLocaleString(locale)} sats</strong>
        </div>
        <div class="fee-row">
          <span>{t('mint.voucherPurchase', {
            count: VOUCHERS_PER_MINT,
            amount: voucherFeeSats.toLocaleString(locale),
          })}</span>
        </div>
        <div class="fee-row">
          <span class="fee-row-label">{t('mint.cost')}</span>
          <NetworkFee snapshot={snapshot} t={t} locale={locale} type="MINT" params={{}} />
        </div>
        {p2aMarkerSats ? <div class="fee-row"><span>{t('market.p2aMarker')}</span>
          <strong>{p2aMarkerSats.toLocaleString(locale)} sats</strong></div> : null}
        <div class="fee-row">
          <span class="fee-row-label">{t('mint.totalCost')}</span>
          <strong>
            {totalSats === null ? t('mint.walletDetermines') : `${totalSats.toLocaleString(locale)} sats`}
          </strong>
        </div>
        <MintReferralField t={t} code={mintReferralCode} open={referralFieldOpen}
          onInput={updateMintReferralCode} error={isNodeDataSource ? mintReferralError : undefined} />
        {btcReferral && mintReferralCode && !mintReferralError && <MintReferralSplit
          paymentSats={mintPricing.mintCostSats} locale={locale} t={t} />}
        <MintReferralNotices status={referralBindingStatus} ownCode={ownReferralCode} t={t} />
        {isNodeDataSource && <MintStartNotice state={mintAvailability} locale={locale} t={t} />}
        {mintClosed && <p role="status">{t('mint.ended')}</p>}
        {!review && <button
          class="button button-primary button-wide"
          disabled={mintLocked || Boolean(isNodeDataSource && mintReferralError)}
          onClick={() => walletConnected || regtest?.connected
            ? setReview(true)
            : requestWalletReconnect()}
        >
          {mintClosed ? t('mint.ended') : walletConnected || regtest?.connected ? t('mint.submit') : t('mint.connect')}
          <span aria-hidden="true">↗</span>
        </button>}
        {review && <div class="mint-review" role="status">
          <p>{t('mint.reviewSummary', { count: units, total: mintedZsat })}</p>
          {!isNodeDataSource && <p>{recorded ? t('mint.demoMintSuccess') : t('mint.success')}
            {!recorded && <> · {t('mint.mock')}</>}
          </p>}
          {/* Shown when the user is about to sign, where an unconfirmed funding output matters. */}
          {isNodeDataSource && <MintCarrierNotice locale={locale} t={t} />}
          {IS_DEMO_BUILD && <button
            class="button button-quiet button-wide"
            disabled={!mintSubmissionAllowed}
            onClick={recordMint}
          >
            {t('mint.simulateSuccess')}
          </button>}
          {isNodeDataSource && <button
            class="button button-primary button-wide"
            disabled={!mintSubmissionAllowed}
            onClick={recordMint}
          >
            {t('mint.signAndSend')}
          </button>}
          {networkFeeSats === null && <p class="inline-result" role="status">
            {t('fees.estimateUnavailable')}
          </p>}
        </div>}
        <p class="form-note"><LineTailText text={t('mint.notice')} locale={locale} /></p>
        <MintCostDetails locale={locale} t={t} voucherWalletAddress={mintPricing.voucherWalletAddress}
          btc={btcReferral} />
        {import.meta.env.DEV && <MintRegtestControls t={t} locale={locale} regtest={regtest} busy={regtestBusy}
          notice={regtestNotice} txid={regtestMintTxid} units={units}
          shareAmount={zsatPerShare.toLocaleString(locale)} prepared={regtestDraft?.prepared ?? null}
          onMint={runRegtestMint} onSign={signAndBroadcastRegtestMint} />}
      </section>
      <div class="mint-context">
        <MintJourney stage={stage} t={t} phaseTwoOpen={isPhaseTwoOpen(ACTIVE_NETWORK, snapshot.launchPhase)}
          onOpenStatus={() => onNavigate('status')} />
        <MintProgress snapshot={snapshot} t={t} regtest={regtest} locale={locale} />
        <MintStagePrices soldShares={soldShares} mode={referralMode} nodeStages={snapshot.mintStages}
          locale={locale} t={t} />
      </div>
    </div>
  </PageFrame>;
}
