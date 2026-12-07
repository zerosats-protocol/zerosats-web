import { describe, expect, it } from 'vitest';
import { formatHashRoute, localizedRoute, parseHashAnchor, parseHashRoute } from '../src/routing';

describe('hash route parsing and generation', () => {
  it('parses a locale and nested page from the hash', () => {
    expect(parseHashRoute('#/zh-CN/mint')).toBe('/zh-CN/mint');
  });

  it('keeps document section anchors separate from hash routes', () => {
    expect(parseHashRoute('#/zh-CN/docs/market#5-7')).toBe('/zh-CN/docs/market');
    expect(parseHashAnchor('#/zh-CN/docs/market#5-7')).toBe('5-7');
  });

  it('parses the localized status page from the preview hash route', () => {
    expect(parseHashRoute('#/zh-CN/status')).toBe('/zh-CN/status');
  });

  it('generates a hash route from a locale and page path', () => {
    expect(formatHashRoute('/zh-CN/mint')).toBe('#/zh-CN/mint');
  });

  it('defaults an empty hash to the root route', () => {
    expect(parseHashRoute('')).toBe('/');
  });

  it('changes the locale while retaining the current route', () => {
    expect(localizedRoute('/en/market', 'zh-CN')).toBe('/zh-CN/market');
  });
});
