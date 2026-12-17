import type { ComponentChildren } from 'preact';
import { ATOMIC_PER_ZSAT, STATUS_DIGEST_INTERVAL_BLOCKS } from 'zerosats-validator/consensus/params';
import type { ApiNetworkStatus } from '../api';
import type { NodeDigestStatusView } from '../api/node-client';
import type { Locale } from '../i18n';
import { formatApproximateWait } from '../mint/format-approximate-wait';
import { getCirculatingAtomic } from './status-math';
import type { Translator } from './page-types';
import { DigestWarnings, getDigestWarningCodes } from '../components/DigestWarnings';
import { DisplayNodeCoverage } from '../components/DisplayNodeCoverage';
import { LineTailText } from '../components/LineTailText';
import { getDigestErrorCopy } from './digest-error-copy';
import { copyText } from '../format/copy-text';

type StatusSectionProps = {
  status: ApiNetworkStatus;
  locale: Locale;
  t: Translator;
};

type StatusRowProps = {
  label: string;
  value: string;
  t: Translator;
  copyValue?: string;
};

function StatusRow({ label, value, t, copyValue }: StatusRowProps) {
  const copy = async () => {
    if (copyValue !== undefined) await copyText(copyValue);
  };

  return <div class="status-row">
    <span>{label}</span>
    <strong class={copyValue === undefined ? undefined : 'sensitive-identifier'}>{value}</strong>
    {copyValue !== undefined && <button class="button button-quiet status-copy"
      onClick={() => void copy()}>{t('statusPage.copy')}</button>}
  </div>;
}

function StatusSection({ title, children }: { title: string; children: ComponentChildren }) {
  return <section class="status-section">
    <h2>{title}</h2>
    <div class="status-rows">{children}</div>
  </section>;
}

function formatAtomic(amountAtomic: bigint, locale: Locale): string {
  const wholeZsat = amountAtomic / ATOMIC_PER_ZSAT;
  const fractionalAtomic = (amountAtomic % ATOMIC_PER_ZSAT)
    .toString()
    .padStart(ATOMIC_PER_ZSAT.toString().length - 1, '0')
    .replace(/0+$/, '');
  const formattedWhole = wholeZsat.toLocaleString(locale);
  return fractionalAtomic ? `${formattedWhole}.${fractionalAtomic} ZSAT` : `${formattedWhole} ZSAT`;
}

function formatBitcoin(amountSats: bigint, locale: Locale): string {
  // Bitcoin is defined as 100 million satoshis.
  const satsPerBitcoin = 100_000_000n;
  const wholeBitcoin = amountSats / satsPerBitcoin;
  const fractionalSats = (amountSats % satsPerBitcoin)
    .toString()
    .padStart(satsPerBitcoin.toString().length - 1, '0')
    .replace(/0+$/, '');
  return `${wholeBitcoin.toLocaleString(locale)}${fractionalSats ? `.${fractionalSats}` : ''} BTC`;
}

// A node the wallet leaves out over its rule version (excludeOutdatedNodes), or one the page stopped waiting for
// (NODE_SLOW, node-data-source.ts), named with the reason.
const NODE_RULE_WARNING_KEYS: Readonly<Record<string, string>> = {
  NODE_OUTDATED: 'statusPage.nodeOutdated',
  RULE_VERSION_UNSUPPORTED: 'statusPage.nodeRuleVersionUnsupported',
  NODE_SLOW: 'statusPage.nodeSlow',
};

