import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  getNodeOrbitDotCount,
  getNodeOrbitDotColor,
  getNodeOrbitDotRadius,
  NODE_ORBIT_BLOCK_FLASH_DURATION_MS,
  NODE_ORBIT_DESIGN,
  nodeOrbitClass,
  shouldFlashForHeight,
} from '../src/components/NodeOrbit';

describe('home node orbit design', () => {
  it('adds the flash class only after an increase, never on the first height', () => {
    expect(nodeOrbitClass(shouldFlashForHeight(null, 100))).toBe('node-orbit');
    expect(nodeOrbitClass(shouldFlashForHeight(100, 101))).toBe('node-orbit block-flash');
    expect(nodeOrbitClass(shouldFlashForHeight(101, 100))).toBe('node-orbit');
  });
  it('matches the enlarged logo geometry and colors', () => {
    expect(NODE_ORBIT_DESIGN.viewBox).toBe('0 0 520 520');
    expect(NODE_ORBIT_DESIGN.center).toEqual({ x: 260, y: 260 });
    expect(NODE_ORBIT_DESIGN.outerRing.radius).toBe(236);
    expect(NODE_ORBIT_DESIGN.outerRing.color).toBe('var(--orbit-outer)');
    expect(NODE_ORBIT_DESIGN.outerRing.strokeWidth).toBe(1);
    expect(NODE_ORBIT_DESIGN.grayArc.path)
      .toBe('M118.58 401.42A200 200 0 0 1 401.42 118.58');
    expect(NODE_ORBIT_DESIGN.grayArc.color).toBe('var(--orbit-gray)');
    expect(NODE_ORBIT_DESIGN.grayArc.strokeWidth).toBe(14);
    expect(NODE_ORBIT_DESIGN.grayArc.dashArray).toBe('22 14');
    expect(NODE_ORBIT_DESIGN.grayArc.linecap).toBe('butt');
    expect(NODE_ORBIT_DESIGN.orangeArc.path)
      .toBe('M401.42 118.58A200 200 0 0 1 118.58 401.42');
    expect(NODE_ORBIT_DESIGN.orangeArc.color).toBe('var(--orbit-orange)');
    expect(NODE_ORBIT_DESIGN.orangeArc.strokeWidth).toBe(14);
    expect(NODE_ORBIT_DESIGN.slash.path).toBe('M127 393L393 127');
    expect(NODE_ORBIT_DESIGN.slash.color).toBe('var(--logo-slash)');
    expect(NODE_ORBIT_DESIGN.slash.strokeWidth).toBe(14);
    expect(NODE_ORBIT_BLOCK_FLASH_DURATION_MS).toBe(600);
  });

  it('keeps orbit colors in the shared style tokens', () => {
    const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');

    expect(tokens).toMatch(/--orbit-gray:\s*#4A4E4C;/);
    expect(tokens).toMatch(/--orbit-outer:\s*#1E2120;/);
  });

  it('turns off every new motion class for reduced motion', () => {
    const main = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');
    const wallet = readFileSync(new URL('../src/styles/wallet.css', import.meta.url), 'utf8');
    const home = readFileSync(new URL('../src/styles/home-motion.css', import.meta.url), 'utf8');
    expect(main).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.main-content, \.skeleton/);
    expect(main).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.button/);
    expect(wallet).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.transaction-proof-spinner/);
    expect(home).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.node-orbit\.block-flash/);
  });

  it('switches dot radius only above 60 nodes and marks the first dot orange', () => {
    expect(getNodeOrbitDotRadius(60)).toBe(3);
    expect(getNodeOrbitDotRadius(61)).toBe(2);
    expect(getNodeOrbitDotColor(0)).toBe('var(--orbit-orange)');
    expect(getNodeOrbitDotColor(1)).toBe('var(--orbit-node)');
    expect(NODE_ORBIT_DESIGN.nodes.radius).toBe(236);
  });

  it('keeps one outer dot per node and caps rendering at 1000', () => {
    expect(getNodeOrbitDotCount(24)).toBe(24);
    expect(getNodeOrbitDotCount(1_001)).toBe(1_000);
  });
});
