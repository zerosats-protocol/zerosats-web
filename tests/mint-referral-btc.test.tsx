import { describe, expect, it, vi } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import { protocolDestinations } from 'zerosats-validator/consensus/browser';
import type { MintReferralOutcome, TransactionSummary } from '../src/api/types';
import { MintReferralNotice } from '../src/components/MintReferralNotice';
import { payoutAddress, shownTransactionOutputs } from '../src/mint/mint-referral-outputs';
import { ACTIVE_NETWORK } from '../src/node/network';
import { requireConfirmedMintTerms } from '../src/wallet/mint-confirmed-terms';
import {
  MINT_REFERRAL_RETRY_DELAYS_MS, mintReferralOutcome, readConfirmedMintReferral, requireSeenMintReferral,
} from '../src/wallet/mint-referral-btc';
import { failedState } from '../src/wallet/failed-state';
import { markSent } from '../src/wallet/sent-transaction-error';

// The text of a rendered tree without hooks, and the handler of its button.
const nodesOf = (node: ComponentChildren): ComponentChildren[] => Array.isArray(node) ? node.flatMap(nodesOf)
  : node && typeof node === 'object' ? [node, ...nodesOf((node as VNode<{ children?: ComponentChildren }>).props.children)]
    : [node];
const texts = (node: ComponentChildren): string => nodesOf(node)
  .filter((part) => typeof part === 'string').join('');
const clickOf = (node: ComponentChildren): (() => void) => {
  const button = nodesOf(node).find((part) => (part as VNode | null)?.type === 'button');
  return (button as VNode<{ onClick: () => void }>).props.onClick;
};

const endpoint = (url: string) => ({ stakeId: url, apiUrl: url, lastDigestHeight: 10 });
const agreed = (agreedNodes: number, tradeable = true) => ({
  facts: '{}', height: 10, stateRoot: 'ab', agreedNodes, askedNodes: agreedNodes, comparedNodes: agreedNodes, tradeable,
});
const coded = (code: string) => Object.assign(new Error(code), { code });

// Twenty-fourth review L-1 and L-2: a "btc-10pct" MINT is built only from referral facts at least two nodes agree on;
// a disagreement that passes (a node one block behind) is read again before the MINT is refused.
describe('the agreed referral facts of a btc-10pct MINT', () => {
  const options = { endpoints: async () => [endpoint('http://a.test'), endpoint('http://b.test')],
    payerScriptHex: '5120' + '11'.repeat(32), referrerPk: '7', minimumNodes: 2 };

  it('are read again while the nodes disagree, and used once two agree', async () => {
    const read = vi.fn()
      .mockRejectedValueOnce(coded('NODE_STATE_ROOT_MISMATCH'))
      .mockRejectedValueOnce(coded('MINT_REFERRAL_FACTS_MISMATCH'))
      .mockResolvedValueOnce(agreed(2));
    const waits: number[] = [];
    const confirmed = await readConfirmedMintReferral({ ...options, read, wait: async (ms) => { waits.push(ms); } });
    expect(confirmed.agreedNodes).toBe(2);
    expect(waits).toEqual(MINT_REFERRAL_RETRY_DELAYS_MS.slice(0, 2));
    expect(read.mock.calls[0][0]).toMatchObject({ payerScriptHex: options.payerScriptHex, referrerPk: '7' });
  });

  it('refuse the MINT when only one node confirms them, after the retries', async () => {
    const read = vi.fn().mockResolvedValue(agreed(1));
    await expect(readConfirmedMintReferral({ ...options, read, wait: async () => undefined }))
      .rejects.toMatchObject({ code: 'MINT_REFERRAL_UNCONFIRMED' });
    expect(read).toHaveBeenCalledTimes(MINT_REFERRAL_RETRY_DELAYS_MS.length + 1);
    await expect(readConfirmedMintReferral({ ...options, minimumNodes: 1, read: vi.fn().mockResolvedValue(agreed(1)),
      wait: async () => undefined })).resolves.toMatchObject({ agreedNodes: 1 });
    await expect(readConfirmedMintReferral({ ...options, minimumNodes: 1,
      read: vi.fn().mockResolvedValue(agreed(1, false)), wait: async () => undefined }))
      .rejects.toMatchObject({ code: 'MINT_REFERRAL_UNCONFIRMED' });
  });

  // Twenty-fifth review L-6: each read asks the nodes that agree at that moment; too few of them refuse at once.
  it('ask the nodes that agree at each read, and refuse at once when too few agree', async () => {
    const lists = [[endpoint('http://a.test'), endpoint('http://b.test')],
      [endpoint('http://b.test'), endpoint('http://c.test')]];
    const read = vi.fn().mockRejectedValueOnce(coded('MINT_REFERRAL_FACTS_MISMATCH')).mockResolvedValueOnce(agreed(2));
    let reads = 0;
    await readConfirmedMintReferral({ ...options, endpoints: async () => lists[reads++], read,
      wait: async () => undefined });
    expect(read.mock.calls.map(([input]) => input.endpoints.map((node: { apiUrl: string }) => node.apiUrl)))
      .toEqual([['http://a.test', 'http://b.test'], ['http://b.test', 'http://c.test']]);
    const unread = vi.fn();
    const waits: number[] = [];
    await expect(readConfirmedMintReferral({ ...options, endpoints: async () => [endpoint('http://a.test')],
      read: unread, wait: async (ms) => { waits.push(ms); } })).rejects.toMatchObject({ code: 'MINT_REFERRAL_UNCONFIRMED' });
    expect(unread).not.toHaveBeenCalled();
    expect(waits).toEqual([]);
  });

  it('give up at once on any other failure', async () => {
    const read = vi.fn().mockRejectedValue(coded('NODE_STATUS_MALFORMED'));
    await expect(readConfirmedMintReferral({ ...options, read, wait: async () => undefined }))
      .rejects.toMatchObject({ code: 'NODE_STATUS_MALFORMED' });
    expect(read).toHaveBeenCalledTimes(1);
  });
});

