import { describe, expect, it } from 'vitest';
import { localizedRoute, routeWithoutLocale } from '../src/routing';

describe('page part of a route', () => {
  it('is the same for every language, so a language switch is not a page change', () => {
    expect(routeWithoutLocale('/en/mint')).toBe('/mint');
    expect(routeWithoutLocale('/zh-CN/mint')).toBe('/mint');
    expect(routeWithoutLocale('/zh-CN')).toBe('/');
    expect(routeWithoutLocale('/mint')).toBe('/mint');
    expect(routeWithoutLocale(localizedRoute('/en/docs/market', 'zh-CN'))).toBe('/docs/market');
  });
});
