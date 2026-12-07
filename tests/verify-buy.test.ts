import { describe, expect, it, vi } from 'vitest';
import {
  buyValidationContextFromProof, protocolDestinations, provenLeavesToBuyView, verifyStateProof,
} from 'zerosats-validator/consensus/browser';
import {
  BUY_DATA_RETRY_LATER, BUY_DATA_UNVERIFIED, BUY_LOT_UNAVAILABLE, proveBuyInputs, signOnlyAfterVerification, verifyBuyOutputs,
  type AgreedTip, type BuyProofDeps, type BuySelection,
} from '../src/wallet/verify-buy';
import { REQUIRE_BUY_PROOF_DEPS, createBuyProofDeps } from '../src/wallet/verify-buy-deps';
import { getWalletErrorMessageKey } from '../src/wallet/error-message-key';
import { getMessage } from '../src/i18n';
import fixture from './fixtures/buy-proof/proofs.json';

// The proofs are produced by the validator's own node view (scripts/gen-buy-proof-fixture.mjs, validator
// 0960f2385): a real state root v2 with one staked node, two listings, a referrer and the payer's binding.
type Proof = typeof fixture.lot0;
const meta = fixture.meta;
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const TIP: AgreedTip = { height: meta.height, blockHash: meta.blockHash, stateRoot: meta.stateRoot };
const LOT0: BuySelection = { listingTxid: meta.listing, lotIndex: 0 };
const OTHER0: BuySelection = { listingTxid: meta.otherListing, lotIndex: 0 };
const proofFor = (selection: BuySelection): Proof => clone(selection.listingTxid === meta.listing ? fixture.lot0 : fixture.other0);

function makeDeps(overrides: Partial<BuyProofDeps> = {}): BuyProofDeps {
  return {
    nodeCount: 1,
    fetchBuyProof: async (args) => proofFor(args),
    verifyStateProof: verifyStateProof as BuyProofDeps['verifyStateProof'],
    agreedTip: async () => TIP,
    provenLeavesToBuyView: provenLeavesToBuyView as unknown as BuyProofDeps['provenLeavesToBuyView'],
    buyValidationContextFromProof: buyValidationContextFromProof as unknown as BuyProofDeps['buyValidationContextFromProof'],
    // The validator's BUY rules need a fully built BUY; here they are stubbed to accept (rejection is a separate case).
    validateMultiListingBuyPayment: () => ({ valid: true }),
    config: {},
    ...overrides,
  };
}

const walletView = { market: { open: true, listings: [] }, referrers: new Map(), referralBindings: new Map() };

const prove = (overrides: { selection?: BuySelection[]; deps?: BuyProofDeps | null; requireProofDeps?: boolean } = {}) =>
  proveBuyInputs({
    network: 'regtest', selection: overrides.selection ?? [LOT0], builtFrom: walletView,
    fetchLatestAgreedView: async () => walletView, payerScriptHex: meta.payerScriptHex,
    deps: overrides.deps === undefined ? makeDeps() : overrides.deps, requireProofDeps: overrides.requireProofDeps,
  });

const fails = (promise: Promise<unknown>, code = BUY_DATA_UNVERIFIED) => expect(promise).rejects.toMatchObject({ code });

