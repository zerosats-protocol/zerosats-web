import { useEffect, useRef, useState } from 'preact/hooks';
import { REFERRER_REGISTRATION_GRACE_BLOCKS } from 'zerosats-validator/consensus/params';
import type { TransactionSummary } from '../api/types';
import type { Translator } from '../pages/page-types';
import type { OwnReferralSelection } from '../referral/load-own-referral-code';
import { loadWalletBrowser } from '../wallet/wallet-browser-loader';
import { estimateNetworkFee } from '../fees/network-fee';
import { formatSensitiveIdentifier } from '../format/sensitive-identifier';
import { CopyTextButton } from './CopyTextButton';
import { getPendingReferrerRegistration, clearPendingReferrerRegistration,
  subscribeToPendingReferrerRegistration, type PendingReferrerRegistration,
} from '../wallet/pending-referrer-registration';
import { payoutRoleCheckMessageKey, usePayoutRoleCheck, type PayoutRoleCheck } from '../wallet/payout-role-check';

export function payoutChangeRemainingBlocks(selection: NonNullable<OwnReferralSelection>): number | null {
  if (!selection.payoutScriptHex) return 0;
  const lastHeight = selection.changedAtHeight ?? selection.registrationHeight;
  if (lastHeight === null || !Number.isSafeInteger(selection.statusHeight)) return null;
  // The validator checks the earliest inclusion height, statusView.height + 1 (claim.mjs assertPayoutChangeAllowed).
  return Math.max(0, lastHeight + REFERRER_REGISTRATION_GRACE_BLOCKS - (selection.statusHeight + 1));
}

// The wallet's referral identities that have no payout address yet, the main one first, up to the validator's batch
// limit. Identities that already have one are never included: registering the same script again is refused.
export function unregisteredIdentityOwnerPks(
  selection: NonNullable<OwnReferralSelection>,
  limit: number | null,
): string[] {
  if (limit === null) return [];
  const unregistered = selection.identities.filter((identity) => identity.payoutScriptHex === null);
  const mainFirst = [
    ...unregistered.filter((identity) => identity.ownerPk === selection.ownerPk),
    ...unregistered.filter((identity) => identity.ownerPk !== selection.ownerPk),
  ];
  return mainFirst.map((identity) => identity.ownerPk).slice(0, limit);
}

// A first registration of the main identity can take the other unregistered identities along. Once the main identity
// has an address, changing it stays per identity (the validator's cooldown) and is never batched.
export function batchRegistrationOwnerPks(
  selection: NonNullable<OwnReferralSelection>,
  limit: number | null,
): string[] {
  if (selection.payoutScriptHex) return [selection.ownerPk];
  const batch = unregisteredIdentityOwnerPks(selection, limit);
  return batch.length > 0 ? batch : [selection.ownerPk];
}

// With the main identity registered, the other identities that still need an address: registered to the same one.
export function otherIdentitiesToRegister(
  selection: NonNullable<OwnReferralSelection>,
  limit: number | null,
): string[] {
  return selection.payoutScriptHex ? unregisteredIdentityOwnerPks(selection, limit) : [];
}

function registrationFeeSats(feeRateSatPerVb?: number | null): bigint | null {
  return estimateNetworkFee('CLAIM', { recordCount: 1 }, feeRateSatPerVb);
}

// What each identity beyond the first adds to the network fee, or null when the fee rate is not known yet.
function extraRegistrationFeeSats(feeRateSatPerVb: number | null | undefined, count: number): bigint | null {
  const each = registrationFeeSats(feeRateSatPerVb);
  return each === null ? null : each * BigInt(Math.max(0, count - 1));
}

