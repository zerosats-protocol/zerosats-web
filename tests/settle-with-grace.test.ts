import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STILL_WAITING, settleWithGrace } from '../src/api/settle-with-grace';

const answerAfter = <T>(delayMs: number, value: T) => new Promise<T>((resolve) => {
  setTimeout(() => resolve(value), delayMs);
});
const isAnswer = (value: string) => value !== 'failed';

describe('waiting for the other nodes after the first answer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('takes an answer that comes 999 ms after the first one, not one that comes 1,001 ms after it', async () => {
    const justInTime = settleWithGrace([answerAfter(200, 'node 1'), answerAfter(1_199, 'node 2')], 1_000, isAnswer);
    await vi.advanceTimersByTimeAsync(1_199);
    await expect(justInTime).resolves.toEqual(['node 1', 'node 2']);

    const tooLate = settleWithGrace([answerAfter(200, 'node 1'), answerAfter(1_201, 'node 2')], 1_000, isAnswer);
    await vi.advanceTimersByTimeAsync(1_201);
    await expect(tooLate).resolves.toEqual(['node 1', STILL_WAITING]);
  });

  it('starts no grace period on a failure, so a fast failure waits for the node that answers', async () => {
    const settled = settleWithGrace([answerAfter(10, 'failed'), answerAfter(5_000, 'node 2')], 1_000, isAnswer);
    await vi.advanceTimersByTimeAsync(4_999);
    let done = false;
    void settled.then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(settled).resolves.toEqual(['failed', 'node 2']);
  });

  it('answers at once when there is nothing to wait for', async () => {
    await expect(settleWithGrace([], 1_000, isAnswer)).resolves.toEqual([]);
  });
});
