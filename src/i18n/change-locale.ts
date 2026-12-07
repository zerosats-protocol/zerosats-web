import type { Locale } from './index';
import { localizedRoute, navigateToRoute } from '../routing';

export function changeLocalePath(next: Locale, pathname: string, anchor: string | null = null): void {
  navigateToRoute(localizedRoute(pathname, next), false, anchor);
}
