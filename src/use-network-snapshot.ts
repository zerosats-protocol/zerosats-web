import { useEffect, useRef, useState } from 'preact/hooks';
import { activeApi as api } from './api';
import { mockSnapshots } from './api/mock-snapshots';
import type { NetworkStage, NodeSnapshot } from './node/snapshot-types';
import { SnapshotUpdateGuard } from './node/snapshot-update-guard';
import { checkNodeProtocolData } from './node/protocol-check';
import { ACTIVE_NETWORK } from './node/network';
import { isNodeDataSource } from './api/node-data-source';
import { NodeApiError, NodeWaitingForStartError } from './api/node-client';
import type { WaitingNodes } from './node/waiting-home';

let mockStatusViewLoad: Promise<typeof import('./api/mock-status-view')> | null = null;

function loadMockStatusView() {
  if (mockStatusViewLoad === null) {
    mockStatusViewLoad = import('./api/mock-status-view').catch((error: unknown) => {
      mockStatusViewLoad = null;
      throw error;
    });
  }
  return mockStatusViewLoad;
}

// Preload alongside the first node request; the catch handles preload failure so snapshot use can retry it.
void loadMockStatusView().catch(() => undefined);

const REFRESH_MS = 15_000;
const OFFLINE_RETRY_MS = [15_000, 30_000, 60_000, 120_000];

// Every 15 s while the data arrives; after failures the retries back off to every 2 min.
export function nextRefreshDelay(failures: number): number {
  return failures === 0 ? REFRESH_MS : OFFLINE_RETRY_MS[Math.min(failures, OFFLINE_RETRY_MS.length) - 1];
}

function markSnapshotUnavailable(setWarning: (warning: string | null) => void) {
  setWarning('OFFLINE');
}

// What the page says when the snapshot could not be read: syncing, waiting for the mint start (with the node's tip
// height), the nodes disagreeing with no agreed root (M13), or offline.
export function warningForSnapshotError(error: unknown): { warning: string; waiting: WaitingNodes | null } {
  if (error instanceof NodeWaitingForStartError) {
    return { warning: 'NODE_WAITING_FOR_START', waiting: { tipHeight: error.tipHeight, nodeCount: error.nodeCount } };
  }
  const code = error instanceof NodeApiError ? error.code : '';
  return { warning: code === 'NODE_SYNCING' || code === 'NODE_DISAGREEMENT' ? code : 'OFFLINE', waiting: null };
}

