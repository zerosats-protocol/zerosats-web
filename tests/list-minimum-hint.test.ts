// Project decision: the minimum lot price stays 100,000 sats. One 9,000 ZSAT share is worth that only from
// 12 sats/ZSAT, and the website's smallest standard lot can be larger still, so the listing form says up front when
// the balance cannot make one lot, and docs 8.7 states the boundary.
import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  GENESIS_RULE_VERSION, MIN_LOT_PRICE_SATS, ZSAT_PER_SHARE, minLotPriceSatsForRuleVersion,
} from 'zerosats-validator/consensus/params';
import { ATOMIC_PER_ZSAT, lotAmountSats } from 'zerosats-validator/price-ticks';
import {
  balanceBelowSmallestLot,
  minimumStandardLotZsat,
  splitIntoStandardLots,
} from '../src/market/list-lot-limits';
import { isTick } from '../src/market/quotes';
import { MarketListPanel } from '../src/pages/MarketListPanel';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { DOCUMENT_CONSTANTS } from '../src/validator/pending-exports';
import { renderDocumentMarkdown } from '../src/docs/markdown-documents';

const ONE_SHARE_ATOMIC = ZSAT_PER_SHARE * ATOMIC_PER_ZSAT;
// The minimum lot price of the genesis rule version, the one the nodes report today (100,000 sats).
const GENESIS_MIN_LOT_SATS = minLotPriceSatsForRuleVersion(GENESIS_RULE_VERSION);

type Props = Parameters<typeof MarketListPanel>[0];
type Calls = Array<{ key: string; values: Record<string, unknown> | undefined }>;

function panel(overrides: Partial<Props>, calls: Calls): VNode {
  const t = (key: string, values?: Record<string, unknown>) => {
    calls.push({ key, values });
    return key;
  };
  return MarketListPanel({
    className: '', t, priceSatsPerZsat: 11, amount: '', minimumLotZsat: 10_000n,
    listingMinimum: { minimumLotSats: GENESIS_MIN_LOT_SATS },
    listingSplit: { lotsZsat: [], listedZsat: 0n, remainderZsat: 0n }, anchorSats: 0n, marketOpen: true,
    validAmount: false, marketSubmitAvailable: true, balanceLoaded: true, availableZsat: 9_000n,
    balanceShortfall: 0n, burnAmountAtomic: null, currentPrice: 11, lotGrossPricesSats: [], privacy: 'semi',
    privacyPreference: 'auto', voucherCount: 0n, fullPrivacyVoucherCount: null,
    onAmountChange: () => {}, onPrivacyChange: () => {}, onBuyVouchers: () => {}, onSubmit: () => {},
    maxListLots: 20, snapshot: mockSnapshots.market, locale: 'en', simulationEnabled: true,
    ...overrides,
  } as Props) as VNode;
}

function findById(node: unknown, id: string): VNode | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findById(child, id);
      if (found) return found;
    }
    return null;
  }
  const vnode = node as VNode<{ id?: string; children?: unknown }>;
  if (vnode.props?.id === id) return vnode;
  return findById(vnode.props?.children, id);
}

