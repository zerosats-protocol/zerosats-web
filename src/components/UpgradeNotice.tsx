import { useEffect, useState } from 'preact/hooks';
import type { AgreedUpgradeNotice } from '../api/agreed-upgrade-notice';
import { isNodeDataSource } from '../api/node-data-source';
import type { NodeUpgradeView } from '../api/node-upgrade';
import type { Translator } from '../pages/page-types';

type NoticeUpgrade = Pick<NodeUpgradeView, 'lockedUpgrade' | 'quietPeriod'>;

// What the page says about a locked rule upgrade (/status.upgrade, validator 4f68efee0), above every page until the
// upgrade is active: when it takes effect, and in the quiet period [H - 12, H) that LIST, BUY and TRANSFER wait
// (the wallet refuses to build them then; payload-rule-version.ts). Nothing once the next block runs the new rules.
export function upgradeNoticeLines(
  upgrade: NoticeUpgrade | null | undefined,
  height: number,
  locale: string,
  t: Translator,
): { locked: string; quiet: string | null } | null {
  const locked = upgrade?.lockedUpgrade;
  if (!upgrade || !locked || height + 1 >= locked.H) return null;
  const values = { version: locked.V, height: locked.H.toLocaleString(locale) };
  return {
    locked: t('network.upgradeLocked', values),
    quiet: upgrade.quietPeriod ? t('network.upgradeQuietPeriod', values) : null,
  };
}

// Whether the display snapshot announces a rule upgrade not yet in effect, or a quiet period. Only then does the
// notice ask the full check (N3, Fable re-review 2026-11-25): a full check on every page every 15 s doubled what the
// speed work had saved, for a notice that is empty almost all the time.
export function snapshotAnnouncesUpgrade(upgrade: NoticeUpgrade | null | undefined, height: number): boolean {
  const locked = upgrade?.lockedUpgrade;
  return Boolean(upgrade?.quietPeriod) || (locked != null && height + 1 < locked.H);
}

// What the notice shows next: a fresh agreed notice, else the last one. A failed full check, or nodes a block apart
// at a boundary (no two thirds alike), keep the last agreed notice rather than hide it (N3).
export function nextAgreedNotice(last: AgreedUpgradeNotice | null, fresh: AgreedUpgradeNotice | null)
  : AgreedUpgradeNotice | null {
  return fresh ?? last;
}

// On a nodes build, what the full check's nodes agree on (agreed-upgrade-notice.ts, B6), read again on a data refresh
// while the snapshot announces an upgrade; the example build shows its snapshot's.
function useAgreedUpgradeNotice(announced: boolean, dataVersion: number): AgreedUpgradeNotice | null {
  const [agreed, setAgreed] = useState<AgreedUpgradeNotice | null>(null);
  useEffect(() => {
    if (!isNodeDataSource || !announced) return;
    let active = true;
    void import('../api/agreed-upgrade-notice').then((module) => module.readAgreedUpgradeNotice())
      .then((notice) => { if (active) setAgreed((last) => nextAgreedNotice(last, notice)); }, () => undefined);
    return () => {
      active = false;
    };
  }, [announced, dataVersion]);
  return announced ? agreed : null;
}

export function UpgradeNotice(props: {
  snapshot: { upgrade?: NodeUpgradeView | null; height: number };
  dataVersion: number;
  locale: string;
  t: Translator;
}) {
  const { upgrade, height } = props.snapshot;
  const agreed = useAgreedUpgradeNotice(snapshotAnnouncesUpgrade(upgrade, height), props.dataVersion);
  // A kept notice is judged at the newer height, so it goes once the tip reaches H.
  const shown = isNodeDataSource
    ? agreed && { upgrade: agreed.upgrade, height: Math.max(agreed.height, height) }
    : props.snapshot;
  const lines = upgradeNoticeLines(shown?.upgrade, shown?.height ?? 0, props.locale, props.t);
  if (lines === null) return null;
  return <div class="upgrade-notice">
    <p class="inline-result" role="status">{lines.locked}</p>
    {lines.quiet !== null && <p class="inline-result" role="alert">{lines.quiet}</p>}
  </div>;
}
