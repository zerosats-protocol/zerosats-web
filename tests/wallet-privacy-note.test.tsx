import { describe, expect, it, vi } from 'vitest';
import type { ComponentChildren, VNode } from 'preact';
import type { ZsatApi } from '../src/api/types';
import type { NodeSnapshot } from '../src/node/snapshot-types';
import { WalletPage } from '../src/pages/WalletPage';

const dataSource = vi.hoisted(() => ({ isNode: false }));

vi.mock('../src/api/node-data-source', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/api/node-data-source')>(),
  get isNodeDataSource() { return dataSource.isNode; },
}));

vi.mock('preact/hooks', () => ({
  useEffect: () => undefined,
  useState: (initialValue: unknown) => [
    typeof initialValue === 'function' ? (initialValue as () => unknown)() : initialValue,
    () => undefined,
  ],
}));

function textOf(children: ComponentChildren): string {
  if (Array.isArray(children)) return children.map(textOf).join('');
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  return textOf((children as VNode).props.children);
}

function renderWalletPage(): string {
  const page = WalletPage({
    api: {} as ZsatApi,
    dataVersion: 0,
    locale: 'en',
    stage: 'mint',
    snapshot: { mintStartHeight: null, totalShares: 0, mintedShares: 0 } as NodeSnapshot,
    t: (key) => key,
    onNavigate: () => undefined,
  });
  return textOf(page);
}

describe('wallet privacy note', () => {
  it('hides the preview claim in node mode', () => {
    dataSource.isNode = true;
    expect(renderWalletPage()).not.toContain('wallet.privacy');
  });

  it('shows the preview claim in demo mode', () => {
    dataSource.isNode = false;
    expect(renderWalletPage()).toContain('wallet.privacy');
  });
});