describe('one share against the minimum lot price', () => {
  it('9,000 ZSAT is 99,000 sats at 11 sats/ZSAT and 108,000 sats at 12, so 12 is the lowest listing price', () => {
    expect(ZSAT_PER_SHARE).toBe(9_000n);
    expect(MIN_LOT_PRICE_SATS).toBe(100_000n);
    expect(isTick(11)).toBe(true);
    expect(isTick(12)).toBe(true);
    expect(lotAmountSats(11, ONE_SHARE_ATOMIC)).toBe(99_000n);
    expect(lotAmountSats(12, ONE_SHARE_ATOMIC)).toBe(108_000n);
    expect(DOCUMENT_CONSTANTS.ONE_SHARE_MIN_LIST_PRICE_SATS_PER_ZSAT).toBe(12n);
  });

  it('the smallest standard lot is 10,000 ZSAT from 11 to 19 sats/ZSAT and 5,000 ZSAT at 20', () => {
    expect(minimumStandardLotZsat(11, GENESIS_MIN_LOT_SATS)).toBe(10_000n);
    expect(minimumStandardLotZsat(12, GENESIS_MIN_LOT_SATS)).toBe(10_000n);
    expect(minimumStandardLotZsat(19, GENESIS_MIN_LOT_SATS)).toBe(10_000n);
    expect(minimumStandardLotZsat(20, GENESIS_MIN_LOT_SATS)).toBe(5_000n);
  });

  it('one share makes no standard lot below 20 sats/ZSAT and one 5,000 ZSAT lot at 20', () => {
    expect(splitIntoStandardLots(9_000n, minimumStandardLotZsat(12, GENESIS_MIN_LOT_SATS))).toEqual({
      lotsZsat: [], listedZsat: 0n, remainderZsat: 9_000n,
    });
    expect(splitIntoStandardLots(9_000n, minimumStandardLotZsat(20, GENESIS_MIN_LOT_SATS))).toEqual({
      lotsZsat: [5_000n], listedZsat: 5_000n, remainderZsat: 4_000n,
    });
  });

  it('the balance is below the smallest lot only once it is known and less than that lot', () => {
    expect(balanceBelowSmallestLot(9_000n, 10_000n)).toBe(true);
    expect(balanceBelowSmallestLot(9_999n, 10_000n)).toBe(true);
    expect(balanceBelowSmallestLot(10_000n, 10_000n)).toBe(false);
    expect(balanceBelowSmallestLot(null, 10_000n)).toBe(false);
    // While the nodes' rule version is unknown there is no smallest lot to compare with.
    expect(balanceBelowSmallestLot(9_000n, null)).toBe(false);
  });
});

describe('listing form hint when the balance cannot make one lot', () => {
  it('names the balance, the smallest lot and the lot minimum before anything is typed', () => {
    const calls: Calls = [];
    const hint = findById(panel({}, calls), 'market-balance-below-lot');
    expect(hint?.props).toMatchObject({ role: 'status', children: 'market.standardLots.balanceBelowLot' });
    expect(calls.find((call) => call.key === 'market.standardLots.balanceBelowLot')?.values).toEqual({
      balance: '9,000', amount: '10,000', minimumSats: '100,000',
    });
  });

  it('is not shown when the balance makes a lot or has not loaded', () => {
    expect(findById(panel({ availableZsat: 10_000n }, []), 'market-balance-below-lot')).toBeNull();
    expect(findById(panel({ availableZsat: null, balanceLoaded: false }, []), 'market-balance-below-lot')).toBeNull();
  });

  it('is not shown while the nodes\' rule version is unknown; that reason is shown instead', () => {
    const unknown = panel({ minimumLotZsat: null, listingMinimum: { reasonCode: 'RULE_VERSION_UNAVAILABLE' } }, []);
    expect(findById(unknown, 'market-balance-below-lot')).toBeNull();
    expect(findById(unknown, 'market-rule-version-unavailable')).not.toBeNull();
  });

  it('has the same placeholders in all six languages', async () => {
    for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi']) {
      const messages = JSON.parse(await readFile(resolve(process.cwd(), `src/i18n/${locale}.json`), 'utf8'));
      const text: string = messages.market.standardLots.balanceBelowLot;
      expect([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort(), locale)
        .toEqual(['amount', 'balance', 'minimumSats']);
    }
  });
});

describe('docs 8.7 minimum lot', () => {
  it('states the one-share boundary in every language with the derived constants', async () => {
    for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as const) {
      const markdown = await readFile(resolve(process.cwd(), `content/docs/${locale}/08-risks.md`), 'utf8');
      const line = markdown.split('\n').find((text) => text.includes('{{const:ONE_SHARE_MIN_LIST_PRICE_SATS_PER_ZSAT}}'));
      expect(line, locale).toBeDefined();
      expect(line, locale).toContain('{{const:ZSAT_PER_SHARE}}');
      expect(line, locale).toContain('{{const:MIN_LOT_PRICE_SATS}}');
    }
    const html = renderDocumentMarkdown('{{const:ZSAT_PER_SHARE}} {{const:ONE_SHARE_MIN_LIST_PRICE_SATS_PER_ZSAT}}', 'en');
    expect(html).toContain('>9,000</a>');
    expect(html).toContain('>12</a>');
  });
});
