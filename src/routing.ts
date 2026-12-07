import type { Locale } from './i18n';

export type RouteMode = 'pathname' | 'hash';

export const routeMode: RouteMode = import.meta.env.VITE_ZSAT_ROUTER_MODE === 'hash' ? 'hash' : 'pathname';
let pendingAnchor: string | null = null;

export function parseHashRoute(hash: string): string {
  const route = hash.startsWith('#') ? hash.slice(1) : hash;
  const pathname = route.split('#', 1)[0];
  return pathname.startsWith('/') ? pathname : '/';
}

export function parseHashAnchor(hash: string): string | null {
  const anchor = hash.split('#').slice(2).join('#');
  return anchor === '' ? null : anchor;
}

export function formatHashRoute(pathname: string, anchor: string | null = null): string {
  const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return anchor ? `#${normalizedPath}#${anchor}` : `#${normalizedPath}`;
}

export function currentRoute(): string {
  return routeMode === 'hash' ? parseHashRoute(location.hash) : location.pathname;
}

export function routeHref(pathname: string): string {
  return routeMode === 'hash' ? formatHashRoute(pathname) : pathname;
}

export function navigateToRoute(pathname: string, replace = false, anchor: string | null = null): void {
  pendingAnchor = anchor;
  if (routeMode === 'hash') {
    location.hash = formatHashRoute(pathname, anchor);
    return;
  }
  const method = replace ? 'replaceState' : 'pushState';
  const destination = anchor ? `${pathname}#${anchor}` : pathname;
  history[method]({}, '', destination);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function consumePendingAnchor(): string | null {
  const anchor = pendingAnchor;
  pendingAnchor = null;
  return anchor;
}

const LOCALE_SEGMENT = /^[a-z]{2}(?:-[A-Z]{2})?$/;

// The page part of a path: the same for every language, so switching language keeps the page and its state.
export function routeWithoutLocale(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length > 0 && LOCALE_SEGMENT.test(parts[0])) parts.shift();
  return `/${parts.join('/')}`;
}

export function localizedRoute(pathname: string, locale: Locale): string {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length > 0 && LOCALE_SEGMENT.test(parts[0])) {
    parts[0] = locale;
  } else {
    parts.unshift(locale);
  }
  return `/${parts.join('/')}`;
}

export function legacyWalletRedirect(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  return parts.length === 2 && parts[1] === 'wallet' ? `/${parts[0]}` : null;
}
