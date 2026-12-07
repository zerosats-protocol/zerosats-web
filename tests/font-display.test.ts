import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('local fonts', () => {
  it('uses swap for every font face in fonts and styles', () => {
    const files = ['src/fonts', 'src/styles'].flatMap((directory) =>
      readdirSync(directory).filter((name) => name.endsWith('.css')).map((name) => resolve(directory, name)));
    let faceCount = 0;
    for (const file of files) {
      const css = readFileSync(file, 'utf8');
      for (const face of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
        faceCount += 1;
        expect(face[1], file).toMatch(/font-display:\s*swap\s*;/);
      }
    }
    expect(faceCount).toBe(63);
  });
});
