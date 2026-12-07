import { rm } from 'node:fs/promises';
import { stopChildProcess, stopProcessesThenRemove } from './regtest-utils';
import type { RegtestNode } from './regtest-node';
import { stopRegtestNode } from './regtest-node';
import type { ChildProcess } from 'node:child_process';

export async function stopRegtestResources(options: {
  node: RegtestNode | null;
  bitcoind: ChildProcess | null;
  stopBitcoindRpc: () => Promise<unknown>;
  datadir: string;
}) {
  await stopProcessesThenRemove(
    () => stopRegtestNode(options.node),
    async () => {
      if (options.bitcoind) await stopChildProcess(options.bitcoind, 'bitcoind', options.stopBitcoindRpc);
    },
    async () => {
      if (options.datadir) await rm(options.datadir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  );
}