export function WalletReferrerPayoutContent({
  selection, address, error, busy, pending, roleCheck = { state: 'ok' }, t, onAddress, onReview,
  batchCount = 1, registerAll = false, extraFeeSats = null, onRegisterAll,
  otherCount = 0, otherPending = null, otherFeeSats = null, onRegisterOthers, btc = false,
}: {
  selection: NonNullable<OwnReferralSelection>;
  address: string;
  error: string;
  busy: boolean;
  pending?: PendingReferrerRegistration | null;
  roleCheck?: PayoutRoleCheck;
  t: Translator;
  onAddress: (address: string) => void;
  onReview: () => void;
  // Identities one signing step can register, whether the box is ticked, and the fee the extra ones add.
  batchCount?: number;
  registerAll?: boolean;
  extraFeeSats?: bigint | null;
  onRegisterAll?: (checked: boolean) => void;
  // The wallet's other identities without an address (main one registered), their pending registration, and the fee.
  otherCount?: number;
  otherPending?: PendingReferrerRegistration | null;
  otherFeeSats?: bigint | null;
  onRegisterOthers?: () => void;
  // "btc-10pct": MINT referrals are paid to this address, so a dedicated address is advised (CTO, 2026-12-07).
  btc?: boolean;
}) {
  const remaining = payoutChangeRemainingBlocks(selection);
  const registered = selection.payoutAddress !== null;
  const unchanged = registered && address.trim() === selection.payoutAddress;
  const roleMessageKey = payoutRoleCheckMessageKey(roleCheck);
  return <div class="wallet-referrer-payout">
    {registered && <div class="wallet-account-row compact">
      <span>{t('wallet.referrerPayoutAddress')}</span>
      <code title={selection.payoutAddress!}>{formatSensitiveIdentifier(selection.payoutAddress!)}</code>
      <CopyTextButton value={selection.payoutAddress!} t={t} />
    </div>}
    <label class="wallet-referrer-payout-field">
      <span>{t('wallet.referrerPayoutAddress')}</span>
      <input class="text-field mono" value={address} disabled={Boolean(pending)}
        aria-label={t('wallet.referrerPayoutAddress')}
        onInput={(event) => onAddress(event.currentTarget.value)} />
    </label>
    {btc && <p class="term-help">{t('referral.btcDedicatedAddress')}</p>}
    {batchCount > 1 && !pending && <label class="wallet-referrer-register-all">
      <input type="checkbox" checked={registerAll} onChange={(event) => onRegisterAll?.(event.currentTarget.checked)} />
      <span>{t('wallet.registerAllReferralIdentities', { count: batchCount })}</span>
      <small>{t('wallet.registerAllReferralIdentitiesNote')}</small>
      {extraFeeSats !== null && <small>
        {t('wallet.registerAllReferralIdentitiesFee', { extraFeeSats: extraFeeSats.toString() })}
      </small>}
    </label>}
    <button class="button button-primary" type="button"
      disabled={busy || Boolean(pending) || remaining !== 0 || unchanged || roleCheck.state !== 'ok'}
      onClick={onReview}>{t(registered ? 'wallet.changeReferrerPayout' : 'wallet.registerReferrerPayout')}</button>
    {pending && <>
      <p class="term-help" role="status">{t('wallet.referrerRegistrationPending')}</p>
      <div class="wallet-referrer-payout-txid">
        <code title={pending.txid}>{formatSensitiveIdentifier(pending.txid)}</code>
        <CopyTextButton value={pending.txid} t={t} />
      </div>
    </>}
    {otherCount > 0 && <div class="wallet-referrer-others">
      <p class="term-help">{t('wallet.otherIdentitiesUnregistered', { count: otherCount })}</p>
      <small>{t('wallet.registerAllReferralIdentitiesNote')}</small>
      {otherFeeSats !== null && <small>
        {t('wallet.registerAllReferralIdentitiesFee', { extraFeeSats: otherFeeSats.toString() })}
      </small>}
      <button class="button button-quiet" type="button" disabled={busy || Boolean(otherPending)}
        onClick={onRegisterOthers}>{t('wallet.registerOtherIdentities')}</button>
      {otherPending && <p class="term-help" role="status">{t('wallet.referrerRegistrationPending')}</p>}
    </div>}
    {remaining !== null && remaining > 0 && <p class="term-help">
      {t('wallet.referrerPayoutBlocksRemaining', { blocks: remaining })}
    </p>}
    {remaining === null && <p class="term-help">{t('wallet.referrerPayoutHeightUnavailable')}</p>}
    {!pending && !unchanged && roleMessageKey && <p class="term-help" role="status">{t(roleMessageKey)}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function WalletReferrerPayout({ selection, bitcoinAddress, feeRateSatPerVb, t, onTransaction, btc = false }: {
  selection: NonNullable<OwnReferralSelection>;
  btc?: boolean;
  bitcoinAddress: string;
  feeRateSatPerVb?: number | null;
  t: Translator;
  onTransaction: (summary: TransactionSummary) => void;
}) {
  const [address, setAddress] = useState(bitcoinAddress);
  const addressEdited = useRef(false);
  const roleCheck = usePayoutRoleCheck(address, 'referrer', selection.ownerPk);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(() => getPendingReferrerRegistration(selection.ownerPk));
  const [registerAll, setRegisterAll] = useState(false);
  const [batchLimit, setBatchLimit] = useState<number | null>(null);
  useEffect(() => {
    void loadWalletBrowser().then((walletBrowser) => {
      setBatchLimit(Number(walletBrowser.MAX_REFERRER_REGISTRATIONS_PER_BATCH));
    }, () => setBatchLimit(null));
  }, []);
  const batchOwnerPks = batchRegistrationOwnerPks(selection, batchLimit);
  const batchCount = batchOwnerPks.length;
  const otherOwnerPks = otherIdentitiesToRegister(selection, batchLimit);
  const [otherPending, setOtherPending] = useState<PendingReferrerRegistration | null>(null);
  useEffect(() => setAddress(bitcoinAddress), [bitcoinAddress]);
  // The wallet's own address is only a suggestion: when it already receives node payouts it is not prefilled.
  useEffect(() => {
    if (!addressEdited.current && address === bitcoinAddress && roleCheck.state === 'refused'
      && roleCheck.code === 'PAYOUT_SCRIPT_IN_USE_BY_STAKE') {
      setAddress('');
    }
  }, [roleCheck, address, bitcoinAddress]);
  const pendingOfOthers = () => selection.identities
    .filter((identity) => identity.ownerPk !== selection.ownerPk)
    .map((identity) => getPendingReferrerRegistration(identity.ownerPk))
    .find((entry) => entry !== null) ?? null;
  useEffect(() => subscribeToPendingReferrerRegistration(() => {
    setPending(getPendingReferrerRegistration(selection.ownerPk));
    setOtherPending(pendingOfOthers());
  }), [selection.ownerPk, selection.identities]);
  useEffect(() => setOtherPending(pendingOfOthers()), [selection.identities]);
  // A registration is no longer pending once the status view shows its script, for any of the wallet's identities.
  useEffect(() => {
    for (const identity of selection.identities) {
      const entry = getPendingReferrerRegistration(identity.ownerPk);
      if (entry && identity.payoutScriptHex?.toLowerCase() === entry.scriptHex) {
        clearPendingReferrerRegistration(identity.ownerPk);
      }
    }
  }, [selection.identities]);
  // The summary of one registration step: the main identity alone, or several identities in one signing step.
  const openSummary = async (payoutAddress: string, ownerPks: readonly string[], batch: boolean) => {
    if (busy || pending) return;
    setBusy(true);
    setError('');
    try {
      const { referralPayoutScriptHex } = await import('../wallet/node-referrer-registration');
      referralPayoutScriptHex(payoutAddress);
      // The public estimator has no zero-record CLAIM shape; the one-record shape is the available fee preview.
      const feePerRegistrationSats = registrationFeeSats(feeRateSatPerVb);
      onTransaction({
        kind: 'referrer-registration',
        referrerPayoutAddress: payoutAddress.trim(),
        referrerRegistrationOwnerPk: ownerPks[0],
        ...(batch ? { referrerRegistrationOwnerPks: [...ownerPks] } : {}),
        outputs: [],
        networkFeeSats: feePerRegistrationSats === null ? null : feePerRegistrationSats * BigInt(ownerPks.length),
        burnSats: 0n,
        details: [
          { label: t('wallet.referrerPayoutAddress'), value: payoutAddress.trim() },
          ...(ownerPks.length > 1
            ? [{ label: t('wallet.referralIdentitiesRegistered'), value: String(ownerPks.length) }] : []),
        ],
        networkFeePayer: 'wallet',
      });
    } catch (cause) {
      const code = (cause as { code?: string }).code;
      const { getWalletErrorMessageKey } = await import('../wallet/error-message-key');
      setError(t((code && getWalletErrorMessageKey(code)) || 'errors.referrerPayoutAddressInvalid'));
    } finally {
      setBusy(false);
    }
  };
  const review = () => {
    const batch = registerAll && batchCount > 1;
    return openSummary(address, batch ? batchOwnerPks : [selection.ownerPk], batch);
  };
  return <WalletReferrerPayoutContent selection={selection} address={address} error={error} busy={busy}
    pending={pending} roleCheck={roleCheck} t={t} onReview={() => void review()} btc={btc}
    batchCount={batchCount} registerAll={registerAll} onRegisterAll={setRegisterAll}
    otherCount={otherOwnerPks.length} otherPending={otherPending}
    otherFeeSats={extraRegistrationFeeSats(feeRateSatPerVb, otherOwnerPks.length + 1)}
    onRegisterOthers={() => void openSummary(selection.payoutAddress!, otherOwnerPks, true)}
    extraFeeSats={extraRegistrationFeeSats(feeRateSatPerVb, batchCount)}
    onAddress={(next) => {
      addressEdited.current = true;
      setAddress(next);
    }} />;
}
