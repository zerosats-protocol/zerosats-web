// What a check reports for a node that had not answered when the check stopped waiting for it.
export const STILL_WAITING = Symbol('still waiting');

// Waits for every promise, or until graceMs after the first answer that startsGrace accepts, whichever comes first;
// the promises still pending then report STILL_WAITING. A failed node's answer should start no grace period, so one
// fast failure never cuts a check short. The promises must not reject: each node's check catches its own errors.
export function settleWithGrace<T>(
  promises: readonly Promise<T>[],
  graceMs: number,
  startsGrace: (value: T) => boolean,
): Promise<Array<T | typeof STILL_WAITING>> {
  return new Promise((resolve) => {
    const results: Array<T | typeof STILL_WAITING> = promises.map(() => STILL_WAITING);
    let pending = promises.length;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(graceTimer);
      resolve([...results]);
    };
    if (pending === 0) finish();
    promises.forEach((promise, index) => {
      void promise.then((value) => {
        if (finished) return;
        results[index] = value;
        pending -= 1;
        if (pending === 0) finish();
        else if (startsGrace(value) && graceTimer === undefined) graceTimer = setTimeout(finish, graceMs);
      });
    });
  });
}
