import { describe, expect, it } from 'vitest';
import { approximateWait, mintEnded, mintStartState } from '../src/mint/mint-start';

describe('mint start state', () => {
  it('reports an unannounced height', () => {
    expect(mintStartState(null, 100)).toEqual({ status: 'unannounced' });
  });

  it('reports the countdown in blocks', () => {
    expect(mintStartState(105, 100)).toEqual({ status: 'waiting', blocksLeft: 4 });
  });

  it('opens when the next block is the start height', () => {
    expect(mintStartState(101, 100)).toEqual({ status: 'open' });
  });

  it('opens after the start height', () => {
    expect(mintStartState(100, 100)).toEqual({ status: 'open' });
  });
});

describe('approximate wait', () => {
  it('reads minutes, then hours, then days', () => {
    expect(approximateWait(90)).toEqual({ unit: 'minutes', value: 90 });
    expect(approximateWait(500)).toEqual({ unit: 'hours', value: 8 });
    expect(approximateWait(4320)).toEqual({ unit: 'days', value: 3 });
  });
});

describe('mint end', () => {
  it('ends when the tip reaches the close height or every share is sold', () => {
    expect(mintEnded(329_424, 329_425, 8, 42)).toBe(false);
    expect(mintEnded(329_425, 329_425, 8, 42)).toBe(true);
    expect(mintEnded(329_426, 329_425, 8, 42)).toBe(true);
    expect(mintEnded(329_300, 329_425, 42, 42)).toBe(true);
    expect(mintEnded(329_300, null, 8, 42)).toBe(false);
  });
});
