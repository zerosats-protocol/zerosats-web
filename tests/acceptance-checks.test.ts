import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { containsEmoji, contrastRatio, findCjkLatinSpacingIssues } from '../scripts/acceptance/checks.mjs';

function rgbColor(hex: string) {
  const channels = hex.slice(1).match(/../g)?.map((channel) => Number.parseInt(channel, 16));
  return `rgb(${channels?.join(', ')})`;
}

describe('acceptance pure checks', () => {
  it('calculates WCAG contrast for black and white', () => {
    expect(contrastRatio('rgb(0, 0, 0)', 'rgb(255, 255, 255)')).toBe(21);
  });

  it('finds CJK and Latin or digit adjacency without spaces', () => {
    expect(findCjkLatinSpacingIssues('中文ZSAT 和 ZSAT中文，数字2个')).toEqual([
      { index: 1, text: '文Z' },
      { index: 12, text: 'T中' },
      { index: 17, text: '字2' },
    ]);
  });

  it('detects emoji pictographs', () => {
    expect(containsEmoji('wallet 🔒')).toBe(true);
    expect(containsEmoji('wallet')).toBe(false);
    expect(containsEmoji('↗ ↘ →')).toBe(false);
  });
});

describe('08e visual and state contracts', () => {
  // The page stylesheets in the order src/main.tsx imports them.
  const css = ['main', 'docs', 'shell', 'market', 'panels']
    .map((name) => readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), 'utf8'))
    .join('\n');
  const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
  const walletCss = readFileSync(new URL('../src/styles/wallet.css', import.meta.url), 'utf8');
  const wallet = readFileSync(new URL('../src/pages/WalletPage.tsx', import.meta.url), 'utf8');
  const ladder = readFileSync(new URL('../src/pages/MarketPriceLadder.tsx', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../src/pages/HomePage.tsx', import.meta.url), 'utf8');
  const homeHero = readFileSync(new URL('../src/pages/home/HomeHero.tsx', import.meta.url), 'utf8');
  const homeReadout = readFileSync(new URL('../src/pages/home/home-readout.ts', import.meta.url), 'utf8');
  const activity = readFileSync(new URL('../src/components/WalletActivity.tsx', import.meta.url), 'utf8');
  const header = readFileSync(new URL('../src/components/SiteHeader.tsx', import.meta.url), 'utf8');
  const marketData = readFileSync(new URL('../src/market/use-market-page-data.ts', import.meta.url), 'utf8');
  const pageFrame = readFileSync(new URL('../src/components/PageFrame.tsx', import.meta.url), 'utf8');
  const footer = readFileSync(new URL('../src/components/SiteFooter.tsx', import.meta.url), 'utf8');

  it('sets muted body copy above WCAG AA contrast on the dark surface', () => {
    const muted = tokens.match(/--muted:\s*(#[0-9A-Fa-f]{6})/)?.[1];
    expect(muted).toBe('#A7AAA5');
    const colorChannels = muted!.slice(1).match(/../g)!.map((channel) => Number.parseInt(channel, 16));
    const foreground = `rgb(${colorChannels.join(', ')})`;
    expect(contrastRatio(foreground, 'rgb(8, 9, 10)')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(foreground, 'rgb(12, 14, 13)')).toBeCloseTo(8.24, 2);
  });

  it('keeps acceptance findings on accessible theme color tokens', () => {
    const muted = tokens.match(/--muted:\s*(#[0-9A-Fa-f]{6})/)?.[1];
    const text = tokens.match(/--text:\s*(#[0-9A-Fa-f]{6})/)?.[1];
    expect(muted).toBeDefined();
    expect(text).toBeDefined();
    expect(contrastRatio(rgbColor(muted!), rgbColor('#0C0E0D'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(rgbColor(muted!), rgbColor('#101211'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(rgbColor(text!), rgbColor('#15130F'))).toBeGreaterThanOrEqual(4.5);

    expect(css).toMatch(/\.hero-side-note \{[^}]*color: var\(--muted\);/);
    expect(css).toMatch(/\.market-ladder-heading h2 \{[^}]*color: var\(--text\);/);
    expect(css).toMatch(/\.market-ladder-fx-note \{[^}]*color: var\(--muted\);/);
    expect(css).toMatch(/\.mint-stage-ladder li\.is-sold-out span \{ color: var\(--muted\); \}/);
    expect(walletCss).toMatch(/\.claim-state-tag \{ color: var\(--muted\);/);
    expect(walletCss).toMatch(/\.mint-progress-caption \{[^}]*color: var\(--muted\);/);
    expect(walletCss).toMatch(/\.mint-window-note \{[^}]*color: var\(--muted\);/);
  });

  it('reserves orange ladder text for the current price and exposes input focus', () => {
    expect(css).toContain('.market-ladder-price { display: block; color: var(--text);');
    expect(css).toContain('.market-ladder tr.current .market-ladder-price { color: #D99562; }');
    expect(css).toContain('.number-field:focus-within, .amount-field:focus-within');
    expect(css).toContain('.locale-switch select:focus-visible');
  });

  it('keeps FX helper text below the note and leaves mobile status clicks available', () => {
    expect(css).toMatch(/\.market-ladder-fx-note \{ margin: 0 0 12px;/);
    expect(walletCss).toContain('width: calc(100vw - 24px);\n    pointer-events: none;');
    expect(walletCss).toMatch(/\.transaction-toast-close \{[^}]*width: 44px;[^}]*height: 44px;/);
    expect(walletCss).toMatch(/\.transaction-toast-close \{[^}]*pointer-events: auto;/);
  });

  it('uses the shared stage to show market readiness and separates regtest from sample data', () => {
    expect(wallet).toContain("claimReady={stage !== 'mint' || isClaimAvailable(stage, regtest)}");
    expect(marketData).toContain(": input.stage === 'market'");
    expect(ladder).toContain("'market.ladder.noLiveIndex' : 'market.ladder.exampleData'");
  });

  it('hides example labels and mock online copy in nodes mode', () => {
    expect(pageFrame).toContain('{!isNodeDataSource && <span class="eyebrow-muted page-example-label">');
    expect(home).not.toContain('home-example-marker');
    expect(footer).toContain("input.nodeOnline ? 'common.nodeOnline' : 'common.offline'");
    expect(footer).toContain("if (!input.nodesMode) return 'common.online'");
    // The sample snapshot's node figures never reach a nodes build: the readout shows the real waiting node count,
    // and otherwise the agreement the nodes report.
    expect(homeHero).toContain('waitingNodeCount: props.waiting ? snapshot.observerNodeCount : null');
    expect(homeReadout).toContain('return isNodeDataSource ? agreement : fallback;');
  });

  it('keeps mint progress and phase metrics off the home page', () => {
    expect(home).not.toContain('MintProgress');
    expect(home).not.toContain('phase-card');
    expect(home).not.toContain('Metric');
    expect(activity).toContain('remainingBlocks.toLocaleString(locale)');
  });

  it('renders a labeled inline SVG for settings instead of a gear character', () => {
    expect(header).toContain('<svg aria-hidden="true"');
    expect(header).toContain("aria-label={t('common.openSettings')}");
    expect(header).not.toContain('>⚙</a>');
  });
});
