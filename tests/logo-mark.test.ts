import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOGO_MARK } from '../src/components/LogoMark';

describe('shared logo mark', () => {
  it('keeps the static favicon paths and colors aligned with the component source', () => {
    const favicon = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
    const pathAttributes = [...favicon.matchAll(/<path\s+([^>]+)\/>/g)]
      .map((match) => match[1]);
    const faviconPaths = pathAttributes.map((attributes) => ({
      d: attributes.match(/d="([^"]+)"/)?.[1],
      stroke: attributes.match(/stroke="([^"]+)"/)?.[1],
      strokeWidth: Number(attributes.match(/stroke-width="([^"]+)"/)?.[1]),
      dashArray: attributes.match(/stroke-dasharray="([^"]+)"/)?.[1],
      linecap: attributes.match(/stroke-linecap="([^"]+)"/)?.[1],
    }));

    expect(favicon.match(/viewBox="([^"]+)"/)?.[1]).toBe(LOGO_MARK.viewBox);
    expect(favicon).not.toContain('var(');
    expect(favicon).not.toContain('style=');
    expect(faviconPaths).toEqual(LOGO_MARK.paths.map(({
      d,
      iconStroke,
      strokeWidth,
      dashArray,
      linecap,
    }) => ({
      d,
      stroke: iconStroke,
      strokeWidth,
      dashArray,
      linecap,
    })));
  });
});
