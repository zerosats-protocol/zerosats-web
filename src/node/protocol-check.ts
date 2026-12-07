import {
  ProtocolValueError,
  assertNodeStatusMatchesProtocol,
  assertStatusViewMatchesProtocol,
  protocolDestinations,
} from 'zerosats-validator/consensus/browser';
import * as consensusParams from 'zerosats-validator/consensus/params';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

export type ProtocolCheckResult =
  | { ok: true }
  | { ok: false; code: 'STATUS_VIEW_MISMATCH' | 'PROTOCOL_VALUE_UNSET'; field: string };

export function checkNodeProtocolData(statusView: unknown, network: ZsatNetwork): ProtocolCheckResult {
  return runProtocolCheck(() => assertStatusViewMatchesProtocol(statusView, network), network);
}

// A node's own /status: network, destinations and proof-key hashes must equal the built-in protocol values.
export function checkNodeStatus(nodeStatus: unknown, network: ZsatNetwork): ProtocolCheckResult {
  return runProtocolCheck(() => assertNodeStatusMatchesProtocol(nodeStatus, network), network);
}

function runProtocolCheck(assertion: () => void, network: ZsatNetwork): ProtocolCheckResult {
  try {
    assertion();
    const unsetField = Object.entries(protocolDestinations(network)).find(([, value]) => value === null)?.[0];
    if (unsetField) return { ok: false, code: 'PROTOCOL_VALUE_UNSET', field: unsetField };
    return { ok: true };
  } catch (error) {
    if (error instanceof ProtocolValueError
      && (error.code === 'STATUS_VIEW_MISMATCH' || error.code === 'PROTOCOL_VALUE_UNSET')) {
      return { ok: false, code: error.code, field: error.field };
    }
    throw error;
  }
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === 'bigint') return item.toString();
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item as Record<string, unknown>)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
  });
}

export function checkNodeParams(params: unknown): ProtocolCheckResult {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { ok: false, code: 'STATUS_VIEW_MISMATCH', field: 'params' };
  }
  const received = params as Record<string, unknown>;
  const expected = Object.fromEntries(Object.entries(consensusParams)
    .filter(([, value]) => typeof value !== 'function'));
  const names = [...new Set([...Object.keys(expected), ...Object.keys(received)])].sort();
  for (const name of names) {
    if (!(name in expected) || !(name in received)
      || canonicalJson(received[name]) !== canonicalJson(expected[name])) {
      return { ok: false, code: 'STATUS_VIEW_MISMATCH', field: `params.${name}` };
    }
  }
  return { ok: true };
}