export function useNetworkSnapshot(regtestConnected: boolean) {
  const [snapshot, setSnapshot] = useState<NodeSnapshot>(() => ({ ...mockSnapshots.mint }));
  const [dataVersion, setDataVersion] = useState(0);
  // Nodes mode starts out connecting: the page shows that at once, then the data or the offline notice.
  const [protocolWarning, setProtocolWarning] = useState<string | null>(isNodeDataSource ? 'CONNECTING' : null);
  // Nodes mode: false until the first node answer, so the sample snapshot is never shown as real data.
  const [hasNodeData, setHasNodeData] = useState(false);
  // Set while the node waits for the mint start height: the node's chain tip, for the blocks-to-go line.
  const [waiting, setWaiting] = useState<WaitingNodes | null>(null);
  const snapshotUpdateGuard = useRef(new SnapshotUpdateGuard()).current;
  const stageChangePending = useRef(false);

  const applyApiSnapshot = async (value: NodeSnapshot, revision: number) => {
    if (!snapshotUpdateGuard.isCurrent(revision)) return;
    const { mockStatusView } = await loadMockStatusView();
    if (!snapshotUpdateGuard.isCurrent(revision)) return;
    const protocolCheck = checkNodeProtocolData(mockStatusView, ACTIVE_NETWORK);
    if (!protocolCheck.ok) {
      setProtocolWarning(protocolCheck.field);
      return;
    }
    setProtocolWarning(null);
    setHasNodeData(true);
    setSnapshot((current) => ({
      ...value,
      ...(regtestConnected && current.feeRateSource === 'regtest'
        ? { feeRateSatPerVb: current.feeRateSatPerVb, feeRateSource: current.feeRateSource }
        : {}),
    }));
    markDataChanged();
  };

  const markDataChanged = () => setDataVersion((version) => version + 1);

  const refreshSnapshot = () => {
    const revision = snapshotUpdateGuard.capture();
    return api.getSnapshot().then(async (value) => {
      if (!stageChangePending.current) await applyApiSnapshot(value, revision);
    }).catch((error: unknown) => {
      const { warning, waiting: waitingNodes } = warningForSnapshotError(error);
      setWaiting(waitingNodes);
      setProtocolWarning(warning);
    });
  };

  const updateRegtestFeeRate = (feeRateSatPerVb: number) => {
    setSnapshot((current) => ({ ...current, feeRateSatPerVb, feeRateSource: 'regtest' }));
  };

  const restoreMockFeeRate = () => {
    setSnapshot((current) => {
      if (current.feeRateSource !== 'regtest') return current;
      return {
        ...current,
        feeRateSatPerVb: mockSnapshots.mint.feeRateSatPerVb,
        feeRateSource: mockSnapshots.mint.feeRateSource,
      };
    });
  };

  useEffect(() => {
    let active = true;
    let failures = 0;
    let refreshTimer = 0;
    const refreshActiveSnapshot = () => {
      const revision = snapshotUpdateGuard.capture();
      return api.getSnapshot().then(async (value) => {
        failures = 0;
        if (active && !stageChangePending.current) await applyApiSnapshot(value, revision);
      }).catch((error: unknown) => {
        failures += 1;
        const { warning, waiting: waitingNodes } = warningForSnapshotError(error);
        if (active) {
          setWaiting(waitingNodes);
          setProtocolWarning(warning);
        }
      });
    };
    // The first answer after failures clears the offline notice: the page recovers without a reload.
    const scheduleRefresh = () => {
      if (!active) return;
      refreshTimer = window.setTimeout(() => void refreshActiveSnapshot().then(scheduleRefresh),
        nextRefreshDelay(failures));
    };
    void refreshActiveSnapshot().then(scheduleRefresh);
    // The mock network mines a block every 30 s; nodes follow the real chain through the refresh above.
    const blockTimer = isNodeDataSource ? 0 : window.setInterval(() => {
      const revision = snapshotUpdateGuard.capture();
      void api.advanceBlock().then((value) => {
        if (active && !stageChangePending.current) applyApiSnapshot(value, revision);
      }).catch(() => {
        if (active) markSnapshotUnavailable(setProtocolWarning);
      });
    }, 30_000);
    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
      window.clearInterval(blockTimer);
    };
  }, [regtestConnected]);

  const changeStage = (next: NetworkStage) => {
    const revision = snapshotUpdateGuard.invalidate();
    stageChangePending.current = true;
    void api.setStage(next).then(async (value) => {
      if (!snapshotUpdateGuard.isCurrent(revision)) return;
      stageChangePending.current = false;
      const committedRevision = snapshotUpdateGuard.invalidate();
      await applyApiSnapshot(value, committedRevision);
    }).catch((error: unknown) => {
      if (!snapshotUpdateGuard.isCurrent(revision)) return;
      stageChangePending.current = false;
      if (isNodeDataSource) markSnapshotUnavailable(setProtocolWarning);
      else console.error('Unable to change the mock network stage.', error);
    });
  };

  const resetSnapshot = () => {
    const revision = snapshotUpdateGuard.invalidate();
    stageChangePending.current = true;
    void api.reset().then(async (value) => {
      if (!snapshotUpdateGuard.isCurrent(revision)) return;
      stageChangePending.current = false;
      const committedRevision = snapshotUpdateGuard.invalidate();
      await applyApiSnapshot(value, committedRevision);
    }).catch((error: unknown) => {
      if (!snapshotUpdateGuard.isCurrent(revision)) return;
      stageChangePending.current = false;
      if (isNodeDataSource) markSnapshotUnavailable(setProtocolWarning);
      else console.error('Unable to reset the mock network state.', error);
    });
  };

  return {
    snapshot,
    protocolWarning,
    waiting,
    hasNodeData,
    dataVersion,
    markDataChanged,
    refreshSnapshot,
    updateRegtestFeeRate,
    restoreMockFeeRate,
    changeStage,
    resetSnapshot,
  };
}
