import { describe, expect, it } from 'vitest';
import type { ApiNetworkStatus } from '../src/api';
import { translateMessage } from '../src/i18n';
import { ACTIVE_NETWORK } from '../src/node/network';
import {
  decryptValues, noiseLength, noiseText, splitDecryptSentence,
} from '../src/pages/home/home-decrypt';
import { homeFigures, type HomeFiguresInput } from '../src/pages/home/HomeFigures';
import type { Translator } from '../src/pages/page-types';

const t: Translator = (key, values = {}) => translateMessage('en', key, values);
const status = {
  marketPriceSatsPerZsat: 40,
  issuedAtomic: 1_890_000_000_000_000n,
  cumulativeBurnAtomic: 0n,
} as unknown as ApiNetworkStatus;
const input: HomeFiguresInput = {
  status,
  lastTrade: { kind: 'found', trade: { priceHundredths: 2_050n, height: 334_288, txid: 'ab' } } as unknown as
    HomeFiguresInput['lastTrade'],
  stakedNodeCount: 2,
  agreement: { checked: 2, total: 2 },
  height: 334_581,
  locale: 'en',
  t,
};

describe('home figures', () => {
  it('shows six figures from the nodes', () => {
    expect(homeFigures(input).map((figure) => [figure.label, figure.value, figure.unit, figure.note])).toEqual([
      ['Reference price', '40', 'sats/ZSAT', undefined],
      ['Last trade', '20.50', 'sats/ZSAT', 'Block 334,288'],
      ['Issued', '18,900,000', 'ZSAT', undefined],
      ['Burned', '0', 'ZSAT', undefined],
      ['Staked nodes', '2', undefined, '2 / 2 agree'],
      ['Bitcoin block height', '334,581', undefined, ACTIVE_NETWORK],
    ]);
    expect(homeFigures(input).filter((figure) => figure.accent).map((figure) => figure.id)).toEqual(['price']);
  });

  it('leaves a figure empty, not zero, when the nodes did not report it', () => {
    const figures = homeFigures({ ...input, status: null, lastTrade: { kind: 'reading' }, agreement: null, height: 0 });
    expect(figures.map((figure) => figure.value)).toEqual([null, null, null, null, '2', null]);
    expect(figures.find((figure) => figure.id === 'nodes')?.note).toBeUndefined();
  });

  it('leaves out the figures the node status does not carry, and keeps them while it is not read yet', () => {
    const bare = {
      marketPriceSatsPerZsat: 40, issuedAtomic: null, cumulativeBurnAtomic: undefined,
    } as unknown as ApiNetworkStatus;
    expect(homeFigures({ ...input, status: bare }).map((figure) => figure.id))
      .toEqual(['price', 'last-trade', 'nodes', 'block']);
    const issuedOnly = { ...bare, issuedAtomic: 5n } as unknown as ApiNetworkStatus;
    expect(homeFigures({ ...input, status: issuedOnly }).map((figure) => figure.id))
      .toEqual(['price', 'last-trade', 'issued', 'nodes', 'block']);
    expect(homeFigures({ ...input, status: null })).toHaveLength(6);
  });

  it('keeps the last trade\'s place while it is read, and leaves it out when there is none or the read failed', () => {
    const reading = homeFigures({ ...input, lastTrade: { kind: 'reading' } }).find((figure) => figure.id === 'last-trade');
    expect(reading).toMatchObject({ value: null, reading: true });
    for (const kind of ['none', 'failed'] as const) {
      expect(homeFigures({ ...input, lastTrade: { kind } }).map((figure) => figure.id))
        .toEqual(['price', 'issued', 'burned', 'nodes', 'block']);
    }
    expect(homeFigures(input).find((figure) => figure.id === 'last-trade')?.reading).toBe(false);
  });

  it('comes down to three figures when the status is bare and there is no last trade', () => {
    const bare = { marketPriceSatsPerZsat: 40, issuedAtomic: null, cumulativeBurnAtomic: null } as unknown as
      ApiNetworkStatus;
    expect(homeFigures({ ...input, status: bare, lastTrade: { kind: 'none' } }).map((figure) => figure.id))
      .toEqual(['price', 'nodes', 'block']);
  });

  it('says when the nodes disagree', () => {
    expect(homeFigures({ ...input, agreement: 'disagree' }).find((figure) => figure.id === 'nodes')?.note)
      .toBe('disagree');
  });
});

describe('hold to decrypt', () => {
  it('keeps the words of each locale around the three hidden fields', () => {
    for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi']) {
      const parts = splitDecryptSentence(translateMessage(locale, 'home.decryptSentence'));
      expect(parts.filter((part) => part.kind === 'field').map((part) => part.kind === 'field' && part.field).sort())
        .toEqual(['amount', 'recipient', 'sender']);
    }
    expect(splitDecryptSentence('{sender} sent {amount} to {recipient}.')).toEqual([
      { kind: 'field', field: 'sender' }, { kind: 'text', text: ' sent ' }, { kind: 'field', field: 'amount' },
      { kind: 'text', text: ' to ' }, { kind: 'field', field: 'recipient' }, { kind: 'text', text: '.' },
    ]);
  });

  it('uses a cut-short illustration address with the network prefix', () => {
    const values = decryptValues('en', 'You');
    expect(values.amount).toBe('1,250 ZSAT');
    expect(values.recipient).toMatch(/^[a-z]*zsat1q8f…m2k4$/);
    expect(values.recipient).toContain('…');
  });

  it('hides a short word behind at least four blocks', () => {
    expect(noiseLength('你')).toBe(4);
    expect(noiseLength('1,250 ZSAT')).toBe(10);
    expect(noiseText(6, () => 0)).toBe('▓▓▓▓▓▓');
  });

  it('labels the illustration in every locale', () => {
    for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi']) {
      expect(translateMessage(locale, 'home.decryptIllustration').length).toBeGreaterThan(0);
      expect(translateMessage(locale, 'home.decryptScreenReader'))
        .toMatch(new RegExp(`^${translateMessage(locale, 'home.decryptIllustration')}`, 'i'));
    }
  });
});
