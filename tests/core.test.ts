import { afterEach, describe, expect, it, vi } from 'vitest';
import { wholeZsatToAtomic } from '../src/market/atomic-zsat';
import { deriveStage, getMarketOpeningProgress, getMarketOpeningStatus } from '../src/node/phase';
import { getMessage, loadLocale, resolveInitialLocale } from '../src/i18n';
import { buildDerivationMessage } from 'zerosats-validator/consensus/browser';
import { OkxAdapter, UnisatAdapter } from '../src/wallet/adapters';
import { getMockSnapshot, mockApi } from '../src/api/mock-api';
import { getMintProgress } from '../src/node/mint-progress';
import { SnapshotUpdateGuard } from '../src/node/snapshot-update-guard';
import en from '../src/i18n/en.json';
import zhCN from '../src/i18n/zh-CN.json';
import { ZSAT_PER_SHARE } from 'zerosats-validator/consensus/params';
import { mockSnapshots } from '../src/api/mock-snapshots';
import {
  completeDemoClaim,
  getClaimLedger,
  recordDemoMint,
  resetDemoLedger,
  setDemoAvailableBalance,
} from '../src/wallet/claim-ledger';
import { parseZsatAmount } from '../src/market/format-atomic-zsat';
import { getClaimBlocksRemaining, isClaimAvailable } from '../src/wallet/claim-availability';
import {
  ATOMIC_PER_ZSAT,
  ANCHOR_REFUND_SATS_PER_SHARE,
  MARKET_OPEN_FALLBACK_DELAY_BLOCKS,
  MIN_VALID_NODES_TO_OPEN,
  MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK,
  OPEN_WARMUP_BLOCKS,
} from 'zerosats-validator/consensus';

const expectedDerivationMessage = buildDerivationMessage({ network: 'regtest', purpose: 'spend-key-v1' });

describe('node phase', () => {
  it('stays in mint while any shares remain', () => {
    expect(deriveStage({ mintedShares: 999, totalShares: 1000, stakedNodeCount: MIN_VALID_NODES_TO_OPEN,
      mintStartHeight: 0, mintCloseHeight: 100, marketOpenHeight: 100, marketCandidateSinceHeight: 100, marketOpened: false, height: 1000 }))
      .toBe('mint');
  });
  it('waits for nodes and 144 blocks after mint sells out', () => {
    expect(deriveStage({ mintedShares: 1000, totalShares: 1000, stakedNodeCount: MIN_VALID_NODES_TO_OPEN - 1,
      mintStartHeight: 100, mintCloseHeight: 500, marketOpenHeight: 500, marketCandidateSinceHeight: 500, marketOpened: false, height: 900 }))
      .toBe('premarket');
    const gate = { mintedShares: 1000, totalShares: 1000, stakedNodeCount: MIN_VALID_NODES_TO_OPEN,
      mintStartHeight: 100, mintCloseHeight: 500, marketOpenHeight: 500, marketCandidateSinceHeight: 500, marketOpened: false };
    expect(deriveStage({ ...gate, height: 500 + OPEN_WARMUP_BLOCKS - 1 })).toBe('premarket');
    expect(deriveStage({ ...gate, height: 500 + OPEN_WARMUP_BLOCKS })).toBe('market');
  });
  it('uses the fallback threshold after its height and keeps an opened market open', () => {
    const fallbackHeight = 500 + MARKET_OPEN_FALLBACK_DELAY_BLOCKS;
    const base = { mintedShares: 1000, totalShares: 1000, stakedNodeCount: MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK,
      mintStartHeight: 100, mintCloseHeight: 500, marketOpenHeight: 500,
      marketCandidateSinceHeight: fallbackHeight, marketOpened: false };
    expect(deriveStage({ ...base, height: fallbackHeight + OPEN_WARMUP_BLOCKS - 1 })).toBe('premarket');
    expect(deriveStage({ ...base, height: fallbackHeight + OPEN_WARMUP_BLOCKS })).toBe('market');
    expect(deriveStage({ ...base, stakedNodeCount: 0, marketOpened: true,
      height: fallbackHeight + OPEN_WARMUP_BLOCKS + 1 }))
      .toBe('market');
    expect(getMarketOpeningProgress({ ...base, height: fallbackHeight })).toMatchObject({
      fallbackActive: true,
      nodeThreshold: MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK,
      elapsedWarmupBlocks: 0,
    });
  });
  it('uses the candidate height supplied by the snapshot after fallback activates', () => {
    const snapshot = {
      marketOpenHeight: 500,
      marketCandidateSinceHeight: 1_600,
      marketOpened: false,
      stakedNodeCount: MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK,
      mintCloseHeight: 500,
      height: 1_600,
    };

    expect(getMarketOpeningStatus(snapshot)).toMatchObject({
      requiredNodes: MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK,
      fallbackActive: true,
      fallbackHeight: 1_508,
      candidateSinceHeight: 1_600,
      opensAtHeight: 1_600 + OPEN_WARMUP_BLOCKS,
    });
  });
  it('ends minting at the block limit even with unsold shares', () => {
    const snapshot = { mintedShares: 72, totalShares: 100, stakedNodeCount: MIN_VALID_NODES_TO_OPEN,
      marketOpenHeight: 12_196, marketCandidateSinceHeight: 12_196, mintCloseHeight: 12_196, mintStartHeight: 100, marketOpened: false,
      height: 12_195 };
    expect(deriveStage(snapshot)).toBe('mint');
    expect(deriveStage({ ...snapshot, height: 12_196 })).toBe('premarket');
  });
  it('reports sellout and the 12,096-block countdown in progress form', () => {
    expect(getMintProgress({ mintedShares: 72, totalShares: 100, mintStartHeight: 840_000, height: 840_120 })).toEqual({ soldPercent: 72, elapsedBlocks: 120, remainingBlocks: 11_976, remainingDays: 84, timePercent: 1 });
  });

  it('serves updated mock snapshots when the stage is changed', async () => {
    const initial = await mockApi.reset();
    expect(initial).toMatchObject({ nodeCount: 12, observerNodeCount: 12, stakedNodeCount: 0,
      height: 840_120, feeRateSatPerVb: 2 });
    const updated = await mockApi.setStage('market');
    expect(updated.nodeCount).toBe(12 + MIN_VALID_NODES_TO_OPEN);
    expect(updated.height).toBe(840_344);
    expect(deriveStage(updated)).toBe('market');
  });

  it('does not let a late snapshot replace a newer selected stage', () => {
    const guard = new SnapshotUpdateGuard();
    const lateSnapshotRevision = guard.capture();
    let visibleSnapshot = mockSnapshots.mint;

    guard.invalidate();
    visibleSnapshot = mockSnapshots.premarket;
    if (guard.isCurrent(lateSnapshotRevision)) visibleSnapshot = mockSnapshots.market;

    expect(deriveStage(visibleSnapshot)).toBe('premarket');
  });
});

