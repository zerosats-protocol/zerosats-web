// The /params check of a node, loaded with the first node answer (node-response-validation.ts) rather than with the
// page: it needs every constant of the validator's params entry. No node is accepted before it has passed.
import * as consensusParams from 'zerosats-validator/consensus/params';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { BTC_10PCT, allowedMintReferralModes, mintEconomics, type MintReferralMode } from '../mint/referral-mode';
import type { ProtocolCheckResult } from './protocol-check';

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
// regtest by configuration) also accepts those values; signet accepts only the original ones. A table with one entry
// per network (address prefixes, MINT and market parameters) is compared at this network's entry: a node release that
// adds a network, or changes another one, still matches a site of the release before it.
export function checkNodeParams(params: unknown, network: ZsatNetwork): ProtocolCheckResult {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { ok: false, code: 'STATUS_VIEW_MISMATCH', field: 'params' };
  }
  const received = params as Record<string, unknown>;
  let firstMismatch = 'params';
  for (const mode of allowedMintReferralModes(network)) {
    const field = paramsMismatch(received, expectedParams(mode), network);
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

// The entry of `network` in a table keyed by network name; any other value as it is.
function ownEntry(value: unknown, network: ZsatNetwork): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const names = Object.keys(value);
  const isNetworkTable = names.includes('mainnet') && names.includes('signet') && names.includes('regtest');
  return isNetworkTable ? { [network]: (value as Record<string, unknown>)[network] ?? null } : value;
}

function paramsMismatch(received: Record<string, unknown>, expected: Record<string, unknown>,
  network: ZsatNetwork): string | null {
  const names = [...new Set([...Object.keys(expected), ...Object.keys(received)])].sort();
  for (const name of names) {
    if (!(name in expected) || !(name in received)
      || canonicalJson(ownEntry(received[name], network)) !== canonicalJson(ownEntry(expected[name], network))) {
      return `params.${name}`;
    }
  }
  return null;
}