const summary = (extra: Partial<TransactionSummary> = {}): TransactionSummary => ({
  kind: 'mint', mintShares: 1, networkFeeSats: 500n, burnSats: 0n, outputs: [], ...extra,
});
const draftReferral = (paid: string, referrerPk: string | null, ignoredReason: string | null) => ({
  paymentSats: '100000', referralSats: '10000', referralPaidSats: paid, referrerPk: referrerPk ?? '0',
  referrerPayoutScriptHex: paid === '0' ? null : '5120' + '22'.repeat(32), ignoredReason,
});
const changed = (call: () => void): MintReferralOutcome | undefined => {
  try {
    call();
    return undefined;
  } catch (error) {
    expect(error).toMatchObject({ code: 'MINT_REFERRAL_CHANGED' });
    return (error as { mintReferral: MintReferralOutcome }).mintReferral;
  }
};

// Twenty-fourth review L-3 (CTO): the MINT stops before signing when its referral is not the one entered.
describe('a btc-10pct MINT referral the user did not enter', () => {
  it('passes without a code and without a referral, and stops once to show a referral paid as entered', () => {
    expect(changed(() => requireSeenMintReferral(summary(), draftReferral('0', null, null), null))).toBeUndefined();
    const entered = changed(() => requireSeenMintReferral(summary(), draftReferral('10000', '7', null), '7'));
    expect(entered).toMatchObject({ paid: true, entered: true, referrerPk: '7', referralSats: '10000',
      payoutScriptHex: '5120' + '22'.repeat(32) });
    expect(changed(() => requireSeenMintReferral(summary({ mintReferral: entered }),
      draftReferral('10000', '7', null), '7'))).toBeUndefined();
  });

  it('stops with the reason a code is not paid, until the user confirms that outcome', () => {
    for (const reason of ['UNKNOWN', 'INELIGIBLE', 'NO_PAYOUT_SCRIPT', 'SELF', 'BELOW_DUST']) {
      const outcome = changed(() => requireSeenMintReferral(summary(), draftReferral('0', null, reason), '7'));
      expect(outcome).toEqual({ paid: false, entered: false, referrerPk: null, referralSats: '0',
        payoutScriptHex: null, ignoredReason: reason });
      expect(changed(() => requireSeenMintReferral(summary({ mintReferral: outcome }),
        draftReferral('0', null, reason), '7'))).toBeUndefined();
    }
  });

  it('stops when a referrer the payer is bound to is paid instead, and when the seen outcome changed', () => {
    const bound = changed(() => requireSeenMintReferral(summary(), draftReferral('10000', '9', null), '7'));
    expect(bound).toMatchObject({ paid: true, entered: false, referrerPk: '9', referralSats: '10000' });
    expect(changed(() => requireSeenMintReferral(summary(), draftReferral('10000', '9', null), null))).toBeDefined();
    const seenUnpaid = mintReferralOutcome(draftReferral('0', null, 'INELIGIBLE'));
    expect(changed(() => requireSeenMintReferral(summary({ mintReferral: seenUnpaid }),
      draftReferral('0', null, 'NO_PAYOUT_SCRIPT'), '7'))).toMatchObject({ ignoredReason: 'NO_PAYOUT_SCRIPT' });
  });

  it('reaches the failure state, which the transaction flow turns back into the confirmation', () => {
    const outcome = mintReferralOutcome(draftReferral('0', null, 'SELF'));
    const error = Object.assign(coded('MINT_REFERRAL_CHANGED'), { mintReferral: outcome });
    expect(failedState(error)).toMatchObject({ status: 'failed', mintReferral: outcome,
      reason: { code: 'MINT_REFERRAL_CHANGED', messageKey: 'errors.mintReferralChanged' } });
  });

  it('is explained in the confirmation', () => {
    const t = (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key);
    const shown = (extra: Partial<TransactionSummary>) => texts(MintReferralNotice({ summary: summary(extra),
      locale: 'en', t, onWithoutReferral: () => undefined }));
    const unpaid = shown({ mintReferral: mintReferralOutcome(draftReferral('0', null, 'INELIGIBLE')) });
    expect(unpaid).toContain('mint.referralNotPaid.INELIGIBLE mint.referralNotPaidAllToProject');
    // Nothing is paid to a referrer, so there is no risk to state and nothing to choose.
    expect(unpaid).not.toContain('mint.referralRisk');
    expect(unpaid).not.toContain('mint.continueWithoutReferral');
    const boundOutcome = mintReferralOutcome(draftReferral('10000', '9', null), '7');
    const bound = shown({ mintReferral: boundOutcome, mintReferralCode: 'code' });
    expect(bound).toContain('mint.referralBoundOther ');
    expect(bound).toContain('10,000 sats');
    // Without a code the text does not speak of one the user entered.
    expect(shown({ mintReferral: boundOutcome })).toContain('mint.referralBound ');
    const entered = shown({ mintShares: 2, mintReferralCode: 'code',
      mintReferral: mintReferralOutcome(draftReferral('10000', '7', null), '7') });
    expect(entered).toContain('mint.referralPaid ');
    expect(entered).toContain('mint.referralRisk {"full":"20,000","reduced":"18,000"}');
    expect(entered).toContain('mint.continueWithoutReferral');
  });

  it('offers to mint without a referral when its facts stopped the MINT, and says so once chosen', () => {
    const t = (key: string) => key;
    const chosen = vi.fn();
    const stopped = MintReferralNotice({ summary: summary({ mintReferralStop: 'errors.mintReferralUnconfirmed' }),
      locale: 'en', t, onWithoutReferral: chosen });
    expect(texts(stopped)).toContain('errors.mintReferralUnconfirmed mint.referralStopChoice');
    clickOf(stopped)();
    expect(chosen).toHaveBeenCalledOnce();
    expect(texts(MintReferralNotice({ summary: summary({ mintWithoutReferral: true, mintReferralCode: 'code' }),
      locale: 'en', t }))).toBe('mint.withoutReferral');
    expect(MintReferralNotice({ summary: summary(), locale: 'en', t })).toBeNull();
  });

  // A MINT the referral facts stop goes back to the confirmation; the page does not drop the referral.
  it('marks the referral stops, and only those that sent nothing', () => {
    for (const code of ['MINT_REFERRAL_UNCONFIRMED', 'MINT_REFERRAL_FACTS_MISMATCH', 'MINT_REFERRAL_IN_FLIGHT',
      'MINT_REFERRAL_CHANGED_AFTER_SIGNING', 'MINT_CHANGE_IS_REFERRER_SCRIPT']) {
      const state = failedState(coded(code));
      expect(state).toMatchObject({ status: 'failed', mintReferralStop: true });
      expect((state as { reason: { messageKey: string } }).reason.messageKey).not.toBe('errors.transactionNotSent');
    }
    expect(failedState(coded('NODE_DISAGREEMENT'))).not.toHaveProperty('mintReferralStop');
    expect(failedState(markSent(coded('MINT_REFERRAL_UNCONFIRMED'), 'yes', 'a'.repeat(64))))
      .not.toHaveProperty('mintReferralStop');
  });
});