describe('claim availability', () => {
  it('allows claims in premarket when regtest exists but is not connected', () => {
    expect(isClaimAvailable('premarket', { connected: false, mintEnded: false })).toBe(true);
  });

  it('uses regtest mint status only while connected', () => {
    expect(isClaimAvailable('premarket', { connected: true, mintEnded: false })).toBe(false);
    expect(isClaimAvailable('mint', { connected: true, mintEnded: true })).toBe(true);
  });

  it('counts remaining blocks from the connected regtest window', () => {
    expect(getClaimBlocksRemaining(getMockSnapshot(), {
      connected: true,
      height: 104,
      mintEndHeight: 106,
    })).toBe(2);
  });
});

afterEach(async () => {
  await mockApi.reset();
  resetDemoLedger();
});

describe('localized copy', () => {
  it('provides matching complete key sets for English and Simplified Chinese', () => {
    const keys = (value: Record<string, unknown>, prefix = ''): string[] => Object.entries(value).flatMap(([key, nested]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return nested && typeof nested === 'object' && !Array.isArray(nested) ? keys(nested as Record<string, unknown>, path) : [path];
    });
    expect(keys(zhCN).sort()).toEqual(keys(en).filter((key) => !key.endsWith('_one')).sort());
  });
  it('uses a URL locale first, then the saved locale, then browser preference', () => {
    expect(resolveInitialLocale('/zh-CN/wallet', 'ja', ['vi-VN'])).toBe('zh-CN');
    expect(resolveInitialLocale('/', 'ja', ['vi-VN'])).toBe('ja');
    expect(resolveInitialLocale('/', null, ['vi-VN'])).toBe('vi');
  });
  it('falls back to the specific English copy when a locale key is missing', async () => {
    await loadLocale('ja');
    // Japanese has no singular forms, so the _one keys exist in English only.
    expect(getMessage('ja', 'mint.blocksRemaining_one')).toBe('{blocks} block remaining · about {time}');
  });
  it('uses a translated value when it exists', async () => {
    await loadLocale('zh-CN');
    expect(getMessage('zh-CN', 'nav.wallet')).toBe('钱包');
  });
});

describe('key derivation signing message', () => {
  it('uses the validator message without localization', () => {
    expect(expectedDerivationMessage).toBe('Zerosats - sign only on localhost\n'
      + 'This signature creates your ZSAT private keys. Any other website asking you to sign this text is phishing.\n'
      + 'network: regtest - key-v1');
  });
});