describe('state proofs from the validator', () => {
  it('honest pass: the BUY inputs are rebuilt from the proven leaves only', async () => {
    const proven = await prove();
    const listings = (proven.statusView.market as { listings: Array<{ id: string; lots: Array<{ lotIndex: number }> }> }).listings;
    expect(listings.map((row) => [row.id, row.lots.map((lot) => lot.lotIndex)])).toEqual([[meta.listing, [0]]]);
    expect(proven.statusView.stateRoot).toBe(meta.stateRoot);
    expect((proven.statusView.referralBindings as Map<string, string>).size).toBe(1);
    expect([...(proven.statusView.referrers as Map<string, unknown>).keys()]).toEqual([meta.referrerPk]);
    expect(proven.proof).toMatchObject({ height: meta.height, blockHash: meta.blockHash });
  });

  it('multi-lot: proofs for two listings at one tip merge into one proven view', async () => {
    const proven = await prove({ selection: [LOT0, OTHER0] });
    const ids = (proven.statusView.market as { listings: Array<{ id: string }> }).listings.map((row) => row.id).sort();
    expect(ids).toEqual([meta.listing, meta.otherListing].sort());
  });

  it('keeps the agreed view\'s rule state and node agreement for the builder (rule version 2, W3)', async () => {
    const agreed = { ...walletView, ruleVersion: 2, upgrade: { status: 'CURRENT', quietPeriod: false },
      agreement: { askedNodes: 2, comparedNodes: 2, tradeable: true } };
    const proven = await proveBuyInputs({
      network: 'regtest', selection: [LOT0], builtFrom: agreed, fetchLatestAgreedView: async () => agreed,
      payerScriptHex: meta.payerScriptHex, deps: makeDeps(),
    });
    expect([proven.statusView.ruleVersion, proven.statusView.upgrade, proven.statusView.agreement])
      .toEqual([2, agreed.upgrade, agreed.agreement]);
    expect(proven.statusView.stateRoot).toBe(meta.stateRoot);
  });

  it('ignores nothing the node says outside the proven rows: wallet-only fields stay the wallet\'s', async () => {
    const proven = await prove();
    expect((proven.statusView.market as { open: boolean }).open).toBe(true);
  });

  it('tampered valueHex: the verifier rejects the leaf and the BUY stops', async () => {
    const response = proofFor(LOT0);
    const lot = response.items.find((item) => 'valueHex' in item && item.group === 'lots')!;
    (lot as { valueHex: string }).valueHex = (lot as { valueHex: string }).valueHex.replace(/.$/, (c) => (c === '0' ? '1' : '0'));
    await fails(prove({ deps: makeDeps({ fetchBuyProof: async () => response }) }));
  });

  it('bad sibling bitmap: the verifier rejects the path and the BUY stops', async () => {
    const response = proofFor(LOT0);
    const item = response.items[0] as { siblingBitmap: string };
    item.siblingBitmap = item.siblingBitmap.replace(/^../, (byte) => (byte === 'ff' ? '00' : 'ff'));
    await fails(prove({ deps: makeDeps({ fetchBuyProof: async () => response }) }));
  });

  it('wrong root: a proof whose stateRoot was changed fails, and a valid proof of another root is not the agreed one', async () => {
    const forged = proofFor(LOT0);
    forged.stateRoot = '9'.repeat(64);
    await fails(prove({ deps: makeDeps({ fetchBuyProof: async () => forged }) }));
    await fails(prove({ deps: makeDeps({ agreedTip: async () => ({ ...TIP, stateRoot: '9'.repeat(64) }) }) }));
  });

  it('a different block hash than the agreed tip stops the BUY, and so does a tip without a block hash', async () => {
    await fails(prove({ deps: makeDeps({ agreedTip: async () => ({ ...TIP, blockHash: 'cc'.repeat(32) }) }) }));
    await fails(prove({ deps: makeDeps({ agreedTip: async () => ({ ...TIP, blockHash: null }) }) }));
  });

  it('height mismatch: refetches once and passes when the second read agrees', async () => {
    let tips = 0;
    const deps = makeDeps({ agreedTip: async () => (tips++ === 0 ? { ...TIP, height: meta.height - 1 } : TIP) });
    await expect(prove({ deps })).resolves.toMatchObject({ proof: { height: meta.height } });
    expect(tips).toBe(2);
  });

  it('height mismatch that persists after the one refetch fails', async () => {
    const agreedTip = vi.fn(async () => ({ ...TIP, height: meta.height - 1 }));
    await fails(prove({ deps: makeDeps({ agreedTip }) }));
    expect(agreedTip).toHaveBeenCalledTimes(2);
  });

  it('missing proof: a response without the lot, the listing or the binding item stops the BUY', async () => {
    for (const drop of ['lot', 'listing', 'referral-bindings']) {
      const response = proofFor(LOT0);
      response.items = response.items.filter((item) => (drop === 'referral-bindings'
        ? item.group !== drop : !(item.group === 'lots' && (item as { keyHex: string }).keyHex !== undefined
          && matchesKey(item as { keyHex: string }, drop))));
      await fails(prove({ deps: makeDeps({ fetchBuyProof: async () => response }) }));
    }
  });

  it('answers of an unknown shape are rejected by the verifier', async () => {
    for (const bad of [null, 'text', {}, { ...proofFor(LOT0), items: 'nope' }, { ...proofFor(LOT0), version: 2 }]) {
      await fails(prove({ deps: makeDeps({ fetchBuyProof: async () => bad }) }));
    }
  });
});