export function NetworkSection({ status, locale, t }: StatusSectionProps) {
  const statusRootLabel = `${status.statusRoot.slice(0, 12)}…${status.statusRoot.slice(-8)}`;
  const divergenceWarnings = getDigestWarningCodes(status.digestConsensusRecord, status.bitcoinHeight);
  const digestDisplay = getNodeDigestStatusDisplay(status.nodeDigest, t, locale);
  return <StatusSection title={t('statusPage.network')}>
    <StatusRow t={t} label={t('statusPage.bitcoinHeight')}
      value={`#${status.bitcoinHeight.toLocaleString(locale)}`} />
    {digestDisplay !== null && <StatusRow t={t} label={t('statusPage.nodeDigest')} value={digestDisplay} />}
    {status.nodeWarnings?.map((warning) => <p class="market-disabled-note" role="alert"
      key={`${warning.url}-${warning.code}-${warning.field ?? ''}`}>
      {warning.code === 'STATUS_VIEW_MISMATCH' && warning.field
        ? t('errors.statusViewMismatch', { field: warning.field })
        : warning.code === 'NODE_DISAGREEMENT'
          ? t('statusPage.nodeDisagreement')
          : warning.code === 'NODE_SYNCING' && warning.url === ''
          ? t('network.nodeSyncing')
          : NODE_RULE_WARNING_KEYS[warning.code] !== undefined
          ? t(NODE_RULE_WARNING_KEYS[warning.code], { url: warning.url })
          : t('statusPage.nodeWarning', { code: warning.code })}
    </p>)}
    {status.singleNode && <p class="demo-note">{t('statusPage.singleNode')}</p>}
    <DisplayNodeCoverage nodes={status.displayNodes} t={t} />
    <DigestWarnings warnings={divergenceWarnings} t={t} />
    {status.stage === 'premarket' && status.stakedNodeCount !== null && status.openingNodeThreshold !== null
      && status.openingWarmupElapsedBlocks !== null && status.openingWarmupBlocks !== null
      && status.fallbackHeight !== null && <p class="phase-notice">{t('stage.openingGate', {
      staked: status.stakedNodeCount.toLocaleString(locale),
      nodes: status.openingNodeThreshold,
      elapsed: status.openingWarmupElapsedBlocks.toLocaleString(locale),
      warmup: status.openingWarmupBlocks,
    })}{' '}{status.bitcoinHeight >= status.fallbackHeight
      ? t('stage.fallbackActive')
      : t('stage.fallbackPending', {
        fallbackHeight: status.fallbackHeight.toLocaleString(locale),
        blocks: Math.max(0, status.fallbackHeight - status.bitcoinHeight).toLocaleString(locale),
        time: formatApproximateWait(Math.max(0, status.fallbackHeight - status.bitcoinHeight), t),
      })}</p>}
    {status.totalStakedAtomic !== null && <StatusRow t={t} label={t('statusPage.totalStaked')}
      value={formatAtomic(status.totalStakedAtomic, locale)} />}
    <StatusRow t={t} label={t('statusPage.statusRoot')} value={statusRootLabel}
      copyValue={status.statusRoot} />
    {status.matchingNodeCount !== null && <>
      <StatusRow t={t} label={t('statusPage.matchingNodes')}
        value={`${status.matchingNodeCount.toLocaleString(locale)} ${t('statusPage.nodesUnit')}`} />
      {/* The count only covers DIGESTs written at this very block, so it is 0 at most blocks (2026-11-21). */}
      <p class="status-note">{t('statusPage.matchingNodesNote', { blocks: STATUS_DIGEST_INTERVAL_BLOCKS })}</p>
    </>}
  </StatusSection>;
}

export function getNodeDigestStatusDisplay(
  digest: NodeDigestStatusView | undefined,
  t: Translator,
  locale: Locale,
): string | null {
  if (!digest) return null;
  const statusLabel = digest.state === 'error'
    ? t('statusPage.digest.error', {
      error: digest.lastError === null
        ? t('statusPage.digest.unknownError')
        : getDigestErrorCopy(digest.lastError, t),
    })
    // fee_capped: the pending checkpoint is still rebroadcast unchanged, so it reads like the normal publishing state.
    : t(`statusPage.digest.${digest.state === 'fee_capped' ? 'ready' : digest.state}`);
  const details = [statusLabel];
  if (digest.lastAcceptedHeight !== null) {
    details.push(t('statusPage.digest.acceptedHeight', {
      height: digest.lastAcceptedHeight.toLocaleString(locale),
    }));
  }
  if (digest.pendingTxid !== null) {
    details.push(t('statusPage.digest.pendingTxid', {
      txid: `${digest.pendingTxid.slice(0, 12)}…${digest.pendingTxid.slice(-8)}`,
    }));
  }
  return details.join(' · ');
}

