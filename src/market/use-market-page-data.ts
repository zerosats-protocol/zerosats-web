import { useEffect, useRef, useState } from 'preact/hooks';
import type { ZsatApi, ApiBalance, ApiListing, ApiNetworkStatus } from '../api';
import type { NetworkStage, NodeSnapshot } from '../node/snapshot-types';
import { requestRegtestMarket, subscribeToRegtest } from '../wallet/regtest-actions';
import type { RegtestMarketSnapshot, RegtestStatus } from '../wallet/regtest-client';
import { selectDataSource } from '../wallet/claim-availability';
import type { MarketLot } from '../pages/MarketBuyPanel';
import { getOpenLots } from './market-lots';
import { readMarketPageApiData } from './market-page-api-data';
import { isNodeDataSource } from '../api/node-data-source';
import {
  getWalletSession, isWalletConnected, isWalletConnectionPending, subscribeToCurrentWalletConnection,
  subscribeToCurrentWalletConnectionPending,
} from '../wallet/wallet-connection-state';
import { isTick } from './quotes';
import { readNodeView } from '../api/node-data-source';
import { getActiveDerivedWallet } from '../wallet/derived-wallet-state';
import { SITE_MODULE_UNAVAILABLE } from '../api/node-client-errors';
import type { Translator } from '../pages/page-types';

const REGTEST_MARKET_SNAPSHOT_READ_FAILED = 'REGTEST_MARKET_SNAPSHOT_READ_FAILED';
const MARKET_API_READ_FAILED = 'MARKET_API_READ_FAILED';
const MARKET_PRICE_READ_FAILED = 'MARKET_PRICE_READ_FAILED';

// The ladder read failure as the page says it: a part of the site that did not load asks for a reload (L-2).
export function marketApiReadErrorText(t: Translator, code: string): string {
  if (code === SITE_MODULE_UNAVAILABLE) return t('errors.siteModuleUnavailable');
  return t('market.apiSnapshotUnavailable', { code });
}

// Whose listings My trades reads: the connected account's address and the ZSAT identity the listings are read for
// (ownerPk, Fable tenth review L-3), each '' while unknown; null without a wallet.
function currentWalletKey(): string | null {
  if (!isWalletConnected()) return null;
  return `${getWalletSession()?.bitcoinAddress ?? ''}:${getActiveDerivedWallet()?.ownerPk ?? ''}`;
}

export function selectCurrentMarketPrice(input: {
  useRegtestMarket: boolean;
  hasReplay: boolean;
  replayPrice: number | null;
  isNodeDataSource: boolean;
  nodePrice: unknown;
  marketOpen: boolean;
  openingPrice: number;
}): number | null {
  if (!input.marketOpen) return null;
  if (input.useRegtestMarket) return input.hasReplay ? input.replayPrice : null;
  if (input.isNodeDataSource) {
    return typeof input.nodePrice === 'number' && isTick(input.nodePrice) ? input.nodePrice : null;
  }
  return input.openingPrice;
}

export function priceAfterRefresh(previousPrice: number | null, refreshedPrice: unknown): number | null {
  return typeof refreshedPrice === 'number' && isTick(refreshedPrice) ? refreshedPrice : previousPrice;
}