describe('Bitcoin wallet adapters', () => {
  it('wraps UniSat connect, sign and broadcast calls without changing the message', async () => {
    const calls: string[] = [];
    let signingOptions: { toSignInputs: unknown[]; autoFinalized: false } | undefined;
    const adapter = new UnisatAdapter({
      async requestAccounts() { return ['bcrt1q-unisat']; },
      async signMessage(message, type) { calls.push(`${type}:${message}`); return 'signature'; },
      async signPsbt(psbt, options) {
        signingOptions = options;
        return `${psbt}00`;
      },
      async pushPsbt(psbt) { return `tx:${psbt}`; },
    });
    expect(await adapter.connect()).toEqual({ address: 'bcrt1q-unisat' });
    expect(await adapter.signMessage?.(expectedDerivationMessage)).toBe('signature');
    // The extension takes and returns hex ("psbt\xff" → "psbt\xff\x00"); the adapter speaks base64.
    expect(await adapter.signPsbt?.('cHNidP8=', { toSignInputs: [{ index: 0, address: 'bc1owner' }] }))
      .toBe('cHNidP8A');
    expect(signingOptions).toEqual({
      toSignInputs: [{ index: 0, address: 'bc1owner' }],
      autoFinalized: false,
    });
    await expect(adapter.signPsbt?.('cHNidP8=', { toSignInputs: [] }))
      .rejects.toThrow('At least one wallet-owned PSBT input must be selected for signing.');
    expect(await adapter.broadcast?.('cHNidP8=')).toBe('tx:70736274ff');
    expect(calls).toEqual([`ecdsa:${expectedDerivationMessage}`]);
  });

  it('wraps OKX Bitcoin account and signing methods', async () => {
    let signingOptions: { toSignInputs: unknown[]; autoFinalized: false } | undefined;
    const adapter = new OkxAdapter({
      async connect() { return [{ address: 'bcrt1q-okx' }]; },
      async signMessage(_message, type) { return `okx-signature:${type}`; },
      async signPsbt(psbt, options) {
        signingOptions = options;
        return psbt;
      },
      async pushPsbt(psbt) { return `tx:${psbt}`; },
    });
    expect(await adapter.connect()).toEqual({ address: 'bcrt1q-okx' });
    expect(await adapter.signMessage?.(expectedDerivationMessage)).toBe('okx-signature:ecdsa');
    expect(await adapter.signPsbt?.('cHNidP8=', { toSignInputs: [{ index: 1, publicKey: '02owner' }] }))
      .toBe('cHNidP8=');
    expect(signingOptions).toEqual({
      toSignInputs: [{ index: 1, publicKey: '02owner' }],
      autoFinalized: false,
    });
    expect(await adapter.broadcast?.('cHNidP8=')).toBe('tx:70736274ff');
  });
});