// The confirmation shows the MINT payment P; a btc-10pct MINT with a referral pays P - r to the treasury and r to the
// referrer, r being 10% of P as consensus computes it.
describe('the confirmed terms of a btc-10pct MINT with a referral', () => {
  const destinations = protocolDestinations(ACTIVE_NETWORK);
  const confirmed = summary({ outputs: [
    { destination: 'treasury', destinationKind: 'label', amount: 100_000n, purpose: 'mint' },
    { destination: 'vouchers', destinationKind: 'label', amount: 25_000n, purpose: 'vouchers' },
  ] });
  const draft = (referral: ReturnType<typeof draftReferral> | null, treasurySats: number, referralSats = 10_000,
    referralScript = '5120' + '22'.repeat(32)) => ({
    paymentChoices: { selectedTreasurySats: '100000' },
    mintReferral: referral,
    outputs: [{ sats: treasurySats, scriptHex: destinations.treasuryScriptHex },
      { sats: 25_000, scriptHex: destinations.voucherPayoutScriptHex },
      { sats: referralSats, scriptHex: referralScript }],
  });

  it('accept the treasury P - r and the referrer r', () => {
    expect(() => requireConfirmedMintTerms(confirmed, draft(draftReferral('10000', '7', null), 90_000))).not.toThrow();
    expect(() => requireConfirmedMintTerms(confirmed, draft(draftReferral('0', null, 'SELF'), 100_000, 1)))
      .not.toThrow();
  });

  it('refuse a split that is not 10%, a treasury paid in full beside it, or a referral to a protocol script', () => {
    const wrongShare = { ...draftReferral('10000', '7', null), referralPaidSats: '11000' };
    expect(() => requireConfirmedMintTerms(confirmed, draft(wrongShare, 89_000, 11_000)))
      .toThrow(expect.objectContaining({ code: 'MINT_TERMS_CHANGED' }));
    expect(() => requireConfirmedMintTerms(confirmed, draft(draftReferral('10000', '7', null), 100_000)))
      .toThrow(expect.objectContaining({ code: 'MINT_TERMS_CHANGED' }));
    const toTreasury = { ...draftReferral('10000', '7', null), referrerPayoutScriptHex: destinations.treasuryScriptHex };
    expect(() => requireConfirmedMintTerms(confirmed, draft(toTreasury, 90_000, 10_000,
      String(destinations.treasuryScriptHex)))).toThrow(expect.objectContaining({ code: 'MINT_TERMS_CHANGED' }));
  });
});

