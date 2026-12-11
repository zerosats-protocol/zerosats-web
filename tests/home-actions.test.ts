import { describe, expect, it } from 'vitest';
import { translateMessage } from '../src/i18n';
import { HomeActions } from '../src/pages/HomePage';
import type { Translator } from '../src/pages/page-types';

const t: Translator = (key, values = {}) => translateMessage('en', key, values);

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
