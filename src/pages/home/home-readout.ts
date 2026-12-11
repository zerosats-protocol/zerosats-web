import { useEffect, useState } from 'preact/hooks';
import type { ApiNetworkStatus, ZsatApi } from '../../api/types';
import { getAgreeingNodesForDisplay, getNodeWarnings, isNodeDataSource } from '../../api/node-data-source';
import { NodeApiError } from '../../api/node-client-errors';
import type { NodeUpgradeView } from '../../api/node-upgrade';
import type { NodePoolWarning } from '../../api/node-pool';
import type { Translator } from '../page-types';

// The line of live figures above the home title: block, how the nodes compare, the staked node count before the
// market opens, the reference price once it is open and, while a rule upgrade is locked in and not yet active, its
// height. A figure the page could not read is left out, never shown as a made-up value.
//
// How the nodes compare keeps two things apart (Fable review 2026-12-10, M1): how many of the configured nodes the
// display check compared (a slow, offline or excluded node is simply not compared, which is no warning), and whether
// any of them disagreed (NODE_DISAGREEMENT, DIGEST_MISMATCH), the only case shown as a warning.
export type NodeAgreement = { checked: number; total: number } | 'disagree' | null;

export interface HomeReadoutInput {
  height: number | null;
  agreement: NodeAgreement;
  // While every node waits for the mint start: how many there are (no agreement exists yet).
  waitingNodeCount: number | null;
  // Before the market opens: how many nodes are staked (the old home page always showed it; L6).
  stakedNodeCount: number | null;
  priceSatsPerZsat: number | null;
  upgrade: Pick<NodeUpgradeView, 'lockedUpgrade'> | null | undefined;
  locale: string;
  t: Translator;
}

export interface HomeReadoutItem {
  id: 'block' | 'nodes' | 'staked' | 'price' | 'rules';
  label: string;
  value: string;
  unit?: string;
  tone?: 'ok' | 'warn';
}

// The locked upgrade while it is not active yet: from the block before H on, the next block runs the new rules
// (the same bound as the notice above every page, UpgradeNotice).
export function pendingUpgrade(upgrade: HomeReadoutInput['upgrade'], height: number | null) {
  const locked = upgrade?.lockedUpgrade;
  if (!locked || height === null || height + 1 >= locked.H) return null;
  return locked;
}

function nodesItem(input: HomeReadoutInput): HomeReadoutItem | null {
  const label = input.t('home.readoutNodes');
  if (input.waitingNodeCount !== null) {
    return { id: 'nodes', label, value: input.waitingNodeCount.toLocaleString(input.locale) };
  }
  if (input.agreement === 'disagree') {
    return { id: 'nodes', label, value: input.t('home.readoutDisagree'), tone: 'warn' };
  }
  if (input.agreement === null) return null;
  return { id: 'nodes', label, ...agreementText(input.agreement, input.locale, input.t) };
}

// "2 / 2 agree" once every configured node was compared and agreed; a neutral "1 / 2 checked" while some were not
// compared. Shared with the node figure below the first screen.
export function agreementText(agreement: Exclude<NodeAgreement, null>, locale: string, t: Translator):
  { value: string; tone?: 'ok' | 'warn' } {
  if (agreement === 'disagree') return { value: t('home.readoutDisagree'), tone: 'warn' };
  const values = { checked: agreement.checked.toLocaleString(locale), total: agreement.total.toLocaleString(locale) };
  // One node alone has nothing to agree with (second review, hint 3): it is shown as checked, not in green.
  if (agreement.checked >= agreement.total && agreement.total > 1) {
    return { value: t('home.readoutAgree', { agreeing: values.checked, total: values.total }), tone: 'ok' };
  }
  return { value: t('home.readoutChecked', values) };
}

