// The formats this page accepts for a relay node's quote id and the transaction ids it returns, in one place for the
// quote check, the relayed submission and the reveal retry.
const RELAY_QUOTE_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const TXID = /^[0-9a-f]{64}$/;

export function isRelayQuoteId(value: unknown): value is string {
  return typeof value === 'string' && RELAY_QUOTE_ID.test(value);
}

export function isTxid(value: unknown): value is string {
  return typeof value === 'string' && TXID.test(value);
}
