import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ cursor: vi.fn(), notesScan: vi.fn(), nodes: 2 }));
vi.mock('../src/wallet/derived-wallet-state', () => ({ getActiveDerivedWallet: () => ({ ownerPk: '3' }) }));
vi.mock('../src/api/node-wallet-balance', () => ({ readNodeWalletCursor: mocks.cursor }));
vi.mock('../src/api/node-data-source', () => ({ getAgreeingNodesForWallet: async () => ({
  nodes: Array.from({ length: mocks.nodes }, (_, node) => ({
    client: { notesScan: (height: number, blocks: number) => mocks.notesScan(height, blocks, node) } })) }) }));

const { ACTIVE_NETWORK } = await import('../src/node/network');
const { addMintReferralRecord, changeMintReferralRecord, readMintReferralRecords } =
  await import('../src/wallet/mint-referral-records');
const { closeMintShortfall, readMintShortfalls } = await import('../src/wallet/mint-shortfalls');

const wallet = { network: ACTIVE_NETWORK, ownerPk: '3' };
const TXID = 'a'.repeat(64);
const FULL = '1000000000000';
const LESS = '900000000000';
const block = (referralPaidSats: string, allocatedAtomic: string, referralIgnoredReason: string | null) => ({
  blocks: [{ height: 120, mints: [{ txid: TXID, allocatedAtomic }],
    wire: { mints: [{ txid: TXID, referralPaidSats, referralIgnoredReason }] } }] });
const shortfall = { allocatedAtomic: LESS, expectedAtomic: FULL, reason: 'PAYOUT_OUTPUT_MISMATCH' };

// What a page leaves behind when it is closed while its MINT waits in the mempool: the record with the transaction id.
// Opened again, the page has no transaction status to say what the MINT bought, only this lookup.
describe('a MINT whose page was closed before it confirmed', () => {
  beforeEach(async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); } });
    mocks.nodes = 2;
    mocks.cursor.mockReset().mockResolvedValue({ entitlements: [{ txid: TXID, height: 120 }] });
    mocks.notesScan.mockReset().mockResolvedValue(block('0', LESS, 'PAYOUT_OUTPUT_MISMATCH'));
    const id = await addMintReferralRecord(wallet, { referrerPk: '7', expectedAtomic: FULL });
    await changeMintReferralRecord(wallet, id, { txid: TXID });
  });

  it('is found to have bought less when the page is opened again, and stays until the notice is closed', async () => {
    const [found, ...others] = await readMintShortfalls();
    expect(found).toMatchObject({ txid: TXID, shortfall });
    expect(others).toEqual([]);
    expect(mocks.notesScan).toHaveBeenCalledWith(120, 1, 0);
    // Known now: later pages show it from the record, without asking the nodes again.
    mocks.notesScan.mockClear();
    mocks.cursor.mockClear();
    expect(await readMintShortfalls()).toMatchObject([{ txid: TXID, shortfall }]);
    expect(mocks.cursor).not.toHaveBeenCalled();
    expect(mocks.notesScan).not.toHaveBeenCalled();
    await closeMintShortfall(found.id);
    expect(await readMintShortfalls()).toEqual([]);
    expect(await readMintReferralRecords(wallet)).toEqual([]);
  });

  it('says nothing and drops the record when it bought the full amount', async () => {
    mocks.notesScan.mockResolvedValue(block('10000', FULL, null));
    expect(await readMintShortfalls()).toEqual([]);
    expect(await readMintReferralRecords(wallet)).toEqual([]);
  });

  it('is asked about again while it is unconfirmed, the nodes do not answer or they differ', async () => {
    mocks.cursor.mockResolvedValueOnce({ entitlements: [] });
    expect(await readMintShortfalls()).toEqual([]);
    expect(mocks.notesScan).not.toHaveBeenCalled();
    mocks.notesScan.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
    expect(await readMintShortfalls()).toEqual([]);
    mocks.notesScan.mockResolvedValueOnce(block('10000', FULL, null));
    expect(await readMintShortfalls()).toEqual([]);
    expect(await readMintReferralRecords(wallet)).toHaveLength(1);
    expect(await readMintShortfalls()).toMatchObject([{ txid: TXID, shortfall }]);
  });
});