export function homeReadoutItems(input: HomeReadoutInput): HomeReadoutItem[] {
  const { locale, t } = input;
  const items: Array<HomeReadoutItem | null> = [
    input.height === null ? null
      : { id: 'block', label: t('home.block'), value: input.height.toLocaleString(locale) },
    nodesItem(input),
    input.stakedNodeCount === null ? null
      : { id: 'staked', label: t('home.figureNodes'), value: input.stakedNodeCount.toLocaleString(locale) },
    input.priceSatsPerZsat === null ? null
      : { id: 'price', label: t('home.figurePrice'), value: input.priceSatsPerZsat.toLocaleString(locale),
        unit: 'sats/ZSAT' },
  ];
  const upgrade = pendingUpgrade(input.upgrade, input.height);
  if (upgrade) {
    items.push({ id: 'rules', label: t('home.readoutRulesAt', { version: upgrade.V }),
      value: upgrade.H.toLocaleString(locale) });
  }
  return items.filter((item): item is HomeReadoutItem => item !== null);
}

// How the nodes compare, from the same display check the other pages use (reused for ten seconds across them). A check
// that ends in disagreement, or that left out a node over a mismatching digest, says so; any other failure leaves the
// figure out.
export function useNodeAgreement(dataVersion: number, fallback: NodeAgreement): NodeAgreement {
  const [agreement, setAgreement] = useState<NodeAgreement>(null);
  useEffect(() => {
    if (!isNodeDataSource) return;
    let active = true;
    getAgreeingNodesForDisplay().then(({ nodes, configuredCount }) => {
      if (active) setAgreement(agreementAfterCheck({ compared: nodes.length, configuredCount }, getNodeWarnings()));
    }, (error: unknown) => {
      if (active) setAgreement(agreementAfterCheck({ error }, getNodeWarnings()));
    });
    return () => {
      active = false;
    };
  }, [dataVersion]);
  return isNodeDataSource ? agreement : fallback;
}

type DisplayCheck = { compared: number; configuredCount: number } | { error: unknown };

// What the readout shows after a display check: a disagreement whenever the check failed over one or any node was
// left out over a mismatching digest; otherwise how many nodes were compared; nothing after any other failure.
export function agreementAfterCheck(check: DisplayCheck, warnings: readonly Pick<NodePoolWarning, 'code'>[]):
  NodeAgreement {
  const disagreeing = warnings.some((warning) => warning.code === 'NODE_DISAGREEMENT'
    || warning.code === 'DIGEST_MISMATCH');
  if ('error' in check) {
    const failedOver = check.error instanceof NodeApiError && check.error.code === 'NODE_DISAGREEMENT';
    return failedOver || disagreeing ? 'disagree' : null;
  }
  return disagreeing ? 'disagree' : { checked: check.compared, total: check.configuredCount };
}

// One /network-status read per data version, shared by the first screen and the sections below it. Only while the
// market is open, where the page shows it (L8); a failed read is not kept, so the next mount reads again.
let statusRead: { dataVersion: number; api: ZsatApi; promise: Promise<ApiNetworkStatus | null> } | null = null;

export function readStatus(api: ZsatApi, dataVersion: number): Promise<ApiNetworkStatus | null> {
  if (statusRead?.dataVersion !== dataVersion || statusRead.api !== api) {
    const read = { dataVersion, api, promise: Promise.resolve<ApiNetworkStatus | null>(null) };
    read.promise = api.getNetworkStatus().catch((error: unknown) => {
      // The figures are optional on this page: without them it shows dashes; the cause goes to the console.
      console.warn('Home figures unavailable.', error);
      if (statusRead === read) statusRead = null;
      return null;
    });
    statusRead = read;
  }
  return statusRead.promise;
}

export function useHomeNetworkStatus(api: ZsatApi, dataVersion: number, enabled: boolean):
  { status: ApiNetworkStatus | null; loading: boolean } {
  const [state, setState] = useState<{ status: ApiNetworkStatus | null; loading: boolean }>(
    { status: null, loading: enabled });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void readStatus(api, dataVersion).then((status) => {
      if (active) setState({ status, loading: false });
    });
    return () => {
      active = false;
    };
  }, [api, dataVersion, enabled]);
  return state;
}
