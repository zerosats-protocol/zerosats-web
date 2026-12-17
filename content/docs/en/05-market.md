---
id: market
number: "5"
title: Market
---

<!-- rehearsal-only -->
> [!NOTE]
> The first phase of the launch does not open what this chapter describes. It waits for the second phase.
<!-- /rehearsal-only -->

After minting ends, the protocol's market is the only way to exchange ZSAT for bitcoin. A seller lists; a buyer pays in one Bitcoin transaction and receives ZSAT. Both sides settle in the same transaction, with no custodian and no matching server.

## 5.1 Opening conditions

After minting ends, the market opens when either condition holds:

1. At least {{const:MIN_VALID_NODES_TO_OPEN}} valid staked nodes, sustained for {{const:OPEN_WARMUP_BLOCKS}} consecutive blocks.
2. If the market is still closed {{const:MARKET_OPEN_FALLBACK_DELAY_BLOCKS}} blocks after minting ends, the threshold drops to {{const:MIN_VALID_NODES_TO_OPEN_AFTER_FALLBACK}} valid staked node, again sustained for {{const:OPEN_WARMUP_BLOCKS}} blocks.

Once open, the market never closes. A valid staked node has at least {{const:MIN_STAKE_ZSAT}} ZSAT staked.

> [!NOTE]
> The opening threshold depends only on data anyone can check on chain; nobody announces it. The countdown on this site is an estimate computed from the same rule.

## 5.2 Listings and lots

A seller lists with a LIST transaction. One listing splits into 1 to {{const:MAX_LIST_LOTS}} lots. Each lot has a fixed ZSAT amount and total price and is bought whole, never in part. A lot's total price must be at least {{const:MIN_LOT_PRICE_SATS}} sats.

When listing, the seller prepays an anchor of {{const:ANCHOR_REFUND_SATS_PER_SHARE}} sats per lot. It is refunded in full when the lot sells or the listing is canceled.

## 5.3 Prices and ticks

Prices are quoted in sats per ZSAT and must be whole values on the tick grid. Tick spacing widens as the price rises:

| Price range (sats/ZSAT) | Tick spacing |
| --- | --- |
{{table:PRICE_TICK_FIXED_INTERVALS}}

Above 1,000 sats/ZSAT, each decade S (1,000, 10,000, …) has three bands: spacing S/10 from S to 2S, S/4 from 2S to 5S, and S/2 from 5S to 10S.

## 5.4 Buying

A buyer takes 1 to {{const:MAX_BUY_LOTS}} lots in one BUY transaction. If any chosen lot can no longer be bought (sold, canceled or unknown), the whole BUY is invalid. The wallet checks this before building the transaction and will not let the user pay for such a BUY.

A BUY is a semi-privacy transaction: the buyer pays from their own Bitcoin wallet, which is public on chain; the ZSAT bought goes to the buyer's shielded address, with amount and owner hidden.

## 5.5 Fees

Each filled lot settles these fees, all in bitcoin:

| Paid by | Amount | Paid to |
| --- | --- | --- |
| Seller | {{bps:REFERRER_FEE_BPS}} of the sale price | The buyer's bound referrer; if the buyer has none, the no-referrer address (Chapter 1) |
| Seller | {{bps:NODE_FEE_BPS}} of the sale price | The node assigned to the listing when it confirms: one of the valid staked nodes at that block (see Chapter 1), picked by block hash, not the node that relayed the listing. If there is no such node, the no-referrer address |
| Buyer | {{const:BUYER_FIXED_FEE_SATS}} sats per BUY | The assigned node of the first lot in the BUY |

Percentage shares round down; the remainder goes to the seller. Until a referrer registers a payout address in a CLAIM transaction, their share also goes to the no-referrer address.

## 5.6 Current price

The current price is the protocol's reference price, used to compute listing burns (5.7). It moves as follows:

- **Opening price**: the price of the last mint stage reached.
- **Evaluation**: every {{const:PRICE_EVAL_INTERVAL_BLOCKS}} blocks, moving at most one tick each time.
- **Trade-driven adjustment**: only BUYs totaling at least {{const:MIN_BUY_TOTAL_SATS}} sats count, and only those since the previous evaluation. If there are at least {{const:PRICE_MIN_SALES_FOR_ADJUSTMENT}} of them, their volume-weighted median price is compared with the current price. If it is below the current price, the current price drops one tick; if it is above and every lot listed at the current price has sold, it rises one tick.
- **No-buyer decline**: if lots are still listed at the current price and {{const:PRICE_NO_BUYER_TIMEOUT_BLOCKS}} blocks have passed since the last price change, the current price drops one tick.
- **Decline limit**: within any {{const:PRICE_DOWN_WINDOW_BLOCKS}} blocks, the current price falls by at most {{const:MAX_PRICE_DOWN_TICKS_PER_WINDOW}} ticks. Rises are not limited.

## 5.7 Burn when listing below the current price

A seller may list below the current price but must burn extra ZSAT when listing. The burn rate is computed per lot:

```latex
\text{burnBps} = \min\left(\left\lfloor \frac{(P_{\text{current}} - P_{\text{list}}) \times 10000}{P_{\text{current}}} \right\rfloor,\ {{const:MAX_LISTING_BURN_BPS}}\right)
```

The burn equals the lot's ZSAT amount × burnBps ÷ 10,000. It is burned at listing and not returned on cancellation. Listing at or above the current price burns nothing.

> [!EXAMPLE]
> Current price 40 sats/ZSAT, list price 36. burnBps = ⌊(40 − 36) × 10000 ÷ 40⌋ = 1,000, i.e. 10%. Listing a 1,000 ZSAT lot burns an extra 100 ZSAT.

This makes selling below the current price costly, with a ceiling: the burn rate never exceeds {{bps:MAX_LISTING_BURN_BPS}}.
