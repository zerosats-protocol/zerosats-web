import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { isRelayQuoteId } from './relay-identifiers';

function relayCancelError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

function cancelEndpoint(nodeUrl: string, network: ZsatNetwork): URL {
  const url = new URL(nodeUrl);
  const localRegtest = network === 'regtest' && url.protocol === 'http:'
    && (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]');
  if ((url.protocol !== 'https:' && !localRegtest) || url.username || url.password
    || url.search || url.hash || url.pathname !== '/') {
    throw relayCancelError('RELAY_RESPONSE_INVALID', 'invalid relay node URL');
  }
  return new URL('/relay/cancel', url);
}

async function boundedResponseText(response: Response): Promise<string> {
  if (!response.body) throw relayCancelError('RELAY_RESPONSE_INVALID', 'relay response has no body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > 2048) {
        await reader.cancel();
        throw relayCancelError('RELAY_RESPONSE_INVALID', 'relay cancellation response is too large');
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    if (error instanceof TypeError) {
      throw relayCancelError('RELAY_RESPONSE_INVALID', 'invalid relay cancellation response encoding');
    }
    throw error;
  }
}

export async function cancelUnusedRelayQuote(input: {
  nodeUrl: string;
  network: ZsatNetwork;
  quoteId: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  if (!isRelayQuoteId(input.quoteId)) {
    throw relayCancelError('RELAY_RESPONSE_INVALID', 'invalid relay quote ID');
  }
  const endpoint = cancelEndpoint(input.nodeUrl, input.network);
  // A node that never answers must not hold the confirmation dialog: the wait ends after 15 seconds.
  const response = await (input.fetchImpl ?? fetch)(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quoteId: input.quoteId }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw relayCancelError('RELAY_CANCEL_FAILED', 'relay node did not answer the cancellation');
  });
  const bodyText = await boundedResponseText(response);
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    throw relayCancelError('RELAY_RESPONSE_INVALID', 'invalid relay cancellation response');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw relayCancelError('RELAY_RESPONSE_INVALID', 'invalid relay cancellation response');
  }
  const result = body as Record<string, unknown>;
  if (!response.ok) {
    const error = result.error;
    const rawCode = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
    const code = typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(rawCode)
      ? rawCode : 'RELAY_CANCEL_FAILED';
    throw relayCancelError(code, 'relay quote cancellation was refused');
  }
  if (Object.keys(result).length !== 1 || result.cancelled !== true) {
    throw relayCancelError('RELAY_RESPONSE_INVALID', 'relay cancellation was not confirmed');
  }
}
