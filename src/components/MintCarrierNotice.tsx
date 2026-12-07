import { LineTailText } from './LineTailText';

export function MintCarrierNotice({ locale, t }: {
  locale: string;
  t: (key: string) => string;
}) {
  return <p class="form-note"><LineTailText text={t('mint.unconfirmedCarrierNotice')} locale={locale} /></p>;
}
