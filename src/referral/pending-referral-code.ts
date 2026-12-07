import { decodeReferralCode } from 'zerosats-validator/consensus/browser';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

function storageKey(network: ZsatNetwork): string {
  return `zerosats.pendingReferralCode.${network}`;
}

export function getPendingReferralCode(network: ZsatNetwork): string {
  try {
    const code = localStorage.getItem(storageKey(network)) ?? '';
    if (!code.trim()) return '';
    decodeReferralCode(code, network);
    return code;
  } catch {
    return '';
  }
}

export function setPendingReferralCode(code: string, network: ZsatNetwork): boolean {
  try {
    decodeReferralCode(code, network);
    localStorage.setItem(storageKey(network), code);
    return true;
  } catch {
    return false;
  }
}

export function clearPendingReferralCode(network: ZsatNetwork): void {
  try {
    localStorage.removeItem(storageKey(network));
  } catch {
    // Storage may be disabled by the browser.
  }
}

export function readReferralCodeFromUrl(url: URL): string | null {
  if (url.hash.startsWith('#/')) {
    const hashUrl = new URL(url.hash.slice(1).split('#', 1)[0], url.origin);
    const hashCode = readReferralCodeFromUrl(hashUrl);
    if (hashCode !== null) return hashCode;
  }
  const queryCode = url.searchParams.get('ref');
  if (queryCode !== null) return queryCode;
  const match = url.pathname.match(/^\/[^/]+\/referral\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch (error) {
    return null;
  }
}

export function buildReferralShareUrl(
  origin: string,
  locale: string,
  code: string,
  routeMode: 'pathname' | 'hash',
  page: 'mint' | 'market' = 'mint',
): string {
  const path = `/${locale}/${page}?ref=${encodeURIComponent(code)}`;
  return `${origin}/${routeMode === 'hash' ? `#${path}` : path.slice(1)}`;
}

// The address bar for the same page without the ?ref= parameter (in the route's own query for hash routing), or null
// when the URL carries no such parameter. The code is already kept in storage, so it need not stay in the link.
export function removeReferralFromUrl(url: URL): string | null {
  const queryUrl = new URL(url.href);
  const hadQueryRef = queryUrl.searchParams.has('ref');
  queryUrl.searchParams.delete('ref');
  let hash = queryUrl.hash;
  let hadHashRef = false;
  if (hash.startsWith('#/')) {
    const hashUrl = new URL(hash.slice(1), url.origin);
    if (hashUrl.searchParams.has('ref')) {
      hadHashRef = true;
      hashUrl.searchParams.delete('ref');
      hash = `#${hashUrl.pathname}${hashUrl.search}${hashUrl.hash}`;
    }
  }
  if (!hadQueryRef && !hadHashRef) return null;
  return `${queryUrl.pathname}${queryUrl.search}${hash}`;
}
