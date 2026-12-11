import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(__dirname, '../src');
// Every file of the ring: any file named hero-ring or hero-ring-* in the home folder.
const HOME = join(SOURCE, 'pages/home');
const RING_FILES = readdirSync(HOME).filter((name) => /^hero-ring(-[a-z]+)?\.ts$/.test(name))
  .map((name) => name.replace(/\.ts$/, ''));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

// The particle ring must stay out of the first page load: only the ring's own files may import its code; every
// other file loads it with import() or imports types only.
describe('home ring loading', () => {
  it('is imported statically only by its own files', () => {
    const offenders = sourceFiles(SOURCE).filter((path) => {
      if (RING_FILES.some((name) => path.endsWith(`/home/${name}.ts`))) return false;
      const text = readFileSync(path, 'utf8');
      return /^import (?!type )[^;]*from '[^']*\/hero-ring(-[a-z]+)?';/m.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it('knows all of the ring\'s files', () => {
    expect(RING_FILES).toEqual(expect.arrayContaining(['hero-ring', 'hero-ring-boxes', 'hero-ring-dots',
      'hero-ring-draw', 'hero-ring-idle', 'hero-ring-pointer', 'hero-ring-quality']));
  });

  it('is loaded with import() by the home hero', () => {
    const hook = readFileSync(join(SOURCE, 'pages/home/use-hero-ring.ts'), 'utf8');
    expect(hook).toContain("import('./hero-ring')");
  });
});

// The sections below the first screen stay out of the first page load too: only HomePage refers to them, with lazy().
describe('home sections loading', () => {
  it('is never imported statically', () => {
    const offenders = sourceFiles(SOURCE).filter((path) => !path.includes('/pages/home/'))
      .filter((path) => /^import (?!type )[^;]*from '[^']*\/HomeSections';/m.test(readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('is loaded with import() by the home page', () => {
    const page = readFileSync(join(SOURCE, 'pages/HomePage.tsx'), 'utf8');
    expect(page).toContain("import('./home/HomeSections')");
  });
});
