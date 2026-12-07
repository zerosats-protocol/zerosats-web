import type { ApiListing } from './types';
import type { ScanCursor } from '../wallet/scan-cursor';
import { MAX_LIST_LOTS } from 'zerosats-validator/consensus/params';

type RecordValue = Record<string, unknown>;
type MarketLot = RecordValue & {
  valueAtomic: string | bigint;
  unitPriceSats: number | string;
  status: string;
};

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCanonicalPositiveInteger(value: unknown): boolean {
  return typeof value === 'bigint' && value > 0n
    || typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    || typeof value === 'string' && /^[1-9][0-9]*$/.test(value);
}

function listingLots(value: unknown): MarketLot[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LIST_LOTS) return null;
  if (!value.every((lot) => isRecord(lot)
    && Number.isSafeInteger(lot.lotIndex) && (lot.lotIndex as number) >= 0
    && (lot.lotIndex as number) < MAX_LIST_LOTS
    && isCanonicalPositiveInteger(lot.valueAtomic)
    && isCanonicalPositiveInteger(lot.unitPriceSats)
    && ['open', 'filled', 'cancelled', 'upgrade_expired'].includes(String(lot.status))
    && (lot.anchorSpentInMempool === undefined || typeof lot.anchorSpentInMempool === 'boolean'))) return null;
  if (new Set(value.map((lot) => lot.lotIndex)).size !== value.length) return null;
  return value as MarketLot[];
}

function assignedStakeField(value: unknown): { assignedStakeTxid?: string | null } {
  if (value === null) return { assignedStakeTxid: null };
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? { assignedStakeTxid: value } : {};
}

function listingStatus(lots: MarketLot[]): ApiListing['status'] | null {
  // A lot left open when a rule upgrade activated (upgrade_expired) is still the seller's to cancel.
  if (lots.some((lot) => lot.status === 'open' || lot.status === 'upgrade_expired')) return 'open';
  if (lots.every((lot) => lot.status === 'filled')) return 'filled';
  if (lots.some((lot) => lot.status === 'cancelled')) return 'cancelled';
  return null;
}

export function projectNodeMyListings(
  cursorListings: ScanCursor['listings'],
  marketListings: readonly Record<string, unknown>[],
): ApiListing[] {
  const marketById = new Map<string, RecordValue>();
  for (const marketListing of marketListings) {
    if (!isRecord(marketListing)) continue;
    const id = marketListing.id ?? marketListing.txid;
    if (typeof id === 'string') marketById.set(id.toLowerCase(), marketListing);
  }

  const result: ApiListing[] = [];
  for (const cursorListing of cursorListings) {
    if (!isRecord(cursorListing) || typeof cursorListing.listingTxid !== 'string') continue;
    const id = cursorListing.listingTxid.toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(id)) continue;
    const marketListing = marketById.get(id);
    const lots = listingLots(marketListing?.lots);
    if (!lots) continue;
    const status = listingStatus(lots);
    if (!status) continue;

    try {
      const amountAtomic = lots.reduce((total, lot) => total + BigInt(lot.valueAtomic), 0n);
      const priceSatsPerZsat = BigInt(String(lots[0].unitPriceSats));
      if (amountAtomic <= 0n || priceSatsPerZsat <= 0n
        || lots.some((lot) => BigInt(String(lot.unitPriceSats)) !== priceSatsPerZsat)) continue;
      result.push({
        id, priceSatsPerZsat, amountAtomic, lotCount: lots.length, status,
        ...assignedStakeField(marketListing?.assignedStakeTxid),
        lots: lots.map((lot) => ({
          lotIndex: Number(lot.lotIndex),
          valueAtomic: String(lot.valueAtomic),
          status: lot.status as 'open' | 'filled' | 'cancelled' | 'upgrade_expired',
          ...(lot.anchorSpentInMempool === undefined ? {}
            : { anchorSpentInMempool: lot.anchorSpentInMempool as boolean }),
        })),
      });
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof TypeError) continue;
      throw error;
    }
  }
  return result;
}

export async function getNodeMyListings(): Promise<ApiListing[]> {
  const { getActiveDerivedWallet } = await import('../wallet/key-derivation');
  const derived = getActiveDerivedWallet();
  if (!derived) return [];
  const { ACTIVE_NETWORK } = await import('../node/network');
  const { mergeLocalListings } = await import('../wallet/local-listings');
  const identity = { ownerPk: derived.ownerPk };

  const [{ readNodeWalletCursor }, { nodeTxBackend }] = await Promise.all([
    import('./node-wallet-balance'),
    import('../wallet/node-tx-backend'),
  ]);
  const [cursor, backend] = await Promise.all([readNodeWalletCursor(), nodeTxBackend()]);
  const statusView = await backend.statusView();
  const market = statusView.market;
  if (!isRecord(market) || !Array.isArray(market.listings)) return mergeLocalListings(ACTIVE_NETWORK, identity, []);
  return mergeLocalListings(ACTIVE_NETWORK, identity, projectNodeMyListings(cursor.listings, market.listings));
}
