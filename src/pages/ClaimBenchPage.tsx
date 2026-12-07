import { useEffect, useState } from 'preact/hooks';
import { detectLocale, getMessage } from '../i18n';
import { proofBytes } from '../wallet/proof-sources';
import { copyText } from '../format/copy-text';

const sampleCount = 5;
const input = {
  spendSecret: '123456789123456789',
  ownerId: '15128186921457327474491777759990742851926071149479007796365584111569418060969',
  claimPayloadHash: '987654321',
};

type Sample = { round: number; milliseconds: number; verified: boolean };
type DeviceInfo = {
  userAgent: string;
  platform: string;
  logicalCores: number | null;
  deviceMemoryGiB: number | null;
  screen: string;
  pixelRatio: number;
  touchPoints: number;
  secureContext: boolean;
  origin: string;
};

export function ClaimBenchPage() {
  const locale = detectLocale(navigator.languages ?? [navigator.language]);
  const t = (key: string) => getMessage(locale === 'zh-CN' ? locale : 'en', `claimBench.${key}`);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [status, setStatus] = useState<'loading' | 'running' | 'complete' | 'error'>('loading');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDevice(readDeviceInfo());
    let cancelled = false;
    const run = async () => {
      try {
        setStatus('loading');
        // wasm and zkey are the sha256-pinned /proof-assets files every prover uses; the dev server adds the key.
        const [{ createClaimOwnerProofInBrowser }, wasm, zkey, keyResponse] = await Promise.all([
          importClaimHelper(),
          proofBytes('claim-owner', 'wasm'),
          proofBytes('claim-owner', 'zkey'),
          fetch('/api/regtest-assets/claim-owner.vkey.json'),
        ]);
        if (!keyResponse.ok) throw new Error(`Verification key unavailable (${keyResponse.status})`);
        const verificationKey = await keyResponse.json();
        if (cancelled) return;
        setStatus('running');
        for (let round = 1; round <= sampleCount; round += 1) {
          const started = performance.now();
          await createClaimOwnerProofInBrowser({
            ...input,
            wasmUrl: wasm,
            zkeyUrl: zkey,
            verificationKey,
          });
          const milliseconds = performance.now() - started;
          if (cancelled) return;
          setSamples((current) => [...current, { round, milliseconds, verified: true }]);
        }
        if (!cancelled) setStatus('complete');
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
          setStatus('error');
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const average = samples.length
    ? samples.reduce((sum, sample) => sum + sample.milliseconds, 0) / samples.length
    : null;
  const resultText = JSON.stringify({
    benchmark: 'claim_owner proof generation + local verification',
    sampleCount: samples.length,
    samplesMs: samples.map(({ milliseconds }) => Number(milliseconds.toFixed(2))),
    averageMs: average === null ? null : Number(average.toFixed(2)),
    device,
    status,
    error: error || undefined,
    testVector: 'synthetic; no wallet or chain interaction',
  }, null, 2);

  const copyResult = async () => {
    if (await copyText(resultText)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      setError(t('copyFailed'));
    }
  };

  return (
    <main class="claim-bench" lang={locale}>
      <header class="claim-bench-header">
        <p class="claim-bench-eyebrow">{t('eyebrow')}</p>
        <h1>{t('title')}</h1>
        <p>{t('subtitle')}</p>
      </header>
      <section class="claim-bench-panel" aria-live="polite">
        <div class="claim-bench-status">
          <span class={`claim-bench-dot ${status}`} />
          {t(`status.${status}`)}
        </div>
        <ol class="claim-bench-results">
          {Array.from({ length: sampleCount }, (_, index) => (
            <SampleResult
              key={index}
              index={index}
              sample={samples[index]}
              status={status}
              completedCount={samples.length}
              translate={t}
            />
          ))}
        </ol>
        <div class="claim-bench-average">
          <span>
            {t('average').replace('{done}', String(samples.length)).replace('{total}', String(sampleCount))}
          </span>
          <strong>{average === null ? '—' : `${average.toFixed(2)} ms`}</strong>
        </div>
        {error && (
          <p role="alert" class="claim-bench-error">
            {t('errorPrefix')}{error}
          </p>
        )}
        <p class="claim-bench-note">{t('testNote')}</p>
      </section>
      <section class="claim-bench-panel">
        <h2>{t('deviceTitle')}</h2>
        {device ? <DeviceInfoList device={device} translate={t} /> : <p>{t('readingDevice')}</p>}
      </section>
      <button type="button" class="claim-bench-copy" onClick={copyResult}>
        {copied ? t('copied') : t('copy')}
      </button>
      {!device?.secureContext && (
        <p class="claim-bench-insecure">{t('insecureHelp')}</p>
      )}
    </main>
  );
}

type Translator = (key: string) => string;

function SampleResult({
  index,
  sample,
  status,
  completedCount,
  translate,
}: {
  index: number;
  sample: Sample | undefined;
  status: 'loading' | 'running' | 'complete' | 'error';
  completedCount: number;
  translate: Translator;
}) {
  const verificationText = sample
    ? sample.verified ? translate('verified') : translate('notVerified')
    : status === 'running' && index === completedCount
      ? translate('generating')
      : translate('waiting');

  return (
    <li>
      <span>{translate('run').replace('{number}', String(index + 1))}</span>
      <strong>{sample ? `${sample.milliseconds.toFixed(2)} ms` : '—'}</strong>
      <small>{verificationText}</small>
    </li>
  );
}

function DeviceInfoList({ device, translate }: { device: DeviceInfo; translate: Translator }) {
  const memoryText = device.deviceMemoryGiB
    ? translate('memoryValue').replace('{value}', String(device.deviceMemoryGiB))
    : '—';

  return (
    <dl class="claim-bench-device">
      <dt>{translate('browser')}</dt>
      <dd>{device.userAgent}</dd>
      <dt>{translate('platform')}</dt>
      <dd>{device.platform || '—'}</dd>
      <dt>{translate('cores')}</dt>
      <dd>{device.logicalCores ?? '—'}</dd>
      <dt>{translate('memory')}</dt>
      <dd>{memoryText}</dd>
      <dt>{translate('screen')}</dt>
      <dd>{device.screen} · {device.pixelRatio}×</dd>
      <dt>{translate('touch')}</dt>
      <dd>{device.touchPoints}</dd>
      <dt>{translate('secure')}</dt>
      <dd>{device.secureContext ? translate('yes') : translate('noHttp')}</dd>
      <dt>{translate('origin')}</dt>
      <dd>{device.origin}</dd>
    </dl>
  );
}

async function importClaimHelper() {
  return import('zerosats-validator/claim-owner-browser');
}

function readDeviceInfo(): DeviceInfo {
  const browserNavigator = navigator as Navigator & { deviceMemory?: number };
  return {
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    logicalCores: navigator.hardwareConcurrency || null,
    deviceMemoryGiB: browserNavigator.deviceMemory || null,
    screen: `${screen.width} × ${screen.height}`,
    pixelRatio: window.devicePixelRatio || 1,
    touchPoints: navigator.maxTouchPoints || 0,
    secureContext: window.isSecureContext,
    origin: location.origin,
  };
}
