import { describe, expect, it } from 'vitest';
import { getMessage, loadLocale } from '../src/i18n';

describe('loadLocale', () => {
  it('loads English messages for synchronous lookup', async () => {
    await loadLocale('en');

    expect(getMessage('en', 'nav.wallet')).toBe('Wallet');
  });
});
