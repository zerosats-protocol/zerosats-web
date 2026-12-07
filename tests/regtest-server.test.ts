import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ATOMIC_PER_SHARE } from 'zerosats-validator/consensus/params';
import {
  buildRegtestArgs,
  createRegtestPlugin,
  isAllowedRegtestRequest,
  readReferralDemo,
  readReferralDemoOrNull,
  toPublicMarketSnapshot,
  toPublicRegtestStatus,
} from '../src/server/regtest-plugin';

const REFERRAL_FIXTURE = new URL('../node_modules/zerosats-validator/fixtures/m4-one-fifth-v26', import.meta.url).pathname;

describe('isolated regtest server policy', () => {
  it('registers its development-only middleware as a Vite serve plugin', () => {
    expect(createRegtestPlugin('regtest').apply).toBe('serve');
  });

  it('starts only an isolated loopback Core with peers disabled', () => {
    const args = buildRegtestArgs('/tmp/zsat-web-regtest', 18443);
    expect(args).toContain('-regtest');
    expect(args).toContain('-rpcbind=127.0.0.1');
    expect(args).toContain('-rpcallowip=127.0.0.1');
    expect(args).toContain('-listen=0');
    expect(args).toContain('-connect=0');
    expect(args).toContain('-dnsseed=0');
    expect(args).toContain('-discover=0');
    expect(args.some((arg) => /mainnet|testnet/.test(arg))).toBe(false);
  });

  it('rejects remote, mismatched-origin, and non-loopback API requests', () => {
    expect(isAllowedRegtestRequest({
      remoteAddress: '127.0.0.1',
      host: '127.0.0.1:4173',
      origin: 'http://127.0.0.1:4173',
    })).toBe(true);
    expect(isAllowedRegtestRequest({
      remoteAddress: '10.0.0.2',
      host: '127.0.0.1:4173',
      origin: 'http://127.0.0.1:4173',
    })).toBe(false);
    expect(isAllowedRegtestRequest({
      remoteAddress: '127.0.0.1',
      host: '127.0.0.1:4173',
      origin: 'https://example.org',
    })).toBe(false);
    expect(isAllowedRegtestRequest({
      remoteAddress: '127.0.0.1',
      host: 'example.org',
      origin: null,
    })).toBe(false);
  });

  it('exposes only an explicit public status DTO, never secret fields', () => {
    const status = toPublicRegtestStatus({
      connected: true,
      address: 'm-regtest-address',
      secondAddress: 'n-second-wallet',
      height: 106,
      mintStartHeight: 104,
      mintEndHeight: 106,
      pending: 2000,
      available: 0,
      spendSecret: 'must-not-leak', viewSecretHex: 'must-not-leak', rpcCookie: 'must-not-leak',
    });
    expect(status).toEqual({
      connected: true,
      address: 'm-regtest-address',
      secondAddress: 'n-second-wallet',
      height: 106,
      mintStartHeight: 104,
      mintEndHeight: 106,
      mintEnded: true,
      pending: 2000,
      available: 0,
    });
    expect(JSON.stringify(status)).not.toMatch(/must-not-leak/);
  });

  it('projects validator replay market data without exposing private listing material', async () => {
    const demo = await readReferralDemo(REFERRAL_FIXTURE);
    const snapshot = toPublicMarketSnapshot({
      stateRoot: demo.stateRoot,
      stateRoots: [{ height: 1043, blockHash: 'block-1043', stateRoot: demo.stateRoot }],
      marketPriceView: {
        height: 321,
        currentPrice: 120,
        nextEvaluationHeight: 324,
        timeoutPriceDropHeight: 360,
        priceDownTicksRemaining: 0,
        nextPriceDownAllowedHeight: 465,
        openLotAtomicByPrice: { '120': ATOMIC_PER_SHARE.toString() },
        burnBpsAtPrice: { '100': 1000 },
      },
      events: [{ type: 'LIST', txid: 'listing-1', height: 315, txIndex: 2, accepted: true }],
      state: {
        nodes: { marketOpenedAtHeight: 180 },
        listings: [{
          id: 'listing-1',
          sellerRefundPk: 'private',
          lots: [{
            lotIndex: 0,
            valueAtomic: ATOMIC_PER_SHARE.toString(),
            priceSats: '120000',
            unitPriceSats: 120,
            status: 'open',
            spendingTxid: null,
            anchorScriptHex: 'private-script',
          }],
        }],
      },
    });
    expect(snapshot).toMatchObject({
      available: true,
      height: 321,
      stateRoot: demo.stateRoot,
      currentPrice: 120,
      priceDownTicksRemaining: 0,
      nextPriceDownAllowedHeight: 465,
      marketOpenedAtHeight: 180,
      openLotAtomicByPrice: { '120': ATOMIC_PER_SHARE.toString() },
      listings: [{
        id: 'listing-1',
        height: 315,
        txIndex: 2,
        lots: [{ status: 'open', unitPriceSats: 120 }],
      }],
    });
    expect(JSON.stringify(snapshot)).not.toMatch(/private/);
  });

  it('reads the complete replay state from result.state and uses the validator v26 root', async () => {
    const demo = await readReferralDemo(REFERRAL_FIXTURE);
    const replayResult = {
      state: { noteTreeRoot: 'note-root-v2', marketPrice: { currentPrice: 120 }, listings: [] },
      stateRoot: demo.stateRoot,
      stateRoots: [{ height: 5043, blockHash: 'block-5043', stateRoot: demo.stateRoot }],
    };
    const snapshot = toPublicMarketSnapshot({
      ...replayResult,
      marketPriceView: { height: 5043, currentPrice: 120 },
      events: [],
    });

    expect(snapshot).toMatchObject({
      available: true,
      height: 5043,
      stateRoot: demo.stateRoot,
      currentPrice: 120,
    });
    expect(replayResult.state.marketPrice.currentPrice).toBe(120);
    expect(replayResult.stateRoot).toBe(demo.stateRoot);
    expect(replayResult.stateRoots[0].stateRoot).toBe(demo.stateRoot);
  });

  it('loads the v26 root and the referral example transactions from the validator fixture report', async () => {
    const demo = await readReferralDemo(REFERRAL_FIXTURE);
    const snapshot = toPublicMarketSnapshot({
      state: { nodes: {}, listings: [] },
      stateRoot: null,
      marketPriceView: { height: 0 },
      events: [],
    }, undefined, demo);

    expect(demo).toEqual({
      stateRoot: 'a425db863a09ce866136e3e5f9713c920318f259767cb155af6c3cdec83f4fc8',
      referrerMintTxid: '40a30b0cfdc6ae69b62b640bd61996de03cd5282a46c657476fe92bdbd656441',
      registrationClaimTxid: '64b74939efca549b3a0b482419b7706a513e213a897cd503d82e79cfca87aed3',
      referrerBuyTxid: '4dc34a6ad8f0b9b26479ee32502eaebea726d57554863b1ced00c918a8260a1b',
      referrerPayoutSats: '6000',
    });
    expect(snapshot).toMatchObject({ referralDemo: demo });
  });

  it('omits the referral example when its fixture reports are invalid', async () => {
    const tempDirectory = await mkdtemp(join(tmpdir(), 'zsat-invalid-referral-report-'));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await writeFile(join(tempDirectory, 'mini-chain-report.json'), '{"coverage":{}}');
      const demo = await readReferralDemoOrNull(tempDirectory);
      const snapshot = toPublicMarketSnapshot({
        state: { nodes: {}, listings: [] },
        marketPriceView: { height: 0 },
      }, undefined, demo);

      expect(demo).toBeNull();
      expect(snapshot).not.toHaveProperty('referralDemo');
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(
        'validator referral fixture report is invalid',
      ));
    } finally {
      errorLog.mockRestore();
      await rm(tempDirectory, { recursive: true, force: true });
    }
  });
});
