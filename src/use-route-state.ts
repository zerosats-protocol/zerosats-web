import { useEffect, useState } from 'preact/hooks';
import { getLocaleFromPath, resolveInitialLocale, type Locale } from './i18n';
import { currentRoute } from './routing';

export function useRouteState() {
  const [pathname, setPathname] = useState(currentRoute());
  const [locale, setLocale] = useState<Locale>(() => resolveInitialLocale(
    pathname,
    localStorage.getItem('zerosats.locale'),
    navigator.languages ?? [navigator.language],
  ));
  const routedLocale = getLocaleFromPath(pathname);

  useEffect(() => {
    const updateRoute = () => {
      const nextPathname = currentRoute();
      setPathname(nextPathname);
      const nextLocale = getLocaleFromPath(nextPathname);
      if (nextLocale) setLocale(nextLocale);
    };
    window.addEventListener('popstate', updateRoute);
    window.addEventListener('hashchange', updateRoute);
    return () => {
      window.removeEventListener('popstate', updateRoute);
      window.removeEventListener('hashchange', updateRoute);
    };
  }, []);

  return { pathname, setPathname, locale, setLocale, routedLocale };
}
