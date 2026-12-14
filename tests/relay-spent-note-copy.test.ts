import { describe, expect, it } from 'vitest';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { failedState } from '../src/wallet/failed-state';
import { getWalletErrorMessageKey } from '../src/wallet/error-message-key';
import { relaySubmitMayHaveBroadcast } from '../src/wallet/pending-note-spends';

const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi'];

// Validator b3565671e: before it signs, a relay node looks for another spend of the notes on chain and in its mempool.
describe('a relay node that finds the notes already spent', () => {
  it('says why, that nothing was sent and to check the balance, at the quote and at the submission', () => {
    const refusal = Object.assign(new Error('a note of this transaction is already spent'),
      { code: 'NULLIFIER_ALREADY_SPENT' });
    expect(relaySubmitMayHaveBroadcast(refusal)).toBe(false);
    expect(getWalletErrorMessageKey(refusal.code)).toBe('errors.noteSpentElsewhere');
    const state = failedState(refusal);
    expect(state).toMatchObject({ status: 'failed', reason: { messageKey: 'errors.noteSpentElsewhere' } });
    expect(state).not.toHaveProperty('sent');
  });

  it('has its own text in all six languages, not the one of this page\'s own check', async () => {
    await Promise.all(LOCALES.map((locale) => loadLocale(locale)));
    const texts = LOCALES.map((locale) => getMessage(locale, 'errors.noteSpentElsewhere'));
    expect(new Set(texts).size).toBe(LOCALES.length);
    // The wallet does not scan again by itself here, so the text must not say it does.
    expect(texts[0]).toBe('One of the notes is already spent, or is in another transaction that has not confirmed yet. '
      + 'Nothing was sent. Wait a few blocks, reload the page and check your balance before trying again.');
    LOCALES.forEach((locale, index) => expect(texts[index]).not.toBe(getMessage(locale, 'errors.noteAlreadySpent')));
  });

  // A relay that reached its loss limit refuses quotes as one without funds does; /status alone says "paused".
  it('sends the user of a paused relay to semi-privacy', () => {
    expect(getMessage('zh-CN', getWalletErrorMessageKey('INSUFFICIENT_NODE_FUNDS')!)).toContain('半隐私');
  });
});
