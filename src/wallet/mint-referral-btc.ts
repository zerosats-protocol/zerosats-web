// "btc-10pct" MINT referral (validator 5dad9c4d3, DESIGN-MINT-REFERRAL-BTC-20261207): the MINT pays 10% of its
// payment to the referrer's registered payout script. The builder pays it only from referral facts the nodes agree on
// (readAgreedMintReferral), and this page signs no MINT whose referral the user did not see (twenty-fourth review).
import { decodeReferralCode } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import type { NodeEndpoint } from '../api/node-client';
import { getAgreeingNodesForWallet } from '../api/node-data-source';
import type { MintReferralOutcome, TransactionSummary } from '../api/types';
import { isBtcReferralMode, mintReferralModeOf } from '../mint/referral-mode';
import { codedError } from './node-transaction-shared';
import { secondNodeRequired } from './second-node-rule';
import { loadWalletBrowser, type WalletBrowser } from './wallet-browser-loader';

export type ConfirmedMintReferral = Awaited<ReturnType<WalletBrowser['readAgreedMintReferral']>>;
type ReadAgreedMintReferral = WalletBrowser['readAgreedMintReferral'];

// L-2: a node one block behind the others, or a referral registered in the newest block, makes the nodes' answers
// differ for a moment. The read is tried again after these waits before the MINT is refused.
export const MINT_REFERRAL_RETRY_DELAYS_MS: readonly number[] = [2_000, 4_000, 8_000];
const PASSING_DISAGREEMENTS = new Set(['NODE_STATE_ROOT_MISMATCH', 'MINT_REFERRAL_FACTS_MISMATCH',
  'MINT_REFERRAL_UNCONFIRMED']);

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

// L-1: at least minimumNodes nodes must agree (two in a build with several nodes, as for a BUY); one node alone could
// name its own script as the referrer's and take the referrer's 10%. Twenty-fifth review L-6: each read asks the nodes
// that agree at that moment (endpoints), and with fewer of them than minimumNodes the MINT is refused at once, since
// no read could then be confirmed.
export async function readConfirmedMintReferral(options: {
  endpoints: () => Promise<readonly NodeEndpoint[]>;
  payerScriptHex: string;
  referrerPk: string | null;
  minimumNodes: number;
  read?: ReadAgreedMintReferral;
  wait?: (ms: number) => Promise<void>;
}): Promise<ConfirmedMintReferral> {
  const read = options.read ?? (await loadWalletBrowser()).readAgreedMintReferral;
  const wait = options.wait ?? sleep;
  for (let attempt = 0; ; attempt += 1) {
    const endpoints = await options.endpoints();
    if (endpoints.length < options.minimumNodes) {
      throw codedError('MINT_REFERRAL_UNCONFIRMED', `${endpoints.length} node(s) to confirm the MINT referral`);
    }
    try {
      const confirmed = await read({
        endpoints: [...endpoints],
        payerScriptHex: options.payerScriptHex,
        referrerPk: options.referrerPk,
        // A plain function: a browser's fetch throws "Illegal invocation" when called as a method of another object.
        fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init),
      });
      if (!confirmed.tradeable || confirmed.agreedNodes < options.minimumNodes) {
        throw codedError('MINT_REFERRAL_UNCONFIRMED', 'too few nodes confirmed the MINT referral');
      }
      return confirmed;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (typeof code !== 'string' || !PASSING_DISAGREEMENTS.has(code)
        || attempt >= MINT_REFERRAL_RETRY_DELAYS_MS.length) throw error;
      await wait(MINT_REFERRAL_RETRY_DELAYS_MS[attempt]);
    }
  }
}

// The referrer key a referral code names, or null without a code.
export function referralCodeOwnerPk(code: string | undefined, network: ZsatNetwork): string | null {
  return code ? String(decodeReferralCode(code, network).ownerPk) : null;
}

type DraftMintReferral = {
  referralSats?: unknown; referralPaidSats?: unknown; referrerPk?: unknown; referrerPayoutScriptHex?: unknown;
  ignoredReason?: unknown;
};

export function mintReferralOutcome(draft: DraftMintReferral | null | undefined,
  requestedReferrerPk: string | null = null): MintReferralOutcome {
  const paid = typeof draft?.referralPaidSats === 'string' && draft.referralPaidSats !== '0';
  const referrerPk = paid ? String(draft?.referrerPk) : null;
  return {
    paid,
    entered: paid && referrerPk === requestedReferrerPk,
    referrerPk,
    referralSats: paid ? String(draft?.referralPaidSats) : '0',
    payoutScriptHex: paid && typeof draft?.referrerPayoutScriptHex === 'string' ? draft.referrerPayoutScriptHex : null,
    ignoredReason: typeof draft?.ignoredReason === 'string' ? draft.ignoredReason : null,
  };
}

