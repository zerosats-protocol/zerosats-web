import { describe, expect, it } from 'vitest';
import { scanOrder } from '../src/api/node-wallet-balance';
import type { CheckedNode } from '../src/api/node-pool';

// Seventeenth Fable review M-2: the cursor's source kept being scanned first while it lagged, so its scan ended below
// the other node's height, stayed unchecked and held every spend back until it caught up.
const node = (url: string, height: number) => ({ url, height }) as CheckedNode;
const urls = (nodes: readonly CheckedNode[]) => nodes.map((entry) => entry.url);

describe('the order nodes are scanned in', () => {
  it('keeps the cursor source first while it is at most a block behind', () => {
    const order = scanOrder([node('a', 100), node('b', 99)], 'b');
    expect(urls(order)).toEqual(['b', 'a']);
  });

  // Nineteenth review M-A: the reference is the second-highest height, not one node's own highest claim.
  it('moves a source two or more blocks behind the others to the end, with three nodes or more', () => {
    expect(urls(scanOrder([node('b', 90), node('a', 100), node('c', 100)], 'b'))).toEqual(['a', 'c', 'b']);
    expect(urls(scanOrder([node('a', 97), node('b', 100), node('c', 99)], undefined))).toEqual(['b', 'c', 'a']);
  });

  it('does not move a node for one other node claiming a height two blocks up', () => {
    expect(urls(scanOrder([node('a', 100), node('liar', 102)], 'a'))).toEqual(['a', 'liar']);
    expect(urls(scanOrder([node('a', 100), node('liar', 102), node('c', 100)], 'a'))).toEqual(['a', 'liar', 'c']);
  });

  it('keeps the order when every node is at about the same height', () => {
    expect(urls(scanOrder([node('a', 100), node('b', 100)], undefined))).toEqual(['a', 'b']);
    expect(urls(scanOrder([node('a', 5)], 'a'))).toEqual(['a']);
  });
});
