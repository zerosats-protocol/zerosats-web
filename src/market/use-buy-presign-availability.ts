import { useEffect, useState } from 'preact/hooks';
import type { MarketLot } from '../pages/MarketBuyPanel';
import { isNodeDataSource } from '../api/node-data-source';
import { getBuyableLotsAtPrice, getOpenLotAtomicByPrice } from './market-lots';
import { marketLotKey, type BuyPresignStatuses } from './buy-presign-availability';
import { readAgreeingBuyPresignAvailability } from './agreeing-presign-availability';

// Read again whenever refreshVersion changes (the page's dataVersion, bumped by the 15 s snapshot refresh): no timer
// of its own, so the page runs one poll loop.
export function useBuyPresignAvailability(lots: readonly MarketLot[], enabled: boolean,
  refreshVersion: number): BuyPresignStatuses {
  const key = lots.map(marketLotKey).join(',');
  const [snapshot, setSnapshot] = useState<{ key: string; statuses: BuyPresignStatuses }>({
    key: '', statuses: {},
  });
  useEffect(() => {
    if (!enabled || lots.length === 0) return;
    let active = true;
    const refresh = async () => {
      try {
        const statuses = await readAgreeingBuyPresignAvailability(lots, (partial) => {
          if (active) setSnapshot({ key, statuses: partial });
        });
        if (active) setSnapshot({ key, statuses });
      } catch {
        if (active) setSnapshot({ key, statuses: Object.fromEntries(lots.map((lot) => [
          marketLotKey(lot), 'error',
        ])) });
      }
    };
    void refresh();
    return () => {
      active = false;
    };
  }, [key, enabled, refreshVersion]);
  if (!enabled) return Object.fromEntries(lots.map((lot) => [marketLotKey(lot), 'ready']));
  return snapshot.key === key ? snapshot.statuses : {};
}

export function useBuyMarketLots(input: {
  openLots: MarketLot[];
  priceSatsPerZsat: number;
  localBuyTxid?: string | null;
  useRegtestMarket: boolean;
  regtestLotsByPrice?: Record<string, string>;
  refreshVersion: number;
}) {
  const { openLots, priceSatsPerZsat, localBuyTxid, useRegtestMarket } = input;
  const lotsAtSelectedPrice = openLots.filter((lot) => lot.status === 'open'
    && lot.unitPriceSats === priceSatsPerZsat);
  const presignStatuses = useBuyPresignAvailability(
    lotsAtSelectedPrice, isNodeDataSource && !useRegtestMarket, input.refreshVersion,
  );
  return {
    lotsAtSelectedPrice,
    presignStatuses,
    listedLotsByPrice: getOpenLotAtomicByPrice(openLots, false, localBuyTxid),
    lotsByPrice: useRegtestMarket ? input.regtestLotsByPrice ?? {}
      : getOpenLotAtomicByPrice(openLots, false, localBuyTxid, isNodeDataSource ? presignStatuses : undefined),
    tradingLotsByPrice: getOpenLotAtomicByPrice(openLots, true, localBuyTxid),
    buyableLotsAtSelectedPrice: getBuyableLotsAtPrice(
      openLots, priceSatsPerZsat, localBuyTxid, presignStatuses,
    ),
  };
}
