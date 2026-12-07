import * as consensusParams from 'zerosats-validator/consensus/params';

// The /params answer a node gives: every exported constant (no functions), BigInt as decimal strings at any depth.
export function nodeParamsView(): Record<string, unknown> {
  const constants = Object.fromEntries(Object.entries(consensusParams).filter(([, value]) => typeof value !== 'function'));
  return JSON.parse(JSON.stringify(constants, (_key, value: unknown) => (typeof value === 'bigint'
    ? value.toString()
    : value)));
}
