import type { VNode } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MintJourney } from '../src/components/MintJourney';
import { getMessage, loadLocale, translateMessage, type Locale } from '../src/i18n';
import { isPhaseTwoOpen, readLaunchPhase } from '../src/node/launch-phase';
import { HomeActions } from '../src/pages/HomePage';
import { StatusOverview } from '../src/pages/StatusOverview';
import { MarketSection } from '../src/pages/StatusSections';
import { PhaseTwoClosedPage } from '../src/pages/PhaseTwoClosedPage';
import { getWalletErrorMessageKey } from '../src/wallet/error-message-key';

// /status.launchPhase as the validator writes it (launchPhaseStatusField, 653cde6c5).
const PHASE_ONE = { phase: 1, phaseTwoOpeningHeight: null, openAtNextBlock: false };
const PHASE_TWO = { phase: 2, phaseTwoOpeningHeight: 400_000, openAtNextBlock: true };
const text = (node: unknown): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(text).join('|');
  return text((node as VNode<{ children?: unknown }>).props?.children);
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('the first phase of the launch', () => {
  it('reads the node field, and reads anything else as closed', () => {
    expect(readLaunchPhase(PHASE_ONE)).toEqual({ phaseTwoOpeningHeight: null, openAtNextBlock: false });
    expect(readLaunchPhase(PHASE_TWO)).toEqual({ phaseTwoOpeningHeight: 400_000, openAtNextBlock: true });
    for (const broken of [undefined, null, 'open', {}, { openAtNextBlock: true }, { ...PHASE_TWO, openAtNextBlock: 1 },
      { ...PHASE_TWO, phaseTwoOpeningHeight: -1 }, { ...PHASE_TWO, phaseTwoOpeningHeight: '9' }]) {
      expect(readLaunchPhase(broken)).toBeNull();
    }
    // Open without an opening height is not something the rules can report.
    expect(readLaunchPhase({ ...PHASE_ONE, openAtNextBlock: true })?.openAtNextBlock).toBe(false);
  });

  it('holds back mainnet and its rehearsal only, until the node says the next block is open', () => {
    for (const network of ['mainnet', 'rehearsal'] as const) {
      expect(isPhaseTwoOpen(network, null)).toBe(false);
      expect(isPhaseTwoOpen(network, readLaunchPhase(PHASE_ONE))).toBe(false);
      expect(isPhaseTwoOpen(network, readLaunchPhase(PHASE_TWO))).toBe(true);
    }
    for (const network of ['signet', 'regtest'] as const) expect(isPhaseTwoOpen(network, undefined)).toBe(true);
  });

  it('shows the closed page in place of the five later pages, on the rehearsal and not on signet', async () => {
    const names = ['MarketPage', 'TransferPage', 'VoucherBuyPage', 'ClaimPage', 'NodePage'] as const;
    const shown = async (network: string, launchPhase: unknown) => {
      vi.stubEnv('VITE_ZSAT_NETWORK', network);
      vi.resetModules();
      const pages = await import('../src/lazy-components');
      const props = { snapshot: { launchPhase: readLaunchPhase(launchPhase) } } as never;
      return names.map((name) => ((pages[name] as unknown as (p: never) => VNode<{ page?: string }>)(props)).props.page);
    };
    expect(await shown('rehearsal', PHASE_ONE)).toEqual(['market', 'transfer', 'vouchers', 'claim', 'node']);
    expect(await shown('mainnet', undefined)).toEqual(['market', 'transfer', 'vouchers', 'claim', 'node']);
    expect(await shown('rehearsal', PHASE_TWO)).toEqual(names.map(() => undefined));
    expect(await shown('signet', undefined)).toEqual(names.map(() => undefined));
  });

  it('says in every language what is open, and when the rest opens once a height is set', async () => {
    for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as Locale[]) {
      await loadLocale(locale);
      const t = (key: string, values?: Record<string, string | number>) => translateMessage(locale, key, values ?? {});
      const page = (launchPhase: unknown) => {
        const node = PhaseTwoClosedPage({ locale, t, page: 'market', onNavigate: () => undefined, stage: 'mint',
          snapshot: { launchPhase: readLaunchPhase(launchPhase) } as never }) as VNode<{ title: string }>;
        return { title: node.props.title, body: text(node) };
      };
      expect(page(PHASE_ONE).title).toBe(t('launchPhase.closed'));
      expect(page(PHASE_ONE).body).toContain(t('launchPhase.heightUnset'));
      expect(page({ ...PHASE_TWO, openAtNextBlock: false }).body).toContain((400_000).toLocaleString(locale));
    }
    expect(getMessage('zh-CN', 'launchPhase.body')).toBe('上线第一段只开放铸造和引荐登记，其他功能要等第二段开放。');
  });

  it('opens neither trade nor transfer from the home page and promises no market opening', () => {
    const t = (key: string) => key;
    const buttons = (phaseTwoOpen: boolean) => (HomeActions({ mintClosed: true, stage: 'premarket', locale: 'en', t,
      marketWaitBlocks: 12, phaseTwoOpen, onNavigate: () => undefined }) as VNode<{ children: unknown[] }>)
      .props.children.filter(Boolean) as VNode<{ disabled?: boolean }>[];
    expect(buttons(false).map((button) => [text(button).includes('marketOpensIn'), button.props.disabled]))
      .toEqual([[false, true], [false, true]]);
    expect(buttons(true).map((button) => [text(button).includes('marketOpensIn'), button.props.disabled]))
      .toEqual([[true, true], [false, false]]);
    const journey = text(MintJourney({ stage: 'premarket', t, phaseTwoOpen: false, onOpenStatus: () => undefined }));
    expect(journey).toContain('launchPhase.closed');
    expect(journey).not.toContain('stage.premarket');
  });

  it('says on the status page that minting has ended and the rest is not open, not that a market is prepared', async () => {
    const t = (key: string) => key;
    const status = (stage: string, phaseTwoOpen: boolean) => ({ stage, phaseTwoOpen, statusRoot: 'a'.repeat(64),
      bitcoinHeight: 1, mintedShares: 1, totalShares: 2 }) as never;
    const overview = (stage: string, open: boolean) =>
      text(StatusOverview({ status: status(stage, open), locale: 'en', t }));
    expect(overview('mint', false)).toContain('stage.mint');
    expect(overview('premarket', false)).toContain('launchPhase.mintEnded');
    expect(overview('premarket', false)).not.toContain('stage.premarket');
    expect(overview('premarket', true)).toContain('stage.premarket');
    const market = text(MarketSection({ status: status('premarket', false), locale: 'en', t }));
    expect(market).toContain('launchPhase.closed');
    for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'] as Locale[]) {
      await loadLocale(locale);
      expect(getMessage(locale, 'launchPhase.mintEnded'), locale).not.toBe('launchPhase.mintEnded');
    }
  });

  it('gives the library refusal the same words', () => {
    expect(getWalletErrorMessageKey('PHASE_TWO_NOT_OPEN'))
      .toBe('launchPhase.body');
  });
});
