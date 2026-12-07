import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  createIdempotentCleanup,
  stopChildProcess,
  stopProcessesThenRemove,
} from '../src/server/regtest-utils';

class FakeChild extends EventEmitter {
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  pid = 4321;
  signals: NodeJS.Signals[] = [];
  ignoreSignals = false;

  kill(signal: NodeJS.Signals) {
    this.signals.push(signal);
    if (signal === 'SIGKILL' && !this.ignoreSignals) {
      this.signalCode = signal;
      this.emit('exit', null, signal);
    }
    return true;
  }
}

describe('regtest process cleanup', () => {
  it('stops node-api before bitcoind and removes the datadir afterward', async () => {
    const operations: string[] = [];
    await stopProcessesThenRemove(
      async () => { operations.push('node-api exited'); },
      async () => { operations.push('bitcoind exited'); },
      async () => { operations.push('datadir removed'); },
    );
    expect(operations).toEqual(['node-api exited', 'bitcoind exited', 'datadir removed']);
  });

  it('starts cleanup once when called repeatedly', async () => {
    let callCount = 0;
    const stop = createIdempotentCleanup(async () => { callCount += 1; });
    const first = stop();
    const second = stop();
    await Promise.all([first, second]);
    expect(callCount).toBe(1);
    expect(first).toBe(second);
  });

  it('sends SIGKILL after two bounded waits and reports the stuck PID', async () => {
    const child = new FakeChild();
    child.ignoreSignals = true;
    await expect(stopChildProcess(child as unknown as ChildProcess, 'node-api', undefined, 5))
      .rejects.toThrow('node-api PID 4321 did not exit after SIGKILL');
    expect(child.signals).toEqual(['SIGTERM', 'SIGTERM', 'SIGKILL']);
  });

  it('tries the RPC stop before SIGTERM and waits for normal exit', async () => {
    const child = new FakeChild();
    const operations: string[] = [];
    const rpcStop = async () => {
      operations.push('RPC stop');
      setTimeout(() => {
        child.exitCode = 0;
        child.emit('exit', 0, null);
      }, 0);
    };
    await stopChildProcess(child as unknown as ChildProcess, 'bitcoind', rpcStop, 50);
    expect(operations).toEqual(['RPC stop']);
    expect(child.signals).toEqual([]);
    expect(child.exitCode).toBe(0);
  });
});
