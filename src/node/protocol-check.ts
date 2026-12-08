import {
  ProtocolValueError,
  assertNodeStatusMatchesProtocol,
  assertStatusViewMatchesProtocol,
  protocolDestinations,
} from 'zerosats-validator/consensus/browser';
import * as consensusParams from 'zerosats-validator/consensus/params';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { BTC_10PCT, allowedMintReferralModes, mintEconomics, type MintReferralMode } from '../mint/referral-mode';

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

// A node's /params must equal this build's consensus constants. A node on the "btc-10pct" MINT rule reports that
// rule's share size and referral reward instead (validator paramsView), so a network that may run it (mainnet, and
// regtest by configuration) also accepts those values; signet accepts only the original ones.
export function checkNodeParams(params: unknown, network: ZsatNetwork): ProtocolCheckResult {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { ok: false, code: 'STATUS_VIEW_MISMATCH', field: 'params' };
  }
  const received = params as Record<string, unknown>;
  let firstMismatch = 'params';
  for (const mode of allowedMintReferralModes(network)) {
    const field = paramsMismatch(received, expectedParams(mode));
    if (field === null) return { ok: true };
    if (mode === allowedMintReferralModes(network)[0]) firstMismatch = field;
  }
  return { ok: false, code: 'STATUS_VIEW_MISMATCH', field: firstMismatch };
}

function expectedParams(mode: MintReferralMode): Record<string, unknown> {
  const constants = Object.fromEntries(Object.entries(consensusParams)
    .filter(([, value]) => typeof value !== 'function'));
  if (mode !== BTC_10PCT) return constants;
  const economics = mintEconomics(mode);
  return { ...constants, ZSAT_PER_SHARE: economics.zsatPerShare, ATOMIC_PER_SHARE: economics.atomicPerShare,
    MINT_BASE_SATS_PER_SHARE: economics.baseSatsPerShare,
    REFERRAL_REWARD_ATOMIC_PER_SHARE: economics.referralRewardAtomicPerShare };
}

function paramsMismatch(received: Record<string, unknown>, expected: Record<string, unknown>): string | null {
  const names = [...new Set([...Object.keys(expected), ...Object.keys(received)])].sort();
  for (const name of names) {
    if (!(name in expected) || !(name in received)
      || canonicalJson(received[name]) !== canonicalJson(expected[name])) {
      return `params.${name}`;
    }
  }
  return null;
}

