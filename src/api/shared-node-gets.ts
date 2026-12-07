import { NodeApiError } from './node-client-errors';

// fullCheck: the caller is a check a transaction may rely on (node-pool.ts without graceMs).
export interface NodeReadOptions { fullCheck?: boolean }

// The node did not answer: connection failures, timeouts and 5xx answers, after the client's own retries.
export function isTransportFailure(error: unknown): boolean {
  if (!(error instanceof NodeApiError)) return false;
  return error.code === 'OFFLINE' || error.code === 'TIMEOUT' || (error.status !== undefined && error.status >= 500);
}

// Callers asking a node for a path while it is in flight share that request and its answer. The nodes speak HTTP/1.1,
// so a browser opens at most six connections to each: duplicates would queue there, and time out while they wait.
// A full check that joined a request started earlier, which then fails because the node did not answer, asks once
// more with a request of its own: an earlier request near the end of its retries must not decide on its own that a
// node is out of a check a transaction relies on (Fable review 2026-11-25, C5).
export class SharedNodeGets {
  private readonly inFlight = new Map<string, Promise<unknown>>();
  get(path: string, start: () => Promise<unknown>, options: NodeReadOptions = {}): Promise<unknown> {
    const pending = this.inFlight.get(path);
    if (pending === undefined) return this.startShared(path, start);
    if (!options.fullCheck) return pending;
    return pending.catch((error: unknown) => {
      if (!isTransportFailure(error)) throw error;
      return this.inFlight.get(path) ?? this.startShared(path, start);
    });
  }
  private startShared(path: string, start: () => Promise<unknown>): Promise<unknown> {
    const request = start().finally(() => this.inFlight.delete(path));
    this.inFlight.set(path, request);
    return request;
  }
}
