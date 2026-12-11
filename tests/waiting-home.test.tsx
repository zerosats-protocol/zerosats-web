import type { VNode } from 'preact';
import { describe, expect, it } from 'vitest';
import { mockSnapshots } from '../src/api/mock-snapshots';
import { HomeActions, HomePage } from '../src/pages/HomePage';
import { WaitingHomePage } from '../src/pages/WaitingHomePage';
import { HomeHero } from '../src/pages/home/HomeHero';
import { homeReadoutItems } from '../src/pages/home/home-readout';
import { footerStatusKey } from '../src/components/SiteFooter';
import { mintParameters } from '../src/node/network-params';
import { waitingHomeSnapshot, waitingScheduleValues } from '../src/node/waiting-home';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { TOTAL_SUPPLY_ZSAT } from '../src/validator/pending-exports';

const waiting = { tipHeight: 330_404, nodeCount: 2 };

function allNodes(node: unknown): VNode[] {
  if (Array.isArray(node)) return node.flatMap(allNodes);
  if (typeof node !== 'object' || node === null) return [];
  const vnode = node as VNode<{ children?: unknown }>;
  return [vnode, ...allNodes(vnode.props?.children)];
}

const translate = (key: string, values: Record<string, string | number> = {}) => Object.entries(values)
  .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage('en', key));

describe('the homepage while every node waits for the mint start', () => {
  it('draws the real tip and node count and nothing from the demo snapshot', () => {
    const snapshot = waitingHomeSnapshot(mockSnapshots.mint, waiting);
    expect(snapshot).toMatchObject({
      height: 330_404, nodeCount: 2, observerNodeCount: 2, stakedNodeCount: 0, mintedShares: 0,
      marketBlocksUntilOpen: null, mintCloseHeight: null, marketOpened: false, nodeStage: 'mint',
      totalShares: mintParameters().totalShares,
    });
    // The demo snapshot's node figures and market countdown do not reach the page.
    expect(snapshot.nodeCount).not.toBe(mockSnapshots.mint.nodeCount);
    expect(snapshot.observerNodeCount).not.toBe(mockSnapshots.mint.observerNodeCount);
  });

  it('states the static mint facts from the validator parameters, not live figures', () => {
    const { stageUnitPricesSatsPerZsat } = mintParameters();
    expect(waitingScheduleValues()).toEqual({
      stages: String(stageUnitPricesSatsPerZsat.length),
      price: String(stageUnitPricesSatsPerZsat[0]),
      supply: Number(TOTAL_SUPPLY_ZSAT).toLocaleString('en'),
    });
  });

  it('renders the hero with the tip and the nodes, the waiting line and the schedule, with a Mint button', async () => {
    await loadLocale('en');
    const outer = WaitingHomePage({
      api: {} as never, dataVersion: 0, locale: 'en' as Locale, t: translate, snapshot: mockSnapshots.mint,
      onNavigate: () => undefined, waiting,
    });
    const hero = allNodes(HomePage(outer.props as never)).find((node) => node.type === HomeHero)!;
    expect(hero.props).toMatchObject({ waiting: true, splitTitle: true, marketOpen: false,
      title: translate('home.mintTitle') });
    expect((hero.props as unknown as { snapshot: { height: number; observerNodeCount: number } }).snapshot)
      .toMatchObject({ height: 330_404, observerNodeCount: 2 });
    const nodes = [...allNodes((hero.props as unknown as { copy: unknown }).copy),
      ...allNodes((hero.props as unknown as { actions: unknown }).actions)];
    const text = (className: string) => nodes
      .find((node) => (node.props as Record<string, unknown>)?.class === className)?.props.children;
    expect(text('hero-waiting')).toContain('blocks to go');
    expect(text('hero-schedule')).toContain(`${mintParameters().stageUnitPricesSatsPerZsat[0]} sats per ZSAT`);
    expect(String(text('hero-schedule'))).toContain(Number(TOTAL_SUPPLY_ZSAT).toLocaleString('en'));
    expect(nodes.some((node) => node.type === HomeActions)).toBe(true);
  });

  it.each(['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as Locale[])('has the schedule line with its values in %s', async (locale) => {
    await loadLocale(locale);
    const text = getMessage(locale, 'home.waitingSchedule');
    for (const name of ['{stages}', '{price}', '{supply}']) expect(text).toContain(name);
  });
});

describe('the readout and the footer status while nodes wait', () => {
  const readout = (count: number) => homeReadoutItems({
    height: 330_404, agreement: { checked: 2, total: 2 }, waitingNodeCount: count, stakedNodeCount: null,
    priceSatsPerZsat: null,
    upgrade: null, locale: 'en', t: translate,
  });

  it('shows the tip and the node count, and no agreement before any node has state', async () => {
    await loadLocale('en');
    expect(readout(1).map((item) => [item.label, item.value, item.tone])).toEqual([
      ['Block', '330,404', undefined],
      ['Nodes', '1', undefined],
    ]);
  });

  it('maps the footer status: waiting is neither offline nor online', () => {
    expect(footerStatusKey({ nodesMode: true, nodeOnline: false, waitingForStart: true }))
      .toBe('common.waitingForMintStart');
    expect(footerStatusKey({ nodesMode: true, nodeOnline: false, waitingForStart: false })).toBe('common.offline');
    expect(footerStatusKey({ nodesMode: true, nodeOnline: true, waitingForStart: false })).toBe('common.nodeOnline');
    expect(footerStatusKey({ nodesMode: false, nodeOnline: false, waitingForStart: true })).toBe('common.online');
  });

  it.each(['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as Locale[])('has the footer line and the singular node label in %s', async (locale) => {
    await loadLocale(locale);
    expect(getMessage(locale, 'common.waitingForMintStart')).not.toBe('common.waitingForMintStart');
    expect(getMessage(locale, 'home.nodeOne')).not.toBe('home.nodeOne');
  });
});