// The listing leaf key is ["listing", txid]; the lot leaf key is ["lot", txid, index]. keyHex is canonical state bytes
// that contain the key's text, so the kind can be read from the hex of its first string.
function matchesKey(item: { keyHex: string }, kind: string): boolean {
  const text = Buffer.from(item.keyHex, 'hex').toString('latin1');
  return text.includes(kind === 'lot' ? 'lot' : 'listing');
}

describe('node errors', () => {
  const throwing = (code: string) => makeDeps({ fetchBuyProof: async () => { throw Object.assign(new Error(code), { code }); } });

  it('maps a busy, syncing or momentarily unavailable proof service to try again shortly', async () => {
    for (const code of ['NODE_SYNCING', 'STATE_PROOF_RATE_LIMITED', 'STATE_PROOF_UNAVAILABLE']) {
      await fails(prove({ deps: throwing(code) }), BUY_DATA_RETRY_LATER);
    }
  });

  it('stops the BUY for too large, unknown-group, bad-key and any other error, and for a missing endpoint', async () => {
    for (const code of ['STATE_PROOF_TOO_LARGE', 'STATE_PROOF_UNKNOWN_GROUP', 'STATE_PROOF_BAD_KEY', 'NOT_FOUND']) {
      await fails(prove({ deps: throwing(code) }));
    }
    await fails(prove({ deps: makeDeps({ fetchBuyProof: async () => { throw new Error('offline'); } }) }));
  });
});

