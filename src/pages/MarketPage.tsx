import { useEffect, useState } from 'preact/hooks';
import { isTick } from '../market/quotes';
import { hasHigherLadderPage, visibleMarketLadder } from '../market/ladder';
import { listingMinimumForRuleVersion, minimumStandardLotZsat, splitIntoStandardLots } from '../market/list-lot-limits';
import { ATOMIC_PER_ZSAT } from 'zerosats-validator/price-ticks';
import { PageFrame } from '../components/PageFrame';
import { TestnetNotice } from '../components/TestnetNotice';
import { MarketBuyPanel, type MarketLot } from './MarketBuyPanel';
import { applyAutofilledReferral } from '../market/autofilled-referral';
import { useMarketReferralCode } from '../market/use-market-referral-code';
import { MarketListPanel } from './MarketListPanel';
import { MarketMineListings } from './MarketMineListings';
import { MarketMyTrades, type MarketTradesView } from './MarketMyTrades';
import { MarketPriceLadder } from './MarketPriceLadder';
import { MarketGlossary } from './MarketGlossary';
import type { PageProps } from './page-types';
import {
  MAX_LIST_LOTS,
  ANCHOR_REFUND_SATS_PER_SHARE,
  PRICE_NO_BUYER_TIMEOUT_BLOCKS,
} from 'zerosats-validator/consensus/params';
import { getMarketOpeningPrice } from '../market/opening-price';
import type { ZsatApi } from '../api';
import { getNoReferrerPayoutAvailability } from '../market/no-referrer-payout';
import { createMarketTransactionHandlers } from '../market/use-market-transactions';
import { useP2aMarkerSats } from '../fees/p2a-marker';
import { getBurnAmountAtomic, getLotGrossPricesSats } from '../market/transaction-summaries';
import { marketApiReadErrorText, useMarketPageData } from '../market/use-market-page-data';
import { useSelectedMarketPrice } from '../market/use-selected-market-price';
import { getRequiredVouchers, selectPrivacyPaymentMode } from '../wallet/privacy-payment-mode';
import { IS_DEMO_BUILD } from '../build-mode';
import { isNodeDataSource } from '../api/node-data-source';
import { getBalanceShortfall } from '../wallet/balance-shortfall';
import { ACTIVE_NETWORK } from '../node/network';
import { useMarketPanelFocus } from '../market/use-market-panel-focus';
import { DigestWarnings, getDigestWarningCodes } from '../components/DigestWarnings';
import { DisplayNodeCoverage } from '../components/DisplayNodeCoverage';
import { LineTailText } from '../components/LineTailText';
import { usePresignDeliveries } from '../market/use-presign-deliveries';
import { useBuyMarketLots } from '../market/use-buy-presign-availability';
import { useMarketBuySelection } from '../market/use-market-buy-selection';
import { MarketOwnListingsNotice } from './MarketOwnListingsNotice';
import { BalanceScanNotice } from '../components/BalanceScanNotice';
import { useReferralCode } from '../referral/use-referral-code';
import { useCancelLotSelection } from '../market/use-cancel-lot-selection';
import { isLotTrading } from '../market/market-lots';
import { closestBuyablePrice } from '../market/price-selection';
import { marketNetworkLabel } from '../market/network-label';
import { marketActionReadiness } from '../market/market-action-readiness';
type MarketTab = 'buy' | 'list' | 'mine';
export function MarketPage({ api, locale, t, stage, snapshot, onTransaction, onNavigate, dataVersion, localBuyTxid,
  tradesView }: PageProps & {
  api: ZsatApi; dataVersion: number; localBuyTxid?: string | null; tradesView?: MarketTradesView;
}) {
  const [tab, setTab] = useState<MarketTab>(tradesView === undefined ? 'buy' : 'mine');
  useEffect(() => {
    if (tradesView !== undefined) setTab('mine');
  }, [tradesView]);
  const requestPanelFocus = useMarketPanelFocus(tab);
  const openingPrice = getMarketOpeningPrice(snapshot.mintedShares);
  const marketState = useMarketPageData({ api, dataVersion, stage, snapshot, openingPrice });
  const p2aMarkerSats = useP2aMarkerSats();
  const divergenceWarnings = getDigestWarningCodes(
    marketState.networkStatus?.digestConsensusRecord ?? null,
    marketState.networkStatus?.bitcoinHeight,
  );
  const {
    balance, currentPrice, gateNodes, hasReplay,
    marketData,
    marketApiReadErrorCode,
    nodePriceErrorCode,
    marketOpen,
    marketReadErrorCode,
    openLots,
    ownListings,
    useRegtestMarket,
  } = marketState;
  const availablePrices = openLots.filter((lot) => lot.status === 'open' && !isLotTrading(lot, localBuyTxid))
    .map((lot) => lot.unitPriceSats);
  const { selectedPrice, selectPrice } = useSelectedMarketPrice(openingPrice, currentPrice, availablePrices);
  const [direction, setDirection] = useState<'up' | 'down'>('up');
  // Pages of higher prices shown above the current price's page (founder feedback 11-09: high listings).
  const [higherPages, setHigherPages] = useState(0);
  const [amount, setAmount] = useState('');
  const [privacyPreference, setPrivacyPreference] = useState<'auto' | 'full' | 'semi'>('auto');
  const { selectedCancelLots, toggleCancelLot, clearCancelLots, narrowCancelLots } = useCancelLotSelection(ownListings);
  const { code: storedReferralCode, updateCode: updateReferralCode, autofilled } = useReferralCode(ACTIVE_NETWORK);
  const { code: referralCode, check: referralCheck } = applyAutofilledReferral({
    code: storedReferralCode, autofilled, check: useMarketReferralCode(storedReferralCode, dataVersion),
  });
  // A bound payer address buys with its bound referrer; the typed code or a link's code is ignored.
  const effectiveReferralCode = referralCheck.bound ? '' : referralCode;
  const [marketNotice, setMarketNotice] = useState('');
  const presignState = usePresignDeliveries(`${marketState.walletConnected}:${tab}`,
    () => setMarketNotice(t('market.presignUploadUnavailable')));
  const noReferrerPayout = getNoReferrerPayoutAvailability();
  // A retry with nothing to upload, or during an upload, says so instead of doing nothing (Fable reviews L-4, L-C).
  const retryPresignDelivery = () => {
    presignState.retry().then((uploads) => {
      if (uploads === 'uploading') setMarketNotice(t('market.presignUploading'));
      else if (uploads === 0) setMarketNotice(t('market.presignNothingToUpload'));
    }, () => setMarketNotice(t('market.presignUploadUnavailable')));
  };
  const priceSatsPerZsat = selectedPrice;
  const amountNumber = Number(amount);
  const totalAmount = BigInt(
    Number.isSafeInteger(amountNumber) && amountNumber > 0 ? amountNumber : 0,
  );
  // f3: the amount lists as the fewest standard lots; what no standard lot carries stays in the wallet. The smallest
  // lot follows the minimum lot price of the rule version the nodes report; without one nothing is listed.
  const listingMinimum = listingMinimumForRuleVersion(marketState.networkStatus?.ruleVersion);
  const minimumLotZsat = 'reasonCode' in listingMinimum
    ? null : minimumStandardLotZsat(priceSatsPerZsat, listingMinimum.minimumLotSats);
  const listingSplit = minimumLotZsat === null
    ? { lotsZsat: [], listedZsat: 0n, remainderZsat: totalAmount }
    : splitIntoStandardLots(totalAmount, minimumLotZsat);
  const listingLotsAtomic = listingSplit.lotsZsat.map((lotZsat) => lotZsat * ATOMIC_PER_ZSAT);
  const listingParts = listingLotsAtomic.length;
  const listVoucherRequirement = getRequiredVouchers(
    'LIST',
    snapshot.feeRateSatPerVb,
    { lotCount: Math.max(1, listingParts) },
  );
  const privacy = selectPrivacyPaymentMode(privacyPreference, IS_DEMO_BUILD,
    balance?.voucherCount ?? 0n, listVoucherRequirement, 'LIST', ACTIVE_NETWORK);
  const validAmount = isTick(priceSatsPerZsat)
    && Number.isSafeInteger(amountNumber)
    && listingParts > 0;
  const burnAmountAtomic = validAmount && currentPrice !== null
    ? getBurnAmountAtomic(listingLotsAtomic, priceSatsPerZsat, currentPrice)
    : null;
  const transactionsSupported = IS_DEMO_BUILD || isNodeDataSource;
  const { submitAvailable: marketSubmitAvailable, cancelAvailable, noteKey: actionNoteKey } = marketActionReadiness({
    transactionsSupported, marketOpen, currentPrice, priceErrorCode: nodePriceErrorCode,
    ownListingsLoading: marketState.ownListingsLoading });
  const listingBalanceShortfall = getBalanceShortfall(listingSplit.listedZsat, balance?.availableZsat ?? null);
  const { lotsAtSelectedPrice, presignStatuses, listedLotsByPrice, lotsByPrice,
    tradingLotsByPrice, buyableLotsAtSelectedPrice } = useBuyMarketLots({
    openLots, priceSatsPerZsat, localBuyTxid, useRegtestMarket,
    regtestLotsByPrice: marketData?.openLotAtomicByPrice, refreshVersion: dataVersion,
  });
  const tickRows = currentPrice === null
    ? []
    : visibleMarketLadder(currentPrice, direction, listedLotsByPrice, higherPages);
  const canShowHigher = direction === 'down'
    || (currentPrice !== null && hasHigherLadderPage(currentPrice, higherPages));
  // "Lower" first walks back through the higher pages, then turns the ladder downward; "higher" does the reverse.
  const pageLadder = (toward: 'up' | 'down') => {
    if (toward === 'up' && direction === 'up') setHigherPages(higherPages + 1);
    else if (toward === 'down' && direction === 'up' && higherPages > 0) setHigherPages(higherPages - 1);
    else {
      setHigherPages(0);
      setDirection(toward);
    }
  };
  const closestAvailablePrice = currentPrice === null || availablePrices.length === 0
    ? null
    : closestBuyablePrice(currentPrice, availablePrices);
  const { selectedLots, setSelectedLots, desiredBuyAmount, autoSelectNotice, amountChoice, chooseAmountOption,
    toggleSelectedLot, autoSelectOldestLots, setDesiredBuyAmountAndSelect, selectTypedAmountNow, selectLotsAtPrice,
    amountPending,
  } = useMarketBuySelection({
    openLots, buyableLots: buyableLotsAtSelectedPrice, priceSatsPerZsat, localBuyTxid,
    presignStatuses, nodeMode: isNodeDataSource && !useRegtestMarket, t,
  });
  const selectListPrice = (nextPriceSatsPerZsat: number) => {
    requestPanelFocus();
    selectPrice(nextPriceSatsPerZsat);
    setTab('list');
  };
  const selectBuyPrice = (nextPriceSatsPerZsat: number) => {
    requestPanelFocus();
    selectPrice(nextPriceSatsPerZsat);
    selectLotsAtPrice(nextPriceSatsPerZsat);
    setTab('buy');
  };
  const marketTransactions = createMarketTransactionHandlers({
    snapshot,
    t,
    onTransaction,
    priceSatsPerZsat,
    listingLotsAtomic,
    currentPriceSatsPerZsat: currentPrice,
    privacy,
    listVoucherRequirement,
    selectedLots,
    lotsAtSelectedPrice: buyableLotsAtSelectedPrice,
    referralCode: effectiveReferralCode,
    referralCheck,
    ownListings,
    selectedCancelLots,
    marketLots: openLots,
    onListConfirmed: () => setMarketNotice(t('market.listConfirmed')),
    onBuyConfirmed: () => {
      setSelectedLots([]);
      setMarketNotice(t('market.buyConfirmed'));
    },
    onCancelConfirmed: () => {
      clearCancelLots();
      setMarketNotice(t('market.cancelConfirmed'));
    },
    onCancelSelectionNarrowed: narrowCancelLots,
    onError: setMarketNotice,
  });
  return <PageFrame locale={locale} t={t} notice={<TestnetNotice locale={locale} t={t} />}
    eyebrow={<>{t('market.eyebrow')} / {marketNetworkLabel(ACTIVE_NETWORK)} /{' '}
      <span class="market-stage-label">{t(`stage.${stage}`)}</span></>}
    title={t('market.title')}
    subtitle={t('market.subtitle')}
  >
    {marketReadErrorCode && <p class="market-disabled-note" role="alert">
      {t('market.regtestSnapshotUnavailable', { code: marketReadErrorCode })}
    </p>}
    {marketApiReadErrorCode && <p class="market-disabled-note" role="alert">
      {marketApiReadErrorText(t, marketApiReadErrorCode)}
    </p>}
    {nodePriceErrorCode && marketOpen && <p class="market-disabled-note" role="alert">
      {t('market.priceUnavailable', { code: nodePriceErrorCode })}
    </p>}
    <MarketOwnListingsNotice visible={marketState.ownListingsReadFailed} t={t} />
    <DigestWarnings warnings={divergenceWarnings} t={t} />
    <DisplayNodeCoverage nodes={marketState.networkStatus?.displayNodes} t={t} />
    {!isNodeDataSource && <p class="demo-note">{t('common.exampleData')}</p>}
    {marketNotice && <p class="inline-result" role="status"><LineTailText text={marketNotice} locale={locale} /></p>}
    <div class="market-workspace">
      <MarketPriceLadder locale={locale} t={t} snapshot={snapshot} marketData={marketData}
        priceDownTicksRemaining={marketState.priceDownTicksRemaining}
        nextPriceDownAllowedHeight={marketState.nextPriceDownAllowedHeight}
        hasReplay={hasReplay} lotsRead={marketState.lotsRead} lotsCapped={marketState.lotsCapped}
        isRegtest={useRegtestMarket} marketOpen={marketOpen}
        currentPrice={currentPrice} selectedPrice={selectedPrice} gateNodes={gateNodes}
        timeoutBlocks={PRICE_NO_BUYER_TIMEOUT_BLOCKS} tickRows={tickRows} lotsByPrice={lotsByPrice}
        tradingLotsByPrice={tradingLotsByPrice} listedLotsByPrice={listedLotsByPrice}
        direction={direction} canShowHigher={canShowHigher} onSelectList={selectListPrice}
        onSelectBuy={selectBuyPrice} onChangeDirection={pageLadder} />
      <div class="market-trade-panel">
        <div class="market-tabs" role="tablist" aria-label={t('market.tabs')}>
          {(['buy', 'list', 'mine'] as const).map((item) => <button
            role="tab" aria-selected={tab === item} class={tab === item ? 'active' : ''}
            onClick={() => setTab(item)} key={item}>
            {t(`market.tab.${item}`)}
          </button>)}
        </div>
        {tab !== 'mine' && <BalanceScanNotice api={api} dataVersion={dataVersion} t={t} />}
        {tab === 'buy' && <MarketBuyPanel
          className="market-action-panel-buy" p2aMarkerSats={p2aMarkerSats}
          t={t} selectedPrice={priceSatsPerZsat} marketOpen={marketOpen}
          closestAvailablePrice={closestAvailablePrice} onSelectPrice={selectBuyPrice}
          marketSubmitAvailable={marketSubmitAvailable} actionNoteKey={actionNoteKey}
          lots={lotsAtSelectedPrice} presignStatuses={presignStatuses}
          localBuyTxid={localBuyTxid} lotsReadFailed={marketApiReadErrorCode !== null}
          lotsReadErrorCode={marketApiReadErrorCode} selectedLots={selectedLots}
          snapshot={snapshot} locale={locale} desiredBuyAmount={desiredBuyAmount}
          autoSelectNotice={autoSelectNotice} amountChoice={amountChoice}
          onChooseAmountOption={chooseAmountOption} referralCode={referralCode}
          referralCheck={referralCheck}
          protocolPayoutAvailable={noReferrerPayout.available}
          noReferrerPayoutAddress={noReferrerPayout.available ? noReferrerPayout.address : ''}
          onReferralCodeChange={updateReferralCode} amountPending={amountPending}
          onBuy={() => { if (!selectTypedAmountNow()) marketTransactions.submitBuy(); }}
          onDesiredBuyAmountChange={setDesiredBuyAmountAndSelect}
          onDesiredBuyAmountCommit={() => { selectTypedAmountNow(); }}
          onAutoSelect={autoSelectOldestLots} onToggleLot={toggleSelectedLot}
        />}
        {tab === 'list' && <MarketListPanel
          className="market-action-panel-list"
          t={t} priceSatsPerZsat={priceSatsPerZsat} amount={amount}
          listingMinimum={listingMinimum} minimumLotZsat={minimumLotZsat} listingSplit={listingSplit}
          anchorSats={BigInt(listingParts) * ANCHOR_REFUND_SATS_PER_SHARE}
          maxListLots={MAX_LIST_LOTS} snapshot={snapshot} locale={locale}
          marketOpen={marketOpen} validAmount={validAmount}
          marketSubmitAvailable={marketSubmitAvailable} actionNoteKey={actionNoteKey} balanceLoaded={balance !== null}
          availableZsat={balance?.availableZsat ?? null}
          balanceShortfall={listingBalanceShortfall} burnAmountAtomic={burnAmountAtomic}
          currentPrice={currentPrice}
          lotGrossPricesSats={validAmount ? getLotGrossPricesSats(listingLotsAtomic, priceSatsPerZsat) : []}
          privacy={privacy} privacyPreference={privacyPreference}
          onAmountChange={setAmount}
          onPrivacyChange={setPrivacyPreference} voucherCount={balance?.voucherCount ?? 0n}
          fullPrivacyVoucherCount={listVoucherRequirement}
          onSubmit={() => void marketTransactions.submitListing()}
          onBuyVouchers={() => onNavigate('vouchers/buy')}
          simulationEnabled={IS_DEMO_BUILD}
        />}
        {tab === 'mine' && <MarketMyTrades t={t} locale={locale} requestedView={tradesView ?? 'selling'}
          walletConnected={marketState.walletConnected} dataVersion={dataVersion} selling={<MarketMineListings
          t={t} snapshot={snapshot} locale={locale} listings={ownListings}
          loading={marketState.ownListingsLoading} connecting={marketState.connectionPending}
          lotDeliveryById={presignState.deliveries} presignNodesById={presignState.presignNodesById}
          queuedById={presignState.queuedById} selectedCancelLots={selectedCancelLots}
          marketLots={openLots} presignsInPageOnly={presignState.presignsInPageOnly}
          rejectedById={presignState.rejectedById} uploadableById={presignState.uploadableById}
          onRetry={retryPresignDelivery} onToggle={toggleCancelLot}
          onCancel={marketTransactions.submitCancel} cancelAvailable={cancelAvailable}
          transactionsSupported={transactionsSupported}
        />} />}
      </div>
    </div>
    <MarketGlossary locale={locale} t={t} /></PageFrame>;
}