export function useMarketPageData(input: {
  api: ZsatApi;
  dataVersion: number;
  stage: NetworkStage;
  snapshot: NodeSnapshot;
  openingPrice: number;
}) {
  const [regtest, setRegtest] = useState<RegtestStatus | null>(null);
  const [regtestMarketData, setRegtestMarketData] = useState<RegtestMarketSnapshot | null>(null);
  const [marketReadErrorCode, setMarketReadErrorCode] = useState<string | null>(null);
  const [marketApiReadErrorCode, setMarketApiReadErrorCode] = useState<string | null>(null);
  const [nodePrice, setNodePrice] = useState<number | null>(null);
  const [nodePriceErrorCode, setNodePriceErrorCode] = useState<string | null>(null);
  const [apiLots, setApiLots] = useState<MarketLot[]>([]);
  // Whether the open lots have been read once: until then the ladder cannot tell an empty price from an unread one.
  const [apiLotsRead, setApiLotsRead] = useState(false);
  const [apiLotsCapped, setApiLotsCapped] = useState(false);
  const [ownListings, setOwnListings] = useState<ApiListing[]>([]);
  const ownListingsRef = useRef<ApiListing[]>([]);
  const [ownListingsReadFailed, setOwnListingsReadFailed] = useState(false);
  const [walletConnected, setWalletConnected] = useState(isWalletConnected);
  const [walletKey, setWalletKey] = useState(currentWalletKey);
  // The wallet whose listings ownListings holds; undefined before the first read. My trades went back
  // to "Loading your listings…" on every 15 s refresh. Only the first read for a wallet shows it; later refreshes
  // replace the listings in the background.
  const ownListingsOwner = useRef<string | null | undefined>(undefined);
  const [connectionPending, setConnectionPending] = useState(isWalletConnectionPending);
  const [ownListingsLoading, setOwnListingsLoading] = useState(isNodeDataSource && isWalletConnected());
  const [balance, setBalance] = useState<ApiBalance | null>(null);
  const [networkStatus, setNetworkStatus] = useState<ApiNetworkStatus | null>(null);
  const marketSource = selectDataSource(regtest, regtestMarketData, null);
  const useRegtestMarket = import.meta.env.DEV && marketSource.source === 'regtest';

  useEffect(() => {
    if (!isNodeDataSource || useRegtestMarket) return;
    let active = true;
    const refresh = () => {
      void readNodeView((client) => client.marketPrice()).then((view) => {
        if (!active) return;
        const price = view?.currentPrice;
        if (price === null || price === undefined || !isTick(price)) {
          setNodePriceErrorCode(MARKET_PRICE_READ_FAILED);
          return;
        }
        setNodePrice((previousPrice) => priceAfterRefresh(previousPrice, price));
        setNodePriceErrorCode(null);
      }).catch(() => {
        if (!active) return;
        setNodePriceErrorCode(MARKET_PRICE_READ_FAILED);
      });
    };
    // No timer of its own: the snapshot refresh (every 15 s) bumps dataVersion, and that runs this again.
    refresh();
    return () => {
      active = false;
    };
  }, [useRegtestMarket, input.dataVersion]);

  useEffect(() => subscribeToRegtest(setRegtest), []);

  useEffect(() => subscribeToCurrentWalletConnection((connected) => {
    setWalletConnected(connected);
    setWalletKey(currentWalletKey());
  }), []);
  useEffect(() => subscribeToCurrentWalletConnectionPending(setConnectionPending), []);

  // Only nodes mode needs a connected wallet to read its own listings; the example market keeps its own.
  const readOwnListings = walletConnected || !isNodeDataSource;

  useEffect(() => {
    let active = true;
    if (!readOwnListings) {
      ownListingsOwner.current = undefined;
      ownListingsRef.current = [];
      setOwnListings([]);
      setOwnListingsReadFailed(false);
      setOwnListingsLoading(false);
    } else if (ownListingsOwner.current !== walletKey) {
      // Another wallet's listings are not shown while this one's are read.
      ownListingsRef.current = [];
      setOwnListings([]);
      setOwnListingsLoading(true);
    }
    const refreshMarketApi = async () => {
      try {
        const result = await readMarketPageApiData(input.api, readOwnListings, ownListingsRef.current, (lots) => {
          if (!active) return;
          setApiLots(lots.map((lot) => ({ ...lot })));
          setApiLotsRead(true);
        });
        if (!active) return;
        if (result.openLots !== null) {
          setApiLots(result.openLots.map((lot) => ({ ...lot })));
          setApiLotsRead(true);
          setApiLotsCapped(result.openLotsCapped);
        }
        if (readOwnListings) ownListingsOwner.current = walletKey;
        ownListingsRef.current = result.ownListings;
        setOwnListings(result.ownListings);
        setOwnListingsReadFailed(result.ownListingsReadFailed);
        setOwnListingsLoading(false);
        setBalance(result.balance);
        setNetworkStatus(result.networkStatus);
        const ladderReadErrorCode = result.openLotsReadErrorCode ?? MARKET_API_READ_FAILED;
        setMarketApiReadErrorCode(result.openLots === null ? ladderReadErrorCode : null);
      } catch {
        if (active) {
          if (readOwnListings) ownListingsOwner.current = walletKey;
          setMarketApiReadErrorCode(MARKET_API_READ_FAILED);
          setOwnListingsLoading(false);
        }
      }
    };
    void refreshMarketApi();
    return () => {
      active = false;
    };
  }, [input.api, input.dataVersion, readOwnListings, walletKey]);

  useEffect(() => {
    if (!useRegtestMarket) {
      setRegtestMarketData(null);
      setMarketReadErrorCode(null);
      return;
    }
    let active = true;
    const refresh = () => requestRegtestMarket()
      .then((value) => {
        if (!active) return;
        setRegtestMarketData(value);
        setMarketReadErrorCode(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMarketReadErrorCode(getRegtestMarketErrorCode(error));
      });
    void refresh();
    const timer = window.setInterval(refresh, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [useRegtestMarket]);

  const marketData = marketSource.data;
  const hasReplay = Boolean(marketData?.available);
  const marketOpen = useRegtestMarket
    ? hasReplay && Boolean(marketData?.marketOpen)
    : input.stage === 'market';
  const currentPrice = selectCurrentMarketPrice({ useRegtestMarket, hasReplay,
    replayPrice: marketData?.currentPrice ?? null, isNodeDataSource, nodePrice, marketOpen,
    openingPrice: input.openingPrice });
  const gateNodes = useRegtestMarket
    ? marketData?.validNodeCount ?? null
    : input.snapshot.stakedNodeCount;
  const priceDownTicksRemaining = useRegtestMarket
    ? marketData?.priceDownTicksRemaining
    : input.snapshot.priceDownTicksRemaining;
  const nextPriceDownAllowedHeight = useRegtestMarket
    ? marketData?.nextPriceDownAllowedHeight
    : input.snapshot.nextPriceDownAllowedHeight;

  return {
    apiLots,
    balance,
    currentPrice,
    gateNodes,
    hasReplay,
    marketData,
    marketApiReadErrorCode,
    nodePriceErrorCode,
    marketOpen,
    marketReadErrorCode,
    nextPriceDownAllowedHeight,
    networkStatus,
    openLots: useRegtestMarket ? getOpenLots(marketData) : apiLots,
    lotsRead: useRegtestMarket ? hasReplay : apiLotsRead,
    lotsCapped: !useRegtestMarket && apiLotsCapped,
    ownListings,
    ownListingsLoading,
    ownListingsReadFailed,
    walletConnected,
    connectionPending,
    priceDownTicksRemaining,
    useRegtestMarket,
  };
}

function getRegtestMarketErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error
    && typeof error.code === 'string') return error.code;
  return REGTEST_MARKET_SNAPSHOT_READ_FAILED;
}
