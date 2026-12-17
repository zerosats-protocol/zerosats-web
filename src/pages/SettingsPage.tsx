import { useEffect, useState } from 'preact/hooks';
import type { Locale } from '../i18n';
import { PageFrame } from '../components/PageFrame';
import { LineTailText } from '../components/LineTailText';
import type { PageProps } from './page-types';
import { currentRoute, localizedRoute, navigateToRoute } from '../routing';
import { IS_DEMO_BUILD } from '../build-mode';
import { estimatePassphraseKdfMs } from 'zerosats-validator/consensus/browser';
import { createMigrationPlan, deriveWalletCandidate, getActiveDerivedWallet, readSigningAccount,
  validatePassphrasesMatch } from '../wallet/key-derivation';
import { getWalletSession } from '../wallet/wallet-connection-state';
import { discoverWallets } from '../wallet/adapters';
import { ACTIVE_NETWORK } from '../node/network';

const localeOptions: Array<[Locale, string]> = [
  ['en', 'English'],
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['ko', '한국어'],
  ['ja', '日本語'],
  ['vi', 'Tiếng Việt'],
];

export function SettingsPage({ locale, t, snapshot, onClear, onDivergencePauseChange }:
  PageProps & { onDivergencePauseChange: (active: boolean) => void }) {
  const [nodeAddress, setNodeAddress] = useState(
    () => localStorage.getItem('zerosats.node.address') ?? 'http://127.0.0.1:18443',
  );
  const [notice, setNotice] = useState('');
  const [divergenceActive, setDivergenceActive] = useState(false);
  const [extraProtection, setExtraProtection] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [passphraseAgain, setPassphraseAgain] = useState('');
  const [kdfMs, setKdfMs] = useState<number | null>(null);
  const [migrationSummary, setMigrationSummary] = useState('');
  const [noteCount, setNoteCount] = useState('0');
  const [amountZsat, setAmountZsat] = useState('0');

  useEffect(() => {
    if (!extraProtection) return;
    void estimatePassphraseKdfMs()
      .then(setKdfMs)
      .catch(() => setMigrationSummary(t('settings.kdfEstimateUnavailable')));
  }, [extraProtection]);

  const previewMigration = async () => {
    if (!validatePassphrasesMatch(passphrase, passphraseAgain)) {
      setMigrationSummary(t('settings.passphraseMismatch'));
      return;
    }
    const oldKeys = getActiveDerivedWallet();
    const adapter = discoverWallets(ACTIVE_NETWORK)[0];
    const parsedNoteCount = Number(noteCount);
    const parsedAmountZsat = Number(amountZsat);
    if (!Number.isSafeInteger(parsedNoteCount) || parsedNoteCount < 0 ||
      !Number.isSafeInteger(parsedAmountZsat) || parsedAmountZsat < 0) {
      setMigrationSummary(t('settings.migrationInputsInvalid'));
      return;
    }
    if (!passphrase || !oldKeys || !adapter?.signMessage || snapshot.feeRateSatPerVb == null) {
      setMigrationSummary(t('settings.migrationUnavailable'));
      return;
    }
    try {
      const newWallet = await deriveWalletCandidate({
        origin: location.origin,
        network: ACTIVE_NETWORK,
        passphrase,
        signMessage: (message, _algorithm) => adapter.signMessage!(message),
        account: await readSigningAccount(adapter, getWalletSession()?.bitcoinAddress ?? ''),
      });
      if ('errorCode' in newWallet) {
        setMigrationSummary(t('settings.migrationUnavailable'));
        return;
      }
      const notes = { zsatNoteCount: parsedNoteCount };
      const plan = createMigrationPlan(oldKeys, newWallet.result, notes, snapshot.feeRateSatPerVb);
      setMigrationSummary(t('settings.migrationPlan', {
        owner: newWallet.result.ownerPk,
        address: newWallet.result.address,
        amount: String(parsedAmountZsat),
        noteCount: String(notes.zsatNoteCount),
        transactions: plan.transactionCount,
        fee: String(plan.estimatedFeeSats),
      }));
    } catch {
      setMigrationSummary(t('settings.migrationUnavailable'));
    }
  };

  const save = (event: Event) => {
    event.preventDefault();
    localStorage.setItem('zerosats.node.address', nodeAddress);
    setNotice(t('settings.saved'));
  };

  const changeLocale = (next: string) => {
    if (!isLocale(next)) return;
    navigateToRoute(localizedRoute(currentRoute(), next));
  };

  const clear = () => {
    if (!window.confirm(t('settings.clearConfirm'))) return;
    Object.keys(localStorage)
      .filter((key) => key.startsWith('zerosats.'))
      .forEach((key) => localStorage.removeItem(key));
    onClear?.();
    setDivergenceActive(false);
    setNotice(t('settings.cleared'));
  };

  return <PageFrame
    locale={locale}
    t={t}
    eyebrow={t('settings.eyebrow')}
    title={t('settings.title')}
    subtitle={t('settings.subtitle')}
  >
    <form class="settings-card" onSubmit={save}>
      <div class="setting-row">
        <div>
          <label class="field-label" for="language">{t('settings.language')}</label>
          <p>{t('settings.languageHelp')}</p>
        </div>
        <select
          id="language"
          value={locale}
          onChange={(event) => changeLocale((event.currentTarget as HTMLSelectElement).value)}
        >
          {localeOptions.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </div>
      <div class="setting-row">
        <div>
          <label class="field-label" for="node-address">{t('settings.nodeAddress')}</label>
          <p>{t('settings.nodeAddressHelp')}</p>
        </div>
        <input
          class="text-field mono"
          id="node-address"
          value={nodeAddress}
          onInput={(event) => setNodeAddress((event.currentTarget as HTMLInputElement).value)}
        />
      </div>
      <div class="setting-row">
        <div>
          <span class="field-label">{t('settings.network')}</span>
          <p>{t('settings.networkValue')}</p>
        </div>
        <span class="network-chip">{ACTIVE_NETWORK.toUpperCase()}</span>
      </div>
      <button class="button button-primary" type="submit">
        {t('settings.save')}
        <span aria-hidden="true">↗</span>
      </button>
      {notice && <p class="inline-result" role="status">{notice}</p>}
    </form>
    <section class="settings-card">
      <div class="setting-row">
        <div>
          <label class="field-label" for="extra-protection">{t('settings.extraProtection')}</label>
          <p>{t('settings.extraProtectionHelp')}</p>
        </div>
        <input id="extra-protection" type="checkbox" checked={extraProtection} onChange={(event) => {
          setExtraProtection((event.currentTarget as HTMLInputElement).checked);
          setPassphrase('');
          setPassphraseAgain('');
          setMigrationSummary('');
        }} />
      </div>
      {extraProtection && <>
        <label class="field-label" for="passphrase">{t('settings.passphrase')}</label>
        <input id="passphrase" class="text-field" type="password" value={passphrase} onInput={(event) =>
          setPassphrase((event.currentTarget as HTMLInputElement).value)} />
        <label class="field-label" for="passphrase-again">{t('settings.passphraseAgain')}</label>
        <input id="passphrase-again" class="text-field" type="password" value={passphraseAgain} onInput={(event) =>
          setPassphraseAgain((event.currentTarget as HTMLInputElement).value)} />
        <label class="field-label" for="migration-note-count">{t('settings.noteCount')}</label>
        <input id="migration-note-count" class="text-field" type="number" min="0" step="1" value={noteCount}
          onInput={(event) => setNoteCount((event.currentTarget as HTMLInputElement).value)} />
        <label class="field-label" for="migration-zsat-amount">{t('settings.zsatAmount')}</label>
        <input id="migration-zsat-amount" class="text-field" type="number" min="0" step="1" value={amountZsat}
          onInput={(event) => setAmountZsat((event.currentTarget as HTMLInputElement).value)} />
        {kdfMs !== null && <p>{t('settings.kdfEstimate', { seconds: (kdfMs / 1000).toFixed(1) })}</p>}
        <button class="button button-quiet" type="button" onClick={previewMigration}>
          {t('settings.previewMigration')}
        </button>
        {migrationSummary && <p role="status">{migrationSummary}</p>}
      </>}
    </section>
    <section class="settings-card clear-card">
      <div>
        <h2>{t('settings.clear')}</h2>
          <p><LineTailText text={t('settings.clearHelp')} locale={locale} /></p>
      </div>
      <button class="button button-danger" onClick={clear}>{t('settings.clear')}</button>
    </section>
    {IS_DEMO_BUILD && <section class="settings-card" aria-label={t('settings.demoControls')}>
      <div class="setting-row">
        <div>
          <label class="field-label" for="mock-divergence-pause">{t('settings.divergencePause')}</label>
          <p>{t('settings.divergencePauseHelp')}</p>
        </div>
        <input
          id="mock-divergence-pause"
          type="checkbox"
          checked={divergenceActive}
          onChange={(event) => {
            const active = (event.currentTarget as HTMLInputElement).checked;
            setDivergenceActive(active);
            onDivergencePauseChange(active);
          }}
        />
      </div>
    </section>}
  </PageFrame>;
}

function isLocale(value: string): value is Locale {
  return localeOptions.some(([locale]) => locale === value);
}
