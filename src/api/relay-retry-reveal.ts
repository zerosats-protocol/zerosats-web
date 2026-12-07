import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { isRelayQuoteId, isTxid } from './relay-identifiers';

export async function retryRelayReveal(input: {
  nodeUrl: string;
  network: ZsatNetwork;
  quoteId: string;
  fetchImpl?: typeof fetch;
}): Promise<{ commitTxid: string; revealTxid: string }> {
  const url = new URL(input.nodeUrl);
  // L2: the retry carries the quote id that releases a signed transaction, so it goes over HTTPS only; plain HTTP is
  // allowed for a regtest node on this machine.
  const localRegtest = input.network === 'regtest' && url.protocol === 'http:'
    && (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]');
  if ((url.protocol !== 'https:' && !localRegtest) || url.username || url.password
    || url.search || url.hash || url.pathname !== '/') {
    throw Object.assign(new Error('invalid relay node URL'), { code: 'RELAY_RESPONSE_INVALID' });
  }
  if (!isRelayQuoteId(input.quoteId)) {
    throw Object.assign(new Error('invalid relay quote ID'), { code: 'RELAY_RESPONSE_INVALID' });
  }
  const response = await (input.fetchImpl ?? fetch)(new URL('/relay/retry-reveal', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quoteId: input.quoteId }),
  });
  const bodyText = await response.text();
  if (new TextEncoder().encode(bodyText).length > 2048) {
    throw Object.assign(new Error('relay response is too large'), { code: 'RELAY_RESPONSE_INVALID' });
  }
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    throw Object.assign(new Error('relay response is invalid JSON'), { code: 'RELAY_RESPONSE_INVALID' });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw Object.assign(new Error('relay response is not an object'), { code: 'RELAY_RESPONSE_INVALID' });
  }
  const result = body as Record<string, unknown>;
  if (!response.ok) {
    const error = result.error;
    const rawCode = typeof error === 'object' && error !== null && 'code' in error
      ? error.code : null;
    const code = typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(rawCode)
      ? rawCode : 'RELAY_RETRY_FAILED';
    throw Object.assign(new Error('relay reveal retry was refused'), { code });
  }
  if (Object.keys(result).some((key) => key !== 'commitTxid' && key !== 'revealTxid')
    || !isTxid(result.commitTxid) || !isTxid(result.revealTxid)) {
    throw Object.assign(new Error('relay retry returned invalid transaction IDs'), { code: 'RELAY_RESPONSE_INVALID' });
  }
  return { commitTxid: result.commitTxid, revealTxid: result.revealTxid };
}
