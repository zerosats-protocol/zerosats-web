import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('wallet notice placement', () => {
  it('keeps the notice outside the route-keyed main element', () => {
    const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
    const notice = source.indexOf('<WalletLivenessNotice t={t}');
    const main = source.indexOf('<main class="main-content" key={routeWithoutLocale(pathname)}');
    expect(notice >= 0 && notice < main).toBe(true);
    expect(source.slice(main).includes('<WalletLivenessNotice t={t}')).toBe(false);
  });
});
