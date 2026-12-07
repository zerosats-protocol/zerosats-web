import { readFile } from 'node:fs/promises';
import type { ChildProcess } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { resolve } from 'node:path';
import { validator } from './regtest-paths';

// The claim-owner verification key for the dev-only proof benchmark (/bench/claim); its wasm and zkey come from the
// sha256-pinned /proof-assets files like every other prover.
export function createVerificationKeyHandler() {
  return async (request: any, response: any) => {
    if (request.url !== '/claim-owner.vkey.json') {
      response.statusCode = 404;
      response.end();
      return;
    }
    try {
      const bytes = await readFile(resolve(validator, 'build/claim-owner/verification_key.json'));
      response.setHeader('cache-control', 'no-store');
      response.setHeader('content-type', 'application/json');
      response.end(bytes);
    } catch {
      response.statusCode = 503;
      response.end('The claim-owner verification key is missing from the validator build.');
    }
  };
}

export async function readBody(request: any): Promise<any> {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 4 * 1024 * 1024) throw new RangeError('request body too large');
  }
  return body ? JSON.parse(body) : {};
}

export async function findFreePort() {
  const server = createNetServer();
  await new Promise<void>((resolveListen, reject) => server.once('error', reject).listen(0, '127.0.0.1',
    resolveListen));
  const port = (server.address() as { port: number }).port;
  await new Promise<void>(resolveClose => server.close(() => resolveClose()));
  return port;
}

// Ledger records hold BigInt amounts; the browser receives them as decimal strings.
export function jsonSafe(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_key, entry) => (typeof entry === 'bigint' ? entry.toString() : entry)));
}

export const STOP_GRACE_MS = 15_000;
export const STOP_TIMEOUT_MS = 10_000;

// Resolves true once the process has exited, false when it is still running after timeoutMs.
export function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolveWait) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolveWait(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolveWait(true);
    };
    child.once('exit', onExit);
    if (hasExited(child)) onExit();
  });
}

export async function stopChildProcess(
  child: ChildProcess,
  processName: string,
  requestGracefulStop?: () => Promise<unknown>,
  timeoutMs = STOP_TIMEOUT_MS,
) {
  if (hasExited(child)) return;
  if (requestGracefulStop) {
    try {
      await requestGracefulStop();
    } catch {
      child.kill('SIGTERM');
    }
  } else {
    child.kill('SIGTERM');
  }
  if (await waitForExit(child, timeoutMs)) return;
  child.kill('SIGTERM');
  if (await waitForExit(child, timeoutMs)) return;
  child.kill('SIGKILL');
  if (await waitForExit(child, timeoutMs)) return;
  throw new Error(`${processName} PID ${child.pid ?? 'unknown'} did not exit after SIGKILL`);
}

export async function stopProcessesThenRemove(
  stopNode: () => Promise<void>,
  stopBitcoin: () => Promise<void>,
  removeDatadir: () => Promise<void>,
) {
  await stopNode();
  await stopBitcoin();
  await removeDatadir();
}

export function createIdempotentCleanup(cleanup: () => Promise<void>) {
  let cleanupPromise: Promise<void> | null = null;
  return () => {
    cleanupPromise ??= cleanup();
    return cleanupPromise;
  };
}

function hasExited(child: ChildProcess) {
  return child.exitCode !== null || child.signalCode !== null;
}
