import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VNode } from 'preact';

const hooks = vi.hoisted(() => ({
  effects: [] as Array<() => void | (() => void)>,
  values: [] as unknown[],
  cursor: 0,
}));

vi.mock('preact/hooks', () => ({
  useState: (initial: unknown | (() => unknown)) => {
    const index = hooks.cursor++;
    if (index >= hooks.values.length) {
      hooks.values.push(typeof initial === 'function' ? (initial as () => unknown)() : initial);
    }
    const setValue = (next: unknown | ((previous: unknown) => unknown)) => {
      hooks.values[index] = typeof next === 'function'
        ? (next as (previous: unknown) => unknown)(hooks.values[index]) : next;
    };
    return [hooks.values[index], setValue];
  },
  useEffect: (effect: () => void | (() => void)) => { hooks.effects.push(effect); },
}));

vi.mock('../src/referral/use-referral-page-state', () => ({
  useReferralPageState: () => ({
    code: '', updateCode: vi.fn(), bindingStatus: 'unbound', ownCode: false,
  }),
}));

import { MintPage } from '../src/pages/MintPage';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { getMessage } from '../src/i18n';
import { setWalletConnected } from '../src/wallet/wallet-connection-state';

function buttonLabel(node: unknown): string | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const label = buttonLabel(child);
      if (label) return label;
    }
    return null;
  }
  if (!node || typeof node !== 'object' || !('props' in node)) return null;
  const vnode = node as VNode;
  const children = vnode.props.children;
  if (vnode.type === 'button'
    && (vnode.props as { class?: string }).class === 'button button-primary button-wide') {
    return Array.isArray(children) ? String(children[0]) : String(children);
  }
  return buttonLabel(children);
}

function renderMint(): VNode {
  hooks.cursor = 0;
  hooks.effects = [];
  return MintPage({
    locale: 'en', t: (key) => getMessage('en', key), snapshot: mockSnapshots.mint,
    stage: 'mint', onNavigate: () => {},
  });
}

describe('MintPage wallet connection replay', () => {
  beforeEach(() => {
    setWalletConnected(false);
    hooks.values = [];
    hooks.effects = [];
    hooks.cursor = 0;
  });

  it('shows mint.submit when connection completes before its subscription effect', () => {
    expect(buttonLabel(renderMint())).toBe('Connect wallet');
    setWalletConnected(true);
    const unsubscribe = hooks.effects[1]();

    expect(buttonLabel(renderMint())).toBe('Review mint');
    if (typeof unsubscribe === 'function') unsubscribe();
  });

  it('shows mint.connect when disconnection completes before its subscription effect', () => {
    setWalletConnected(true);
    expect(buttonLabel(renderMint())).toBe('Review mint');
    setWalletConnected(false);
    const unsubscribe = hooks.effects[1]();

    expect(buttonLabel(renderMint())).toBe('Connect wallet');
    if (typeof unsubscribe === 'function') unsubscribe();
  });
});
