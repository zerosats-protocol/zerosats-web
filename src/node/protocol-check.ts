import {
  ProtocolValueError,
  assertNodeStatusMatchesProtocol,
  assertStatusViewMatchesProtocol,
  protocolDestinations,
} from 'zerosats-validator/consensus/browser';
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
