import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MarketLotsView } from '../src/api/node-client';
import { projectAgreeingMarketLots } from '../src/api/node-market-lots';
import { validateLots } from '../src/api/node-market-lots-validation';
import { buyableLotsByAge, lotKey } from '../src/market/order-selection';

const txid = (digit: string) => digit.repeat(64);

// Three LISTs whose txids sort the other way round from the blocks that confirmed them.
function nodeView(listedHeights: Array<number | null | undefined>, height = 30): MarketLotsView {
  return {
    height,
    total: listedHeights.length,
    offset: 0,
    lots: listedHeights.map((listedHeight, index) => ({
      listingTxid: txid(String(index + 1)),
      lotIndex: 0,
      unitPriceSats: 10,
      priceSats: '100000',
      valueAtomic: '1000000000000',
      status: 'open' as const,
      nodePayoutScriptHex: null,
      assignedStakeTxid: null,
      ...(listedHeight === undefined ? {} : { listedHeight }),
    })),
  };
}

const oldestFirst = (view: MarketLotsView) => buyableLotsByAge(projectAgreeingMarketLots([view])).map(lotKey);

describe('listedHeight on market lots (validator ee396a377)', () => {
  it('accepts a height, null, or no field from an older node', () => {
    const view = validateLots(nodeView([27, null, undefined])) as MarketLotsView;
    expect(view.lots.map((lot) => lot.listedHeight)).toEqual([27, null, undefined]);
    expect('listedHeight' in view.lots[2]).toBe(false);
  });

  it('rejects a height that is not a whole number at or below the view height', () => {
    for (const listedHeight of [-1, 1.5, '27', 31]) {
      const view = nodeView([27]);
      view.lots[0].listedHeight = listedHeight as number;
      expect(() => validateLots(view)).toThrow(/listedHeight/);
    }
  });

  it('puts the lot listed in the earliest block first, whatever its txid', () => {
    expect(oldestFirst(nodeView([29, 25, 27]))).toEqual([`${txid('2')}:0`, `${txid('3')}:0`, `${txid('1')}:0`]);
  });

  it('orders lots of one block by listing txid', () => {
    expect(oldestFirst(nodeView([25, 25, 24]))).toEqual([`${txid('3')}:0`, `${txid('1')}:0`, `${txid('2')}:0`]);
  });

  it('keeps the listing txid order when the node does not send listedHeight', () => {
    expect(oldestFirst(nodeView([undefined, undefined, undefined])))
      .toEqual([`${txid('1')}:0`, `${txid('2')}:0`, `${txid('3')}:0`]);
  });
});

// Fable eighth review M-1 and ninth review M-1': one node's word decided whose lots sell first. A lot with no height
// sorts as the newest, so a node giving another height, or leaving a lot out, could push a seller's lot to the back.
describe('listedHeight across the agreeing nodes', () => {
  const heights = (views: Array<MarketLotsView & { checkedHeight?: number }>) => projectAgreeingMarketLots(views)
    .map((lot) => lot.height);
  const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  afterEach(() => vi.restoreAllMocks());

  it('orders by height when every node gives the same one', () => {
    expect(heights([nodeView([29, 25, 27]), nodeView([29, 25, 27])])).toEqual([29, 25, 27]);
  });

  it('falls back to the listing txid order for the whole list when the nodes give different heights, warning once',
    () => {
      const warn = warnings();
      const honest = nodeView([29, 25, 27]);
      const lying = nodeView([29, 25, 3]);
      expect(heights([honest, lying])).toEqual([null, null, null]);
      expect(heights([lying, honest])).toEqual([null, null, null]);
      expect(oldestFirst(honest)).toEqual([`${txid('2')}:0`, `${txid('3')}:0`, `${txid('1')}:0`]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('3, 27');
    });

  it('falls back for the whole list when a node that has reached a lot\'s height leaves the lot out', () => {
    const warn = warnings();
    const omitting = { ...nodeView([29, 25]), height: 31 };
    expect(heights([nodeView([29, 25, 28], 30), omitting])).toEqual([null, null]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('listed at 28 is missing from a node at 31');
  });

  // Fable tenth review L-1: at one height the nodes hold the same lots, so a different total is not a capped list.
  it('falls back for the whole list when nodes at the same height report different totals', () => {
    const warn = warnings();
    expect(heights([nodeView([29, 25, 28]), { ...nodeView([29, 25, 28]), total: 4 }])).toEqual([null, null, null]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('nodes at 30 hold 3, 4 lots');
  });

  // Fable tenth review L-2: a lot list far below the height its node reported in the agreement check is not behind.
  it('does not excuse a left-out lot when the lot list is more than a block below the checked height', () => {
    const warn = warnings();
    const lagging = { ...nodeView([25]), height: 26, checkedHeight: 30 };
    expect(heights([lagging, nodeView([25, 26, 28])])).toEqual([null, null, null]);
    expect(warn.mock.calls[0][0]).toContain('listed at 26 is missing from a node at 30');
    // One block below is a block that arrived between the check and the read: still behind.
    const oneBehind = { ...nodeView([25]), height: 29, checkedHeight: 30 };
    expect(heights([oneBehind, nodeView([25, 30])])).toEqual([25, null]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('keeps no height for a lot only, without a warning, when a node is behind it or an older node sends none', () => {
    const warn = warnings();
    const behind = { ...nodeView([29, 25]), height: 29 };
    const ahead = nodeView([29, 25, 30], 31);
    expect(heights([behind, ahead])).toEqual([29, 25, null]);
    expect(heights([nodeView([undefined, undefined, undefined]), nodeView([29, 25, 27], 31)]))
      .toEqual([null, null, null]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not take a lot missing from a capped list as left out when every list is capped', () => {
    const warn = warnings();
    const capped = { ...nodeView([29, 25]), total: 4 };
    expect(heights([{ ...nodeView([29, 25, 27]), total: 4 }, capped])).toEqual([29, 25, null]);
    expect(warn).not.toHaveBeenCalled();
  });

  // Fable thirteenth review L-1: claiming a cut-short list would otherwise excuse leaving out any lot.
  it('falls back for the whole list when one node says its list was cut short and another sent all of its lots', () => {
    const warn = warnings();
    const claimsCapped = { ...nodeView([29, 25]), total: 3 };
    expect(heights([nodeView([29, 25, 27]), claimsCapped])).toEqual([null, null, null]);
    expect(heights([claimsCapped, nodeView([29, 25, 27])])).toEqual([null, null]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('sent 2 of 3 lots while another sent all of its lots');
  });

  // Fable ninth review L-a: the set of disagreements already warned about stays bounded.
  it('warns each disagreement once while keeping only a bounded number of them', () => {
    const warn = warnings();
    const disagree = (height: number) => heights([nodeView([29, 25, 27]), nodeView([29, 25, height])]);
    for (let height = 1_000; height < 1_200; height += 1) disagree(height);
    expect(warn).toHaveBeenCalledTimes(200);
    // The latest is still remembered; the first was dropped to keep the set small, so it warns again.
    disagree(1_199);
    expect(warn).toHaveBeenCalledTimes(200);
    disagree(1_000);
    expect(warn).toHaveBeenCalledTimes(201);
  });
});
