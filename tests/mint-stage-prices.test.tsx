import type { VNode } from 'preact';
import { describe, expect, it } from 'vitest';
import { MintStagePrices } from '../src/components/MintStagePrices';
import { getMessage, loadLocale } from '../src/i18n';
import type { Locale } from '../src/i18n';
import { mintParameters } from '../src/node/network-params';

const { stageShares } = mintParameters();

async function stageRemainingText(locale: Locale, soldShares: number): Promise<string> {
  await loadLocale(locale);
  const card = MintStagePrices({
    soldShares,
    locale,
    t: (key, values = {}) => Object.entries(values).reduce(
      (message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
      getMessage(locale, key),
    ),
  });
  const currentStage = (card.props.children as VNode[])[0];
  const remainingLabel = (currentStage.props.children as VNode[])[2];
  return String(remainingLabel.props.children);
}

describe('mint stage remaining copy', () => {
  it('uses singular English when one share remains', async () => {
    expect(await stageRemainingText('en', stageShares - 1)).toBe('1 share remains in this stage');
  });

  it('uses plural English when two shares remain', async () => {
    expect(await stageRemainingText('en', stageShares - 2)).toBe('2 shares remain in this stage');
  });

  it('uses the original Simplified Chinese copy when one share remains', async () => {
    expect(await stageRemainingText('zh-CN', stageShares - 1)).toBe('本段还剩 1 份');
  });

  it('uses the original Simplified Chinese copy when two shares remain', async () => {
    expect(await stageRemainingText('zh-CN', stageShares - 2)).toBe('本段还剩 2 份');
  });
});