const sameOutcome = (left: MintReferralOutcome, right: MintReferralOutcome) => left.paid === right.paid
  && left.entered === right.entered && left.referrerPk === right.referrerPk && left.referralSats === right.referralSats
  && left.payoutScriptHex === right.payoutScriptHex && left.ignoredReason === right.ignoredReason;

// L-3 (CTO): when the wallet does not pay the referral the user entered (an unknown code, a referrer not yet eligible
// or without a payout script, a self-referral, or 10% below 546 sats), or pays one the user did not enter (the payer
// address is bound to another referrer), the MINT stops before signing with what the builder found. The user sees it
// in the confirmation and confirms again (summary.mintReferral), or cancels. A MINT that pays a referral stops too
// until the confirmation has shown the referrer's address and the 10% (design section 4); only a MINT without a code
// and without a referral goes on at once.
export function requireSeenMintReferral(summary: TransactionSummary, draft: DraftMintReferral | null | undefined,
  requestedReferrerPk: string | null): void {
  const outcome = mintReferralOutcome(draft, requestedReferrerPk);
  const nothingToShow = requestedReferrerPk === null && !outcome.paid && outcome.ignoredReason === null;
  if (nothingToShow || (summary.mintReferral !== undefined && sameOutcome(summary.mintReferral, outcome))) return;
  throw Object.assign(codedError('MINT_REFERRAL_CHANGED', 'the MINT referral differs from the confirmation'),
    { mintReferral: outcome });
}

// What a MINT passes the builder about its referral: under "btc-10pct" the agreed facts for its payer (the carrier
// funding script, read only on that path) and the referral code entered; under the original rule nothing.
// requireUnchanged: read the facts again once the wallet has signed. The wallet's window can stay open for long, and a
// referral that no longer holds when the MINT confirms costs the buyer about 10% of the ZSAT.
export async function mintReferralInput(summary: TransactionSummary, statusView: Record<string, unknown>,
  payerScriptHex: () => string, network: ZsatNetwork) {
  const mode = mintReferralModeOf(statusView.mint, network);
  if (mode === null) throw codedError('MINT_REFERRAL_MODE_MISMATCH', 'the nodes run a MINT rule this network does not');
  // The user's own choice (the button in the confirmation): the builder then reads no referral facts at all.
  if (summary.mintWithoutReferral) {
    return { btc: isBtcReferralMode(mode), requestedReferrerPk: null, options: { withoutReferral: true },
      requireUnchanged: async () => undefined };
  }
  const requestedReferrerPk = referralCodeOwnerPk(summary.mintReferralCode, network);
  if (!isBtcReferralMode(mode)) {
    return { btc: false, requestedReferrerPk, options: {}, requireUnchanged: async () => undefined };
  }
  const payer = payerScriptHex();
  const read = () => readConfirmedMintReferral({
    endpoints: async () => {
      const nodeSet = await getAgreeingNodesForWallet();
      if (nodeSet.writesPaused) throw codedError('NODE_DISAGREEMENT', 'nodes disagree on the chain state');
      return nodeSet.nodes.map((node) => ({ stakeId: node.url, apiUrl: node.url, lastDigestHeight: node.height }));
    },
    payerScriptHex: payer,
    referrerPk: requestedReferrerPk,
    // Only a regtest build with a single node may take one node's word.
    minimumNodes: network === 'regtest' && !secondNodeRequired() ? 1 : 2,
  });
  const confirmedMintReferral = await read();
  const requireUnchanged = async () => {
    if ((await read()).facts === confirmedMintReferral.facts) return;
    throw codedError('MINT_REFERRAL_CHANGED_AFTER_SIGNING', 'the referrer facts changed while the wallet was signing');
  };
  return { btc: true, requestedReferrerPk, options: { confirmedMintReferral }, requireUnchanged };
}

// A MINT these stop goes back to its confirmation, with the reason in it. Nothing was
// sent; the user may try again, or choose to mint without a referral. The page never drops the code for them.
const REFERRAL_STOP_CODES: ReadonlySet<string> = new Set(['MINT_REFERRAL_UNCONFIRMED', 'MINT_REFERRAL_FACTS_MISMATCH',
  'MINT_REFERRAL_MISMATCH', 'MINT_REFERRAL_IN_FLIGHT', 'MINT_REFERRAL_CHANGED_AFTER_SIGNING',
  'MINT_CHANGE_IS_REFERRER_SCRIPT']);
export const isMintReferralStop = (error: unknown): boolean => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && REFERRAL_STOP_CODES.has(code);
};
