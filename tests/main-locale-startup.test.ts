import { afterEach, describe, expect, it, vi } from 'vitest';

const startup = vi.hoisted(() => ({
  loadLocale: vi.fn(),
  render: vi.fn(),
  navigateToRoute: vi.fn(),
}));

vi.mock('../src/i18n', () => ({
  loadLocale: startup.loadLocale,
  resolveInitialLocale: () => 'zh-CN',
}));
vi.mock('preact', () => ({ render: startup.render }));
vi.mock('../src/App', () => ({ App: () => null }));
vi.mock('../src/routing', () => ({
  currentRoute: () => '/zh-CN/claim',
  localizedRoute: (_route: string, locale: string) => `/${locale}/claim`,
  navigateToRoute: startup.navigateToRoute,
}));

afterEach(() => vi.unstubAllGlobals());

describe('application locale startup', () => {
  it('retries English once and renders after the initial locale fails', async () => {
    vi.resetModules();
    startup.loadLocale.mockReset();
    startup.render.mockReset();
    startup.navigateToRoute.mockReset();
    const attempts: string[] = [];
    startup.loadLocale.mockImplementation(async (locale: string) => {
      attempts.push(locale);
      if (locale === 'en' && attempts.length === 1) throw new Error('temporary English failure');
      if (locale === 'zh-CN') throw new Error('Chinese unavailable');
    });
    vi.stubGlobal('window', { location: { pathname: '/zh-CN' } });
    vi.stubGlobal('navigator', { languages: ['zh-CN'], language: 'zh-CN' });
    vi.stubGlobal('localStorage', { getItem: () => null });
    vi.stubGlobal('document', { getElementById: () => ({ textContent: '' }) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('../src/main');
    await vi.waitFor(() => expect(startup.render).toHaveBeenCalledTimes(1));
    expect(attempts).toEqual(['en', 'en', 'zh-CN']);
    expect(startup.navigateToRoute).toHaveBeenCalledWith('/en/claim', true);
    vi.restoreAllMocks();
  });
});
