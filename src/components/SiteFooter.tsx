import type { Locale } from '../i18n';
import type { Translator } from '../pages/page-types';
import { routeHref } from '../routing';
import { IS_DEMO_BUILD } from '../build-mode';
import { LogoMark } from './LogoMark';
import { isNodeDataSource } from '../api/node-data-source';
import { copyText } from '../format/copy-text';

type SiteFooterProps = {
  locale: Locale;
  t: Translator;
  navigate: (page: string) => void;
  artifactHash: string;
  nodeOnline: boolean;
  // Every node is caught up with Bitcoin and waits for the mint start: not offline.
  waitingForStart?: boolean;
};

export function footerStatusKey(input: { nodesMode: boolean; nodeOnline: boolean; waitingForStart: boolean }): string {
  if (!input.nodesMode) return 'common.online';
  if (input.waitingForStart) return 'common.waitingForMintStart';
  return input.nodeOnline ? 'common.nodeOnline' : 'common.offline';
}

export function SiteFooter({ locale, t, navigate, artifactHash, nodeOnline, waitingForStart }: SiteFooterProps) {
  const copyHash = async () => {
    await copyText(artifactHash);
  };

  return (
    <footer class="site-footer">
      <div class="footer-top">
        <div class="footer-brand">
          <a
            class="brand"
            href={routeHref(`/${locale}`)}
            onClick={(event) => {
              event.preventDefault();
              navigate('home');
            }}
            aria-label={t('brand.name')}
          >
            <span class="brand-word">
              ZER<span class="brand-o"><LogoMark className="logo-small" size={19} /></span>SATS
            </span>
          </a>
          <p>{t('brand.tagline')}</p>
        </div>
        <div class="footer-column">
          <h2>{t('common.participate')}</h2>
          <FooterLink label={t('common.runNode')} onClick={() => navigate('node')} />
          <FooterLink label={t('nav.docs')} onClick={() => navigate('docs')} />
          <FooterLink label={t('common.referral')} onClick={() => navigate('referral')} />
        </div>
        <div class="footer-column footer-status">
          <h2>{t('common.networkStatus')}</h2>
          <p><i />{t(footerStatusKey({
            nodesMode: isNodeDataSource, nodeOnline, waitingForStart: waitingForStart === true,
          }))}</p>
          <FooterLink label={t('common.networkStatus')} onClick={() => navigate('status')} />
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ZEROSATS · ZSAT</span>
        <button class="hash-button" onClick={copyHash}>
          <span>{IS_DEMO_BUILD ? t('common.previewBuild') : t('common.hash')}</span>
          <code>{artifactHash.slice(0, 12)}</code>
        </button>
      </div>
    </footer>
  );
}

function FooterLink(props: { label: string; onClick: () => void }) {
  return (
    <button onClick={props.onClick}>
      {props.label}<span>↗</span>
    </button>
  );
}
