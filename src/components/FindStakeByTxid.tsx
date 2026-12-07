import { useState } from 'preact/hooks';
import type { Translator } from '../pages/page-types';

type Result = 'idle' | 'searching' | 'found' | 'not-found' | 'invalid';

// B4 (Fable review 2026-11-25): the page finds a wallet's stakes among the first 1,000 refund keys. A stake whose key
// lies further (the wallet has made many transfers and listings) is found here by its STAKE txid.
export function FindStakeByTxid({ t, onFind }: { t: Translator; onFind: (stakeTxid: string) => Promise<boolean> }) {
  const [stakeTxid, setStakeTxid] = useState('');
  const [result, setResult] = useState<Result>('idle');
  const search = async () => {
    const txid = stakeTxid.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(txid)) {
      setResult('invalid');
      return;
    }
    setResult('searching');
    setResult(await onFind(txid).catch(() => false) ? 'found' : 'not-found');
  };
  return <details class="node-find-stake">
    <summary>{t('node.findStake.title')}</summary>
    <p class="node-action-intro">{t('node.findStake.help')}</p>
    <div class="node-field">
      <label class="field-label" for="find-stake-txid">{t('node.findStake.label')}</label>
      <input class="text-field mono" id="find-stake-txid" value={stakeTxid}
        onInput={(event) => setStakeTxid(event.currentTarget.value)} />
    </div>
    <button class="button" disabled={result === 'searching'} onClick={() => void search()}>
      {t('node.findStake.button')}</button>
    {result !== 'idle' && <p role={result === 'found' || result === 'searching' ? 'status' : 'alert'}>
      {t(`node.findStake.${result}`)}</p>}
  </details>;
}
