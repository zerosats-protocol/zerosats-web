import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWalletZsatAddressView } from '../src/components/WalletZsatAddress';
import { WalletPanelAddress } from '../src/components/WalletAccountControl';
import { CopyTextButton } from '../src/components/CopyTextButton';
import type { VNode } from 'preact';

const translate = (key: string) => key === 'wallet.myZsatAddress' ? 'My ZSAT address' : key;

describe('wallet ZSAT address', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the translated label and shortened address', () => {
    const view = createWalletZsatAddressView('zsat1abcdefgh1234567890wxyz', translate);

    expect(view).toEqual({
      label: 'My ZSAT address',
      address: 'zsat1abcdefgh1234567890wxyz',
      shortenedAddress: 'zsat1abc…7890wxyz',
    });
  });

  it('renders copy buttons for the full Bitcoin and ZSAT addresses', () => {
    const addresses = ['bc1qabcdefgh1234567890wxyz', 'zsat1abcdefgh1234567890wxyz'];
    const rows = addresses.map((address) => WalletPanelAddress({ address, unavailable: '—', t: translate }));
    const children = rows.map((row) => row.props.children as VNode[]);

    expect(children.map((nodes) => nodes[1].type)).toEqual([CopyTextButton, CopyTextButton]);
    expect(children.map((nodes) => (nodes[1].props as unknown as { value: string }).value)).toEqual(addresses);
    expect(children.map((nodes) => (nodes[0].props as unknown as { title: string }).title)).toEqual(addresses);
    expect(children.map((nodes) => nodes[0].props.children)).toEqual([
      'bc1qabcd…7890wxyz', 'zsat1abc…7890wxyz',
    ]);
  });

  it('has no address view when there is no derived wallet address', () => {
    expect(createWalletZsatAddressView(undefined, translate)).toBeNull();
  });
});
