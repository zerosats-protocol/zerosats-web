import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildMint, markMintKeyIndexSigning, releaseUnsignedMintKeyIndex, setWalletNetwork,
} from 'zerosats-validator/wallet-browser';
import { mintStartHeight } from '../src/node/network-params';
import { checkUnsignedMint } from '../src/wallet/mint-key-index';
import { failedState } from '../src/wallet/node-transactions';

// E2E regtest-nodes-btc (12-08) and the live 9ceebb6: a MINT that stopped before signing (the btc referral notice,
// MINT_TERMS_CHANGED) could not be built again on the same key index until a page reload ("mintKeyIndex 0 was already
// used"). With validator 97a1c6855 the real buildMint holds the index for its draft: the page gives it back when it
// stops before any signing request, and marks it used once it asks the wallet to sign (CTO 12-08).
const config = JSON.parse(readFileSync('node_modules/zerosats-validator/config.json', 'utf8'));
const walletScript = '5120' + '11'.repeat(32);
type Draft = { mintKeyIndex: number; mintKeyToken: string };

async function draftAt(mintKeyIndex: number): Promise<Draft> {
  const start = mintStartHeight() ?? 0;
  setWalletNetwork('regtest');
  return await buildMint({
    requestedShares: 1,
    fundingUtxos: [{ txid: 'a1'.repeat(32), index: 0, scriptHex: walletScript, amountSats: '900000000' }],
    carrierFundingUtxo: { txid: 'a2'.repeat(32), index: 0, scriptHex: walletScript, amountSats: '100000',
      confirmedHeight: 0 },
    carrierSigningPubKeyHex: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
    feeRateSatVb: 1, walletSeedHex: '00112233445566778899aabbccddeeff', mintKeyIndex,
    statusView: { ruleVersion: 2, upgrade: { status: 'CURRENT', quietPeriod: false }, height: start + 10, config,
      mint: { mintedShares: 0, mintStartHeight: start, closeHeight: null } },
  } as never) as Draft;
}

const failure = async (run: () => Promise<unknown>) => run().then(() => 'built',
  (error: { code?: string; message?: string }) => error.code ?? error.message ?? 'threw');

describe('the key index of a real MINT draft', () => {
  it('is built again after a stop before signing gives it back', async () => {
    const first = await draftAt(0);
    expect(await failure(() => draftAt(0))).toBe('MINT_KEY_INDEX_DRAFTED');
    releaseUnsignedMintKeyIndex(first);
    const again = await draftAt(0);
    expect(again.mintKeyIndex).toBe(0);
    expect(again.mintKeyToken).not.toBe(first.mintKeyToken);
    releaseUnsignedMintKeyIndex(again);
  }, 60_000);

  it('stays used once signing was asked for, even if the wallet then refused', async () => {
    const signing = await draftAt(1);
    markMintKeyIndexSigning(signing);
    expect(() => releaseUnsignedMintKeyIndex(signing)).toThrow(expect.objectContaining({
      code: 'MINT_KEY_INDEX_ALREADY_SIGNING' }));
    expect(await failure(() => draftAt(1))).toBe('MINT_KEY_INDEX_USED');
  }, 60_000);
});

// Twenty-fifth review L-2: a failed check throws its own error, also when giving the index back fails.
describe('a check that stops a MINT before signing', () => {
  const draft = { mintKeyIndex: 2, mintKeyToken: 't' } as never;
  const stop = Object.assign(new Error('changed'), { code: 'MINT_REFERRAL_CHANGED' });

  it('gives the index back and throws its own error', () => {
    const released: unknown[] = [];
    expect(() => checkUnsignedMint({ releaseUnsignedMintKeyIndex: (held) => { released.push(held); } }, draft,
      () => { throw stop; })).toThrow(stop);
    expect(released).toEqual([draft]);
  });

  it('throws its own error when giving the index back fails', () => {
    const release = () => { throw Object.assign(new Error('not held'), { code: 'MINT_KEY_INDEX_NOT_HELD' }); };
    expect(() => checkUnsignedMint({ releaseUnsignedMintKeyIndex: release }, draft, () => { throw stop; }))
      .toThrow(stop);
  });

  it('keeps the index when every check passes', () => {
    let released = false;
    checkUnsignedMint({ releaseUnsignedMintKeyIndex: () => { released = true; } }, draft, () => undefined);
    expect(released).toBe(false);
  });
});

// Twenty-fifth review L-3: a MINT refused for its key index tells the user to reload the page.
describe('a MINT refused for its key index', () => {
  it('is refused with MINT_KEY_INDEX_USED when the index was given to the wallet to sign', async () => {
    const signing = await draftAt(3);
    markMintKeyIndexSigning(signing);
    expect(await failure(() => draftAt(3))).toBe('MINT_KEY_INDEX_USED');
  }, 60_000);

  it('shows the reload message for every key index code', () => {
    for (const code of ['MINT_KEY_INDEX_USED', 'MINT_KEY_INDEX_DRAFTED', 'MINT_KEY_INDEX_NOT_HELD',
      'MINT_KEY_INDEX_ALREADY_SIGNING']) {
      expect(failedState(Object.assign(new Error(code), { code }))).toMatchObject({ status: 'failed',
        reason: { code, messageKey: 'errors.mintKeyIndexInUse' } });
    }
  });

  // Twenty-sixth review: a reload while a MINT waits for confirmation would reuse its index (M-2).
  it('says to wait for a mint still waiting for confirmation before reloading', async () => {
    const { getMessage, loadLocale } = await import('../src/i18n');
    const expected: Record<string, string[]> = {
      en: ['Nothing was sent', 'waiting for confirmation, wait until it confirms', 'otherwise reload the page'],
      'zh-CN': ['什么都没有发送', '如果你有一笔铸造还在等待确认，请等它确认后再刷新页面重试', '否则请刷新页面后再试'],
    };
    for (const [locale, parts] of Object.entries(expected)) {
      await loadLocale(locale as never);
      const message = getMessage(locale as never, 'errors.mintKeyIndexInUse');
      for (const part of parts) expect(message, locale).toContain(part);
    }
  });
});
