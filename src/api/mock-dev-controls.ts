import { setDemoAvailableBalance } from '../wallet/claim-ledger';
import { mockMarketStore } from './mock-api';
import {
  demoExamplesSeeded,
  getActiveMockWallet,
  getMockSnapshot,
  setMockDivergenceActive,
  setDemoVoucherCount,
  setMockDemoRaceMode,
  switchMockWallet,
} from './mock-api';
import type { ZsatApi } from './types';

const exampleListingPrefix = 'demo-example-listing-';
const exampleSellerId = 'demo-example-seller';

type MockDevelopmentControls = {
  simulateSelectedLotRace(priceSatsPerZsat: number): boolean;
  clearExampleListings(): Promise<void>;
  getExampleLots(): Array<{ id: string; priceSatsPerZsat: number; amountAtomic: string }>;
  setDemoRaceMode(mode: 'random' | 'disabled' | 'forced'): void;
  setAvailableZsat(amountZsat: string): void;
  setVoucherCount(count: string): void;
  getAvailableZsat(): Promise<string>;
  getConfirmedTransactionCount(): Promise<number>;
  switchWallet(walletId: string): void;
  getWalletId(): string;
  getSnapshot(): ReturnType<typeof getMockSnapshot>;
  getBalance(): Promise<{ availableZsat: string; pendingZsat: string; voucherCount: string }>;
  getMyListings(): Promise<Array<{ id: string; amountAtomic: string; lotCount: number; status: string }>>;
  setDivergenceActive(active: boolean): void;
};

type MockControlWindow = Window & {
  __zsatMockControls?: MockDevelopmentControls;
};

export function installMockDevelopmentControls(api: Pick<
  ZsatApi,
  'getBalance' | 'getRecentTransactions' | 'getMyListings'
>): () => void {
  const controls: MockDevelopmentControls = {
    simulateSelectedLotRace(priceSatsPerZsat): boolean {
      const lot = mockMarketStore.getOpenLots().find((item) => (
        item.listingId.startsWith(exampleListingPrefix)
          && item.unitPriceSats === priceSatsPerZsat
      )) ?? mockMarketStore.getOpenLots().find((item) => (
        item.unitPriceSats === priceSatsPerZsat
      ));
      if (!lot || lot.height === null) return false;
      mockMarketStore.confirm('buy', {
        kind: 'buy',
        outputs: [],
        networkFeeSats: 0n,
        burnSats: 0n,
        marketLotIds: [`${lot.listingId}:${lot.lotIndex}`],
      }, lot.height);
      return true;
    },
    async clearExampleListings(): Promise<void> {
      await demoExamplesSeeded();
      mockMarketStore.removeListingsByOwner(exampleSellerId);
    },
    getExampleLots() {
      return mockMarketStore.getOpenLots()
        .filter((lot) => lot.listingId.startsWith(exampleListingPrefix))
        .map((lot) => ({
          id: `${lot.listingId}:${lot.lotIndex}`,
          priceSatsPerZsat: lot.unitPriceSats,
          amountAtomic: lot.valueAtomic,
        }));
    },
    setDemoRaceMode(mode): void {
      if (mode === 'random' || mode === 'disabled' || mode === 'forced') {
        setMockDemoRaceMode(mode);
      }
    },
    setAvailableZsat(amountZsat): void {
      if (!/^(0|[1-9][0-9]*)$/.test(amountZsat)) return;
      setDemoAvailableBalance(BigInt(amountZsat));
    },
    setVoucherCount(count): void {
      if (!/^(0|[1-9][0-9]{0,5})$/.test(count)) return;
      setDemoVoucherCount(BigInt(count));
    },
    async getAvailableZsat(): Promise<string> {
      return (await api.getBalance()).availableZsat.toString();
    },
    async getConfirmedTransactionCount(): Promise<number> {
      return (await api.getRecentTransactions()).length;
    },
    switchWallet(walletId): void {
      if (walletId !== 'wallet-1' && walletId !== 'wallet-2') return;
      switchMockWallet(walletId);
    },
    setDivergenceActive(active): void {
      setMockDivergenceActive(active);
    },
    getWalletId(): string {
      return getActiveMockWallet();
    },
    getSnapshot() {
      return getMockSnapshot();
    },
    async getBalance() {
      const balance = await api.getBalance();
      return {
        availableZsat: balance.availableZsat.toString(),
        pendingZsat: balance.pendingZsat.toString(),
        voucherCount: balance.voucherCount.toString(),
      };
    },
    async getMyListings() {
      return (await api.getMyListings()).map((listing) => ({
        id: listing.id,
        amountAtomic: listing.amountAtomic.toString(),
        lotCount: listing.lotCount,
        status: listing.status,
      }));
    },
  };
  const controlWindow = window as MockControlWindow;
  controlWindow.__zsatMockControls = controls;
  return () => {
    delete controlWindow.__zsatMockControls;
  };
}

export function setMockDivergencePaused(active: boolean): void {
  setMockDivergenceActive(active);
}