describe('a verified proof that the lot is gone stops the BUY at once', () => {
  const gone = (response: Proof, tip: AgreedTip = TIP) => {
    const second = vi.fn(async () => proofFor(LOT0));
    const deps = {
      ...makeDeps({ agreedTip: async () => tip, fetchBuyProof: async () => response, nodeCount: 2 }),
    };
    return { deps, second };
  };

  it('an absent lot (non-membership proof): unavailable, with no other node asked', async () => {
    const asked = vi.fn();
    const deps = makeDeps({
      nodeCount: 2,
      fetchBuyProof: async (args) => { asked(args.nodeIndex); return clone(fixture.absentLot); },
    });
    await fails(prove({ selection: [{ listingTxid: meta.listing, lotIndex: 5 }], deps }), BUY_LOT_UNAVAILABLE);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('a sold lot (the leaf is in the state with status filled): unavailable, not unverified', async () => {
    const { deps } = gone(clone(fixture.filledLot), { ...TIP, stateRoot: meta.filledStateRoot });
    await fails(prove({ selection: [{ listingTxid: meta.listing, lotIndex: 1 }], deps }), BUY_LOT_UNAVAILABLE);
  });

  it('maps to the unavailable message, and the unverified message keeps its try-again-later ending', () => {
    expect(getMessage('en', getWalletErrorMessageKey(BUY_LOT_UNAVAILABLE)!))
      .toBe('This lot is no longer available. Your BTC has not moved.');
    expect(getMessage('en', getWalletErrorMessageKey(BUY_DATA_UNVERIFIED)!)).toContain('Please try again later.');
  });
});

describe('rate limits never skip the proof', () => {
  const limited = (extra: Record<string, unknown>) => makeDeps({
    fetchBuyProof: async () => { throw Object.assign(new Error('limited'), extra); },
  });

  it('a 429 or 503 without the node error body (a proxy page) asks to retry later', async () => {
    await fails(prove({ deps: limited({ code: 'INVALID_RESPONSE', status: 429 }) }), BUY_DATA_RETRY_LATER);
    await fails(prove({ deps: limited({ code: 'INVALID_RESPONSE', status: 503 }) }), BUY_DATA_RETRY_LATER);
  });

  const limitedNode = () => ({
    buyProof: async () => { throw Object.assign(new Error('limited'), { code: 'STATE_PROOF_RATE_LIMITED', status: 429 }); },
  });
  const nodeDeps = (clients: unknown[]): BuyProofDeps => ({
    ...makeDeps(), ...createBuyProofDeps(clients as never)!, agreedTip: async () => TIP,
  });

  it('asks the next node when one is rate limited, and uses its proof', async () => {
    const proven = await prove({ deps: nodeDeps([limitedNode(), { buyProof: async () => proofFor(LOT0) }]) });
    expect(proven.proof!.stateRoot).toBe(meta.stateRoot);
  });

  it('when every node is rate limited the BUY waits: it is not built from the unproven view', async () => {
    await fails(prove({ deps: nodeDeps([limitedNode(), limitedNode()]) }), BUY_DATA_RETRY_LATER);
  });
});

describe('a node whose proof is incomplete is skipped', () => {
  // A valid proof of the same state that leaves out the referrer record the payer's binding points to.
  const withoutReferrers = (selection: BuySelection) => {
    const response = proofFor(selection);
    response.items = response.items.filter((item) => item.group !== 'referrers');
    return response;
  };
  const nodeDeps = (clients: unknown[]): BuyProofDeps => ({
    ...makeDeps(), ...createBuyProofDeps(clients as never)!, agreedTip: async () => TIP,
  });

  it('tries the next node when BUY_PROOF_INCOMPLETE says this node left out a leaf, and uses only its proof', async () => {
    const first = vi.fn(async (_l: string, _i: number) => withoutReferrers(LOT0));
    const second = vi.fn(async (_l: string, _i: number) => proofFor(LOT0));
    const proven = await prove({ deps: nodeDeps([{ buyProof: first }, { buyProof: second }]) });
    expect([...(proven.statusView.referrers as Map<string, unknown>).keys()]).toEqual([meta.referrerPk]);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('blocks with the unverified message when every node is incomplete, and never uses unverified data', async () => {
    const incomplete = { buyProof: async () => withoutReferrers(LOT0) };
    await fails(prove({ deps: nodeDeps([incomplete, incomplete]) }));
  });

  it('blocks when one node is incomplete and the other is only busy: nothing proves the BUY', async () => {
    const busy = { buyProof: async () => { throw Object.assign(new Error('syncing'), { code: 'NODE_SYNCING' }); } };
    await fails(prove({ deps: nodeDeps([{ buyProof: async () => withoutReferrers(LOT0) }, busy]) }));
  });

  it('asks each node once for each lot: no refetch loop', async () => {
    const calls = vi.fn(async (listingTxid: string) => withoutReferrers(
      listingTxid === meta.listing ? LOT0 : OTHER0,
    ));
    await fails(prove({ selection: [LOT0, OTHER0], deps: nodeDeps([{ buyProof: calls }, { buyProof: calls }]) }));
    expect(calls).toHaveBeenCalledTimes(2 * 2);
  });
});

describe('proven rows replace the status view collections', () => {
  const stale = {
    market: { open: true, listings: [{ id: 'f'.repeat(64), lots: [{ lotIndex: 0, status: 'open' }] }] },
    referrers: new Map([['999', { payoutScriptHex: '00' }]]),
    referralBindings: new Map([['stale-binding', '999']]),
  };

  it('keeps nothing of the node view in listings, referrers or bindings', async () => {
    const proven = await proveBuyInputs({
      network: 'regtest', selection: [LOT0], builtFrom: stale, fetchLatestAgreedView: async () => stale,
      payerScriptHex: meta.payerScriptHex, deps: makeDeps(), requireProofDeps: true,
    });
    const listings = (proven.statusView.market as { listings: Array<{ id: string }> }).listings;
    expect(listings.map((row) => row.id)).toEqual([meta.listing]);
    expect([...(proven.statusView.referrers as Map<string, unknown>).keys()]).toEqual([meta.referrerPk]);
    expect((proven.statusView.referralBindings as Map<string, unknown>).has('stale-binding')).toBe(false);
  });
});

describe('an incomplete proof', () => {
  it('BUY_PROOF_INCOMPLETE from the validator is the stop message, at either stage', async () => {
    const incomplete = Object.assign(new Error('state proof does not cover the payer referral binding'), {
      code: 'BUY_PROOF_INCOMPLETE',
    });
    const deps = makeDeps({ provenLeavesToBuyView: () => { throw incomplete; } });
    await fails(prove({ deps }));
    const proven = await prove();
    const contextDeps = makeDeps({ buyValidationContextFromProof: () => { throw incomplete; } });
    await expect(verifyBuyOutputs(proven, { decodedPayload: {}, outputCheck: [] }, contextDeps, {
      lots: [LOT0], payerScriptHex: meta.payerScriptHex, requireProofDeps: true,
    })).rejects.toMatchObject({ code: BUY_DATA_UNVERIFIED });
    expect(getWalletErrorMessageKey('BUY_PROOF_INCOMPLETE')).toBe('errors.buyDataUnverified');
  });
});

describe('consensus check on the outputs, and signing', () => {
  const draft = { decodedPayload: { type: 'BUY' }, outputCheck: [] };
  const options = {
    lots: [LOT0], payerScriptHex: meta.payerScriptHex, referrerPk: meta.referrerPk, requireProofDeps: true,
  };

  it('stops when the validator rejects the outputs, and never calls sign', async () => {
    const deps = makeDeps({ validateMultiListingBuyPayment: () => ({ valid: false, reason: 'referrer payment short' }) });
    const proven = await prove({ deps });
    const sign = vi.fn(async () => 'signed');
    await expect(signOnlyAfterVerification(() => verifyBuyOutputs(proven, draft, deps, options), sign))
      .rejects.toMatchObject({ code: BUY_DATA_UNVERIFIED });
    expect(sign).not.toHaveBeenCalled();
  });

  it('hands the validator the proven listings and referral context, then signs once', async () => {
    const validate = vi.fn(() => ({ valid: true }));
    const deps = makeDeps({ validateMultiListingBuyPayment: validate });
    const proven = await prove({ deps });
    const order: string[] = [];
    await signOnlyAfterVerification(
      async () => { await verifyBuyOutputs(proven, draft, deps, options); order.push('verified'); },
      async () => { order.push('sign'); return 'signed'; },
    );
    expect(order).toEqual(['verified', 'sign']);
    const call = validate.mock.calls[0] as unknown as [{ listings: Map<string, unknown>; referralContext: { boundReferrerPk: string } }];
    expect([...call[0].listings.keys()]).toEqual([meta.listing]);
    expect(call[0].referralContext.boundReferrerPk).toBe(meta.referrerPk);
  });

  it('stops when the proof does not cover the payer binding or a referrer the BUY names', async () => {
    const deps = makeDeps();
    const proven = await prove({ deps });
    const withoutReferrers = { ...proven, proof: { ...proven.proof!, items: proven.proof!.items.filter((item) => item.group !== 'referrers') } };
    await expect(verifyBuyOutputs(withoutReferrers, draft, deps, options)).rejects.toMatchObject({ code: BUY_DATA_UNVERIFIED });
  });

  it('stops when the draft has no payload or outputs to check', async () => {
    const deps = makeDeps();
    const proven = await prove({ deps });
    await expect(verifyBuyOutputs(proven, {}, deps, options)).rejects.toMatchObject({ code: BUY_DATA_UNVERIFIED });
  });

  it('never calls sign when the proof stage fails', async () => {
    const sign = vi.fn(async () => 'signed');
    const deps = makeDeps({ verifyStateProof: () => ({ ok: false, code: 'STATE_PROOF_ROOT_MISMATCH' }) });
    await expect(signOnlyAfterVerification(async () => { await prove({ deps }); }, sign))
      .rejects.toMatchObject({ code: BUY_DATA_UNVERIFIED });
    expect(sign).not.toHaveBeenCalled();
  });
});

describe('fail closed when proof support is missing', () => {
  it('the integration flag is on and a wallet with no nodes gets no deps', () => {
    expect(REQUIRE_BUY_PROOF_DEPS).toBe(true);
    expect(createBuyProofDeps([])).toBeNull();
  });

  it('with the flag on, missing deps block the BUY at both stages and sign is never called', async () => {
    await fails(prove({ deps: null, requireProofDeps: true }));
    const sign = vi.fn(async () => 'signed');
    await expect(signOnlyAfterVerification(
      () => verifyBuyOutputs({ statusView: walletView, proof: null, view: null }, {}, null, {
        lots: [LOT0], payerScriptHex: meta.payerScriptHex, requireProofDeps: true,
      }), sign,
    )).rejects.toMatchObject({ code: BUY_DATA_UNVERIFIED });
    expect(sign).not.toHaveBeenCalled();
  });

  it('with the flag off and no deps only the local checks run (kept for tests and the off switch)', async () => {
    const listing = (assigned: string | null, script: string) => ({
      id: meta.listing, assignedStakeTxid: assigned, nodePayoutScriptHex: script, lots: [{ lotIndex: 0, status: 'open' }],
    });
    const stake = [{ stakeTxid: meta.stake, nodePayoutScriptHex: meta.nodeScriptHex }];
    const view = (rows: unknown[]) => ({ market: { listings: rows }, nodes: { stakes: stake } }) as Record<string, unknown>;
    const run = (built: Record<string, unknown>, latest: Record<string, unknown>) => proveBuyInputs({
      network: 'regtest', selection: [LOT0], builtFrom: built, fetchLatestAgreedView: async () => latest,
      payerScriptHex: meta.payerScriptHex, deps: null, requireProofDeps: false,
    });
    const good = view([listing(meta.stake, meta.nodeScriptHex)]);
    await expect(run(good, good)).resolves.toMatchObject({ proof: null });
    const noReferrer = protocolDestinations('regtest').noReferrerPayoutScriptHex as string;
    const none = view([listing(null, noReferrer)]);
    await expect(run(none, none)).resolves.toBeDefined();
    const wrong = view([listing(null, meta.nodeScriptHex)]);
    await expect(run(wrong, wrong)).rejects.toMatchObject({ code: BUY_DATA_UNVERIFIED });
    const filled = view([{ ...listing(meta.stake, meta.nodeScriptHex), lots: [{ lotIndex: 0, status: 'filled' }] }]);
    await expect(run(good, filled)).rejects.toMatchObject({ code: BUY_DATA_UNVERIFIED });
  });
});

describe('blocked-purchase messages', () => {
  it('maps both codes to localized messages that say no BTC moved', () => {
    expect(getMessage('en', getWalletErrorMessageKey(BUY_DATA_UNVERIFIED)!)).toBe(
      'The node data could not be verified, so this purchase was stopped. Your BTC has not moved. Please try again later.',
    );
    expect(getMessage('en', getWalletErrorMessageKey(BUY_DATA_RETRY_LATER)!)).toBe(
      'The node is busy or still syncing, so this purchase was not started. Your BTC has not moved. Please try again in a moment.',
    );
  });
});

// A1 (validator 4c4694322): a lot a rule upgrade expired is no longer for sale. The proof view refuses it with
// BUY_LOT_UPGRADE_EXPIRED unless the caller opts in, which this page never does; the code reaches the buyer as such.
describe('a lot a rule upgrade expired', () => {
  it('stops the BUY with BUY_LOT_UPGRADE_EXPIRED from the proof view, not as unverified data', async () => {
    const expired = Object.assign(new Error('proven lot is upgrade_expired'), { code: 'BUY_LOT_UPGRADE_EXPIRED' });
    await fails(prove({ deps: makeDeps({ provenLeavesToBuyView: () => { throw expired; } }) }),
      'BUY_LOT_UPGRADE_EXPIRED');
    expect(getMessage('en', getWalletErrorMessageKey('BUY_LOT_UPGRADE_EXPIRED')!)).toBe(
      'A selected lot was expired by the rule upgrade and is no longer for sale. Nothing was sent. Select lots again.');
  });

  it('is refused by the page\'s own checks of the rows it builds from', async () => {
    const { findBuyableLot } = await import('../src/wallet/verify-buy-shared');
    const listing = { id: meta.listing, lots: [{ lotIndex: 0, status: 'upgrade_expired' }, { lotIndex: 1,
      status: 'open' }] };
    expect(() => findBuyableLot(listing, 0)).toThrow(expect.objectContaining({ code: 'BUY_LOT_UPGRADE_EXPIRED' }));
    expect(findBuyableLot(listing, 1)).toMatchObject({ status: 'open' });
  });
});

// The node's /buy-proof answers with a proof, never with these codes. A node error body that carries one anyway is a
// claim without a proof: that node is passed over, another node's proof decides, and with no proof at all the BUY
// stops as unverified data, so one node cannot make a lot look sold or expired (Fable web-v3 review, low 1).
describe('a node that says the lot is gone without a proof', () => {
  const claims = (code: string, honestNode: boolean) => makeDeps({
    nodeCount: 2,
    fetchBuyProof: async (args) => {
      if (args.nodeIndex === 1 && honestNode) return proofFor(args);
      throw Object.assign(new Error(code), { code, status: 409 });
    },
  });

  it('is passed over for the next node, whose proof the BUY is built from', async () => {
    for (const code of [BUY_LOT_UNAVAILABLE, 'BUY_LOT_UPGRADE_EXPIRED']) {
      const proven = await prove({ deps: claims(code, true) });
      expect(proven.proof).toMatchObject({ height: meta.height, stateRoot: meta.stateRoot });
    }
  });

  it('stops the BUY as unverified when no node gives a proof', async () => {
    for (const code of [BUY_LOT_UNAVAILABLE, 'BUY_LOT_UPGRADE_EXPIRED']) {
      await fails(prove({ deps: claims(code, false) }));
    }
  });
});
