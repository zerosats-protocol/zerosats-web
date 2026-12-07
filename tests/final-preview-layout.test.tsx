import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { getMessage } from '../src/i18n';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { HomeActions } from '../src/pages/HomePage';
import { TransferConnectedContent } from '../src/pages/TransferPage';
import { MintEndedSummary } from '../src/components/MintEndedResults';
import { legacyWalletRedirect } from '../src/routing';
import { TransferPanel } from '../src/components/TransferPanel';
import { MintStagePrices } from '../src/components/MintStagePrices';
import { activeApi } from '../src/api';
import { walletPanelOpenAfterNavigation } from '../src/components/WalletAccountControl';

const mintCss = readFileSync(new URL('../src/styles/mint-status.css', import.meta.url), 'utf8');
const shellCss = readFileSync(new URL('../src/styles/shell.css', import.meta.url), 'utf8');

const t = (key: string, values: Record<string, string | number> = {}) => Object.entries(values)
  .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage('en', key));

function children(node: VNode): VNode[] {
  const value = node.props.children as VNode | VNode[];
  return (Array.isArray(value) ? value : [value]).filter(Boolean);
}

describe('final preview layout', () => {
  it('keeps the three mint result rows adjacent and in order', () => {
    const summary = MintEndedSummary({ locale: 'en', t, snapshot: mockSnapshots.premarket,
      soldShares: 20, onNavigate: () => {}, hasShare: false, shareAmount: '0', connected: false });
    const rows = children(summary).filter((node) => (node.props as { class?: string }).class === 'fee-row');
    expect(rows.map((row) => children(row)[0].props.children)).toEqual([
      'Shares sold', 'Total shares', 'Window end height',
    ]);
    expect(mintCss).toMatch(/\.mint-ended-results > \.fee-row \{[^}]*margin-top: 0;/);
  });

  it('reserves the mobile navigation height below the footer only at mobile width', () => {
    const mobileRules = shellCss.split('@media (max-width: 700px) {')[1]?.split('@media (max-width: 360px)')[0];
    expect(mobileRules).toContain('--mobile-tabs-height: calc(62px + env(safe-area-inset-bottom))');
    expect(mobileRules).toMatch(/\.site-footer \{ padding-bottom: var\(--mobile-tabs-height\); \}/);
    expect(mobileRules).toMatch(/\.mobile-tabs \{[^}]*height: var\(--mobile-tabs-height\);/);
    expect(shellCss.split('@media (max-width: 700px) {')[0]).not.toContain('padding-bottom: var(--mobile-tabs-height)');
  });

  it('renders three home actions while minting and two after minting', () => {
    const common = { stage: 'mint' as const, marketWaitBlocks: 3, locale: 'en' as const,
      t, onNavigate: () => {} };
    const open = HomeActions({ ...common, mintClosed: false });
    const closed = HomeActions({ ...common, mintClosed: true });
    expect(children(open).map((button) => button.type)).toEqual(['button', 'button', 'button']);
    expect(children(closed).map((button) => button.type)).toEqual(['button', 'button']);
    expect(children(closed)[0].props.children).toContain('Opens in 3 blocks');
  });

  it('renders the ZSAT transfer form on the transfer route', () => {
    const view = TransferConnectedContent({ api: activeApi, dataVersion: 0, locale: 'en', t,
      snapshot: mockSnapshots.mint, stage: 'mint', onNavigate: () => {},
      availableZsat: 0n, recipient: '', onRecipientChange: () => {},
      voucherTab: false, onVoucherTabChange: () => {}, regtestConnected: false });
    expect(children(view)[1].type).toBe(TransferPanel);
  });

  it('keeps voucher purchase reachable from the voucher transfer tab', () => {
    const view = TransferConnectedContent({ api: activeApi, dataVersion: 0, locale: 'en', t,
      snapshot: mockSnapshots.market, stage: 'market', onNavigate: () => {},
      availableZsat: 0n, recipient: '', onRecipientChange: () => {},
      voucherTab: true, onVoucherTabChange: () => {}, regtestConnected: false });
    const voucherContent = children(view)[1];
    const purchase = children(voucherContent).find((node) => node.type === 'button');

    expect(purchase?.props.children).toBe('Buy privacy vouchers');
  });

  it('redirects the old wallet route to the localized home', () => {
    expect(legacyWalletRedirect('/en/wallet')).toBe('/en');
    expect(legacyWalletRedirect('/zh-CN/wallet')).toBe('/zh-CN');
    expect(legacyWalletRedirect('/en/transfer')).toBeNull();
  });

  it('opens after an explicit successful connection and legacy redirect, then closes on navigation', () => {
    const oldRoute = legacyWalletRedirect('/en/wallet');
    const localizedOldRoute = legacyWalletRedirect('/zh-CN/wallet');
    let open = walletPanelOpenAfterNavigation('route-change', true);
    open = walletPanelOpenAfterNavigation('legacy-wallet-redirect', true);

    expect(oldRoute).toBe('/en');
    expect(localizedOldRoute).toBe('/zh-CN');
    expect(open).toBe(true);

    open = walletPanelOpenAfterNavigation('route-change', true);
    expect(open).toBe(false);
    expect(walletPanelOpenAfterNavigation('legacy-wallet-redirect', false)).toBe(false);
    expect(walletPanelOpenAfterNavigation('connect-success', true)).toBe(true);
    expect(walletPanelOpenAfterNavigation('connect-success', false)).toBe(false);
    expect(walletPanelOpenAfterNavigation('connect-success', true, false)).toBe(false);
    expect(walletPanelOpenAfterNavigation('connect-success', true, true)).toBe(true);
  });

  it('keeps the ended mint price ladder inside a closed details element', () => {
    const summary = MintEndedSummary({ locale: 'en', t, snapshot: mockSnapshots.premarket,
      soldShares: 100, onNavigate: () => {}, hasShare: false, shareAmount: '0', connected: false });
    const details = children(summary).find((node) => node.type === 'details');
    expect(details?.props).not.toHaveProperty('open');
    expect(children(details!).some((node) => node.type === MintStagePrices)).toBe(true);
    expect(children(summary).some((node) => node.type === 'button')).toBe(false);
    const soldOut = MintEndedSummary({ locale: 'en', t, snapshot: mockSnapshots.premarket,
      soldShares: mockSnapshots.premarket.totalShares, onNavigate: () => {},
      hasShare: false, shareAmount: '0', connected: false });
    expect(children(soldOut).find((node) => node.type === 'details')?.props).not.toHaveProperty('open');
  });
});
