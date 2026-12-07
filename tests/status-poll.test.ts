import { afterEach, expect, test, vi } from 'vitest';
import { startStatusPolling } from '../src/pages/status-poll';

afterEach(() => vi.useRealTimers());

test('refreshes after each completed read and recovers after a failed read', async () => {
  vi.useFakeTimers();
  const load = vi.fn()
    .mockResolvedValueOnce(840_000)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(840_001);
  const success = vi.fn();
  const failure = vi.fn();
  const stop = startStatusPolling(load, success, failure, 15_000);
  await Promise.resolve();
  expect(success).toHaveBeenCalledWith(840_000);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(failure).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(success).toHaveBeenLastCalledWith(840_001);
  expect(load).toHaveBeenCalledTimes(3);
  stop();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(load).toHaveBeenCalledTimes(3);
});

test('ignores a response after the page stops polling', async () => {
  let resolve!: (value: number) => void;
  const load = () => new Promise<number>((done) => { resolve = done; });
  const success = vi.fn();
  const stop = startStatusPolling(load, success, vi.fn(), 15_000);
  stop();
  resolve(840_000);
  await Promise.resolve();
  expect(success).not.toHaveBeenCalled();
});

test('does not overlap a slow node read with another request', async () => {
  vi.useFakeTimers();
  let resolve!: (value: number) => void;
  const load = vi.fn()
    .mockImplementationOnce(() => new Promise<number>((done) => { resolve = done; }))
    .mockResolvedValueOnce(840_001);
  const stop = startStatusPolling(load, vi.fn(), vi.fn(), 15_000);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(load).toHaveBeenCalledTimes(1);
  resolve(840_000);
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(load).toHaveBeenCalledTimes(2);
  stop();
});