// Twenty-fifth review L-4: the confirmation of a MINT that pays a referral lists the treasury's P - r and the
// referrer's r at its payout address; the summary itself keeps P, the payment the built MINT is checked against.
describe('the payments a btc-10pct MINT confirmation lists', () => {
  const outputs = [
    { destination: 'treasury', destinationKind: 'label' as const, amount: 100_000n, purpose: 'Mint payment' },
    { destination: 'vouchers', destinationKind: 'label' as const, amount: 25_000n, purpose: 'Vouchers' },
  ];
  const script = '5120' + '22'.repeat(32);

  it('split the treasury payment when the referral is paid', () => {
    const paid = summary({ outputs, mintReferral: mintReferralOutcome({ ...draftReferral('10000', '7', null),
      referrerPayoutScriptHex: script }, '7') });
    expect(shownTransactionOutputs(paid, 'Referrer (10%)')).toEqual([
      { ...outputs[0], amount: 90_000n },
      { destination: payoutAddress(script), destinationKind: 'address', amount: 10_000n, purpose: 'Referrer (10%)' },
      outputs[1],
    ]);
    expect(payoutAddress(script)).toMatch(/^bcrt1p|^tb1p|^bc1p/u);
    expect(paid.outputs[0].amount).toBe(100_000n);
  });

  it('stay as they are without a paid referral', () => {
    const unpaid = summary({ outputs, mintReferral: mintReferralOutcome(draftReferral('0', null, 'SELF')) });
    expect(shownTransactionOutputs(unpaid, 'Referrer (10%)')).toBe(unpaid.outputs);
    expect(shownTransactionOutputs(summary({ outputs }), 'Referrer (10%)')).toBe(outputs);
  });
});
