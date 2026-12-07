import { describe, expect, it } from 'vitest';
import type { ApiNetworkStatus } from '../src/api';
import { translateMessage } from '../src/i18n';
import { homeMarketFigures } from '../src/pages/HomeMarketIntro';
import { HomeActions } from '../src/pages/HomePage';
import type { Translator } from '../src/pages/page-types';

const t: Translator = (key, values = {}) => translateMessage('en', key, values);
const status = {
  marketPriceSatsPerZsat: 40,
  issuedAtomic: 1_890_000_000_000_000n,
  cumulativeBurnAtomic: 0n,
} as unknown as ApiNetworkStatus;

describe('home figures once the market is open', () => {
  it('shows price, issued and burned ZSAT and the staked node count', () => {
    const figures = homeMarketFigures(status, 10, 'en', t);
    expect(figures.map((figure) => [figure.label, figure.value, figure.unit])).toEqual([
      ['Reference price', '40', 'sats/ZSAT'],
      ['Issued', '18,900,000', 'ZSAT'],
      ['Burned', '0', 'ZSAT'],
      ['Staked nodes', '10', undefined],
    ]);
    expect(figures.filter((figure) => figure.accent).map((figure) => figure.label)).toEqual(['Reference price']);
  });

  it('leaves a figure empty, not zero, when the node did not report it', () => {
    const missing = { marketPriceSatsPerZsat: null, issuedAtomic: null, cumulativeBurnAtomic: null };
    const withoutValues = homeMarketFigures(missing as unknown as ApiNetworkStatus, 3, 'en', t);
    expect(withoutValues.map((figure) => figure.value)).toEqual([null, null, null, '3']);
    expect(homeMarketFigures(null, 0, 'en', t).map((figure) => figure.value)).toEqual([null, null, null, '0']);
  });
});

describe('home actions once the market is open', () => {
  it('makes buying the primary action and keeps transfer beside it', () => {
    const actions = HomeActions({
      mintClosed: true, stage: 'market', marketWaitBlocks: null, locale: 'en', t, onNavigate: () => {},
    });
    const buttons = (actions.props.children as Array<{ props: { class: string; disabled?: boolean } } | false>)
      .filter((child): child is { props: { class: string; disabled?: boolean } } => Boolean(child));
    expect(buttons.map((button) => button.props.class)).toEqual(['button button-primary', 'button button-quiet']);
    expect(buttons[0].props.disabled).toBe(false);
  });
});