describe('pending mint claim ledger', () => {
  it('records a mint as pending instead of available balance', () => {
    expect(recordDemoMint(1n)).toBe(ZSAT_PER_SHARE);
    expect(getClaimLedger()).toEqual({
      pending: ZSAT_PER_SHARE,
      available: 0n,
      records: [{ id: 'demo-claim-1', amountAtomic: wholeZsatToAtomic(ZSAT_PER_SHARE) }],
    });
  });

  it('caps each demo mint at 20 units and moves pending value only after claim', () => {
    expect(recordDemoMint(21n)).toBe(20n * ZSAT_PER_SHARE);
    expect(getClaimLedger()).toEqual({
      pending: 20n * ZSAT_PER_SHARE,
      available: 0n,
      records: [{ id: 'demo-claim-1', amountAtomic: wholeZsatToAtomic(20n * ZSAT_PER_SHARE) }],
    });
    expect(completeDemoClaim('mint')).toEqual({ claimed: 0n, pending: 20n * ZSAT_PER_SHARE, available: 0n });
    expect(completeDemoClaim('premarket')).toEqual({
      claimed: 20n * ZSAT_PER_SHARE,
      pending: 0n,
      available: 20n * ZSAT_PER_SHARE,
    });
    expect(getClaimLedger()).toEqual({ pending: 0n, available: 20n * ZSAT_PER_SHARE, records: [] });
  });

  it('parses whole ZSAT amounts without Number conversion', () => {
    expect(parseZsatAmount('12500')).toBe(12_500n);
    expect(parseZsatAmount('0')).toBeNull();
    expect(parseZsatAmount('1.5')).toBeNull();
    expect(parseZsatAmount('not-a-number')).toBeNull();
  });

  it('serves the same in-memory example balance through mockApi', async () => {
    setDemoAvailableBalance(1_000n);
    await expect(mockApi.getBalance()).resolves.toEqual({
      availableZsat: 1_000n,
      pendingZsat: 0n,
      voucherCount: 0n,
    });
  });

  it('debits one privacy voucher when a full-privacy demo transfer confirms', async () => {
    vi.stubGlobal('window', {
      setTimeout(callback: () => void) {
        callback();
        return 1;
      },
    });
    try {
      setDemoAvailableBalance(1_000n);
      const mint = mockApi.mint({
        kind: 'mint',
        outputs: [{
          destination: 'demo', destinationKind: 'label' as const, amount: 1n, unit: 'sats', purpose: 'demo',
        }],
        networkFeeSats: 1n,
        burnSats: 0n,
      });
      const mintStates: string[] = [];
      for await (const state of mint) mintStates.push(state.status);
      expect(mintStates).toEqual(['signed', 'mempool', 'confirmed']);
      expect(await mockApi.getVoucherCount()).toBe(5n);

      const transfer = mockApi.transfer({
        kind: 'transfer',
        outputs: [{
          destination: 'demo', destinationKind: 'address' as const, amount: wholeZsatToAtomic(250n),
          unit: 'ZSAT', purpose: 'demo',
        }],
        networkFeeSats: null,
        burnSats: 0n,
        networkFeePayer: 'node',
        voucherDebitCount: 1n,
      });
      const transferStates: string[] = [];
      for await (const state of transfer) transferStates.push(state.status);
      expect(transferStates).toEqual(['signed', 'mempool', 'confirmed']);
      expect(await mockApi.getVoucherCount()).toBe(4n);
      expect(getClaimLedger().available).toBe(750n);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('locks listed ZSAT and credits the exact lot amount to the buyer on purchase', async () => {
    vi.stubGlobal('window', immediateMockWindow());
    try {
      setDemoAvailableBalance(1_000n);
      const listingStates: string[] = [];
      for await (const state of mockApi.list(createMockListingSummary())) {
        listingStates.push(state.status);
      }
      expect(listingStates).toEqual(['signed', 'mempool', 'confirmed']);
      expect(getClaimLedger().available).toBe(0n);

      const [lot] = (await mockApi.getMarketLadder()).lots;
      const beforeBuy = getClaimLedger().available;
      const buyStates: string[] = [];
      for await (const state of mockApi.buy({
        kind: 'buy',
        outputs: [],
        networkFeeSats: 1n,
        burnSats: 0n,
        marketLotIds: [`${lot.listingId}:${lot.lotIndex}`],
      })) {
        buyStates.push(state.status);
      }

      expect(buyStates).toEqual(['signed', 'mempool', 'confirmed']);
      expect(getClaimLedger().available - beforeBuy).toBe(1_000n);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects an unfunded listing with a specific reason before signing', async () => {
    setDemoAvailableBalance(999n);
    const firstState = await mockApi.list(createMockListingSummary()).next();
    expect(firstState.value).toEqual({
      status: 'failed',
      reason: {
        code: 'MOCK_INSUFFICIENT_ZSAT_FOR_LISTING',
        messageKey: 'market.insufficientListBalance',
      },
    });
    expect(getClaimLedger().available).toBe(999n);
  });

  it('returns locked ZSAT to available balance after cancelling a listing', async () => {
    vi.stubGlobal('window', immediateMockWindow());
    try {
      setDemoAvailableBalance(1_000n);
      for await (const _state of mockApi.list(createMockListingSummary())) {
        // Consume the mock transaction until it confirms the lock.
      }
      const [listing] = await mockApi.getMyListings();
      expect(getClaimLedger().available).toBe(0n);
      for await (const _state of mockApi.cancel({
        kind: 'cancel',
        outputs: [{
          destination: 'anchor refund',
          destinationKind: 'label' as const,
          amount: ANCHOR_REFUND_SATS_PER_SHARE,
          unit: 'sats',
          purpose: 'anchor refund',
        }],
        networkFeeSats: 1n,
        burnSats: 0n,
        marketCancelLots: [{ listingTxid: listing.id, lotIndex: 0 }],
      })) {
        // Consume the mock transaction until it confirms the refund.
      }
      expect(getClaimLedger().available).toBe(1_000n);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

function createMockListingSummary() {
  const amountZsat = 1_000n;
  const amountAtomic = wholeZsatToAtomic(amountZsat);
  return {
    kind: 'list' as const,
    outputs: [
      {
        destination: 'mock listing',
        destinationKind: 'label' as const,
        amount: amountAtomic,
        unit: 'ZSAT' as const,
        purpose: 'mock listing',
      },
      {
        destination: 'anchor refund',
        destinationKind: 'label' as const,
        amount: ANCHOR_REFUND_SATS_PER_SHARE,
        unit: 'sats' as const,
        purpose: 'anchor refund',
      },
    ],
    networkFeeSats: 1n,
    burnSats: 0n,
    marketPriceSatsPerZsat: 120n,
    marketAmountAtomic: amountAtomic,
    marketParts: 1,
    marketLotsAtomic: [amountAtomic],
  };
}

function immediateMockWindow() {
  return {
    setTimeout(callback: () => void) {
      callback();
      return 1;
    },
  };
}