export function MintSection({ status, locale, t }: StatusSectionProps) {
  const remainingBlocks = status.mintRemainingBlocks ?? 0;
  const remainingLabel = `${t('statusPage.blocksValue', { blocks: remainingBlocks.toLocaleString(locale) })} · `
    + t('statusPage.aboutDays', { time: formatApproximateWait(remainingBlocks, t) });

  return <StatusSection title={t('statusPage.mint')}>
    {status.totalShares > 0 && <StatusRow t={t} label={t('statusPage.sharesSold')}
      value={t('statusPage.sharesSoldValue', {
        sold: status.mintedShares.toLocaleString(locale), total: status.totalShares.toLocaleString(locale),
      })} />}
    {status.currentMintStage !== null && status.currentMintPriceSatsPerZsat !== null
      && <StatusRow t={t} label={t('statusPage.currentStage')}
        value={`${status.currentMintStage} · ${status.currentMintPriceSatsPerZsat} sats/ZSAT`} />}
    {status.mintRemainingBlocks !== null && <StatusRow t={t} label={t('statusPage.remaining')}
      value={remainingLabel} />}
    {status.raisedSats !== null && <StatusRow t={t} label={t('statusPage.raised')}
      value={formatBitcoin(status.raisedSats, locale)} />}
    {status.treasuryAddress !== null && <>
      <StatusRow t={t} label={t('statusPage.treasury')} value={status.treasuryAddress}
        copyValue={status.treasuryAddress} />
      <p class="status-note"><LineTailText text={t('statusPage.treasuryNote')} locale={locale} /></p>
    </>}
  </StatusSection>;
}

export function MarketSection({ status, locale, t }: StatusSectionProps) {
  if (!status.phaseTwoOpen) return <StatusSection title={t('statusPage.market')}>
    <p class="status-note">{t('launchPhase.closed')}</p>
  </StatusSection>;
  return <StatusSection title={t('statusPage.market')}>
    <StatusRow t={t} label={t('statusPage.marketPrice')}
      value={status.marketPriceSatsPerZsat === null
        ? t('statusPage.priceUnavailable')
        : `${status.marketPriceSatsPerZsat.toLocaleString(locale)} sats/ZSAT`} />
    {status.nextPriceEvaluationHeight !== null && <StatusRow t={t} label={t('statusPage.nextEvaluation')}
      value={`#${status.nextPriceEvaluationHeight.toLocaleString(locale)}`} />}
    {status.recentTrades !== null && <div class="status-trades">
      <h3>{t('statusPage.recentTrades')}</h3>
      {status.recentTrades.length === 0
        ? <p class="status-note">{t('statusPage.noConfirmedTrades')}</p>
        : status.recentTrades.map((trade, index) => {
          const packageKey = trade.lotCount === 1
            ? 'statusPage.onePackage'
            : 'statusPage.manyPackages';
          const packageCount = t(packageKey, { count: trade.lotCount });
          return <div class="status-row" key={`${trade.height}-${index}`}>
            <span>{trade.priceSatsPerZsat.toLocaleString(locale)} sats/ZSAT · {packageCount}</span>
            <strong>#{trade.height.toLocaleString(locale)}</strong>
          </div>;
        })}
    </div>}
    {status.volume24hSats !== null && <StatusRow t={t} label={t('statusPage.volume24h')}
      value={`${status.volume24hSats.toLocaleString(locale)} sats`} />}
    {status.cumulativeBurnAtomic !== null && <StatusRow t={t} label={t('statusPage.burned')}
      value={formatAtomic(status.cumulativeBurnAtomic, locale)} />}
  </StatusSection>;
}

export function SupplySection({ status, locale, t }: StatusSectionProps) {
  if (status.totalSupplyAtomic === null && status.issuedAtomic === null) return null;
  const circulatingAtomic = status.issuedAtomic !== null && status.cumulativeBurnAtomic !== null
    ? getCirculatingAtomic(status.issuedAtomic, status.cumulativeBurnAtomic)
    : null;
  return <StatusSection title={t('statusPage.supply')}>
    {status.totalSupplyAtomic !== null && <StatusRow t={t} label={t('statusPage.totalSupply')}
      value={formatAtomic(status.totalSupplyAtomic, locale)} />}
    {status.issuedAtomic !== null && <StatusRow t={t} label={t('statusPage.issued')}
      value={formatAtomic(status.issuedAtomic, locale)} />}
    {status.cumulativeBurnAtomic !== null && <StatusRow t={t} label={t('statusPage.burned')}
      value={formatAtomic(status.cumulativeBurnAtomic, locale)} />}
    {status.issuedAtomic !== null && status.cumulativeBurnAtomic !== null && circulatingAtomic === null
      ? <p class="status-data-error" role="alert">{t('statusPage.supplyInconsistent')}</p>
      : circulatingAtomic !== null && <StatusRow t={t} label={t('statusPage.circulating')}
        value={formatAtomic(circulatingAtomic, locale)} />}
  </StatusSection>;
}
