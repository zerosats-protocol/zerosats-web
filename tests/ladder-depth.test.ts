import { describe, expect, it } from 'vitest';
import { LADDER_DEPTH_STEPS, ladderDepthSteps } from '../src/market/ladder-depth';

describe('price ladder depth bars', () => {
  it('scales every level against the deepest visible level, rounding up', () => {
    const steps = ladderDepthSteps([34, 36, 38, 40], { 34: '1000', 36: '500', 38: '1', 40: '0' });
    expect(steps).toEqual({ 34: LADDER_DEPTH_STEPS, 36: 5, 38: 1, 40: 0 });
  });

  it('draws no bar for missing or malformed amounts, or when nothing is available', () => {
    expect(ladderDepthSteps([34, 36], { 34: 'x', 36: '-5' })).toEqual({ 34: 0, 36: 0 });
    expect(ladderDepthSteps([34, 36], {})).toEqual({ 34: 0, 36: 0 });
  });

  it('keeps amounts beyond the safe integer range exact', () => {
    const steps = ladderDepthSteps([1, 2], { 1: '90071992547409930000', 2: '45035996273704965000' });
    expect(steps).toEqual({ 1: 10, 2: 5 });
  });
});
