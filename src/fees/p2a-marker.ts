// Every carrier transaction the wallet funds (MINT, BUY and the others) pays a P2A marker output of a fixed amount:
// the validator's P2A_MARKER_SATS, loaded with the wallet entry so it stays out of the entry bundle. The node's status
// view config is read only when that export is missing, once per page load.
import { useEffect, useState } from 'preact/hooks';
import { isNodeDataSource, readNodeView } from '../api/node-data-source';
import type { TransactionSummary } from '../api/types';

let cached: Promise<bigint | null> | null = null;

export function p2aMarkerSatsFromConfig(statusView: Record<string, unknown>): bigint | null {
  const config = statusView.config as { market?: { p2a_marker_sats?: unknown }; mint?: { p2a_marker_sats?: unknown } }
    | undefined;
  const value = config?.market?.p2a_marker_sats ?? config?.mint?.p2a_marker_sats;
  return Number.isSafeInteger(value) && Number(value) >= 0 ? BigInt(Number(value)) : null;
}

async function loadP2aMarkerSats(): Promise<bigint | null> {
  const { P2A_MARKER_SATS } = await import('zerosats-validator/wallet-browser');
  if (typeof P2A_MARKER_SATS === 'bigint') return P2A_MARKER_SATS;
  return p2aMarkerSatsFromConfig(await readNodeView((client) => client.statusViewRaw()));
}

export function readP2aMarkerSats(): Promise<bigint | null> {
  if (!isNodeDataSource) return Promise.resolve(null);
  cached ??= loadP2aMarkerSats()
    .catch(() => {
      cached = null;
      return null;
    });
  return cached;
}

// null until read, or when the node did not say; totals then show without it rather than guessing.
export function useP2aMarkerSats(): bigint | null {
  const [sats, setSats] = useState<bigint | null>(null);
  useEffect(() => {
    let active = true;
    void readP2aMarkerSats().then((value) => {
      if (active) setSats(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return sats;
}

// One rule for every confirmation: the wallet funds the P2A marker output of each transaction it pays for. A
// full-privacy relay is paid by the node, so it shows no marker line.
export function walletFundsP2aMarker(summary: Pick<TransactionSummary, 'networkFeePayer'>): boolean {
  return summary.networkFeePayer !== 'node';
}
