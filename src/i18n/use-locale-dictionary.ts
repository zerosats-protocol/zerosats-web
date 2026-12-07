import { useEffect, useState } from 'preact/hooks';
import type { Locale } from './index';
import { loadLocale } from './index';

export function useLocaleDictionary(locale: Locale): void {
  const [, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void loadLocale(locale).then(() => {
      if (active) setVersion((version) => version + 1);
    });
    return () => {
      active = false;
    };
  }, [locale]);
}
