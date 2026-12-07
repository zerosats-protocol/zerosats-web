---
id: minting
number: "4"
title: Minting
---

Every ZSAT in existence is created by public minting. There is no premine, no team allocation and no reserve. Anyone with a Bitcoin wallet can mint, at the same price and under the same rules, from the first block of the mint window to the last.

## 4.1 Supply and stages

Minting sells {{const:MINT_STAGE_COUNT}} stages of {{const:MINT_STAGE_SHARES}} shares each. A share is the unit of minting:

- the minter receives {{const:ZSAT_PER_SHARE}} ZSAT per share;
- each share also creates {{const:REFERRAL_REWARD_ZSAT_PER_SHARE}} ZSAT as a referral reward (4.5).

When every stage is sold, the total supply is exactly {{const:TOTAL_SUPPLY_ZSAT}} ZSAT. No other transaction type can create ZSAT.

## 4.2 Price

The price is fixed per stage, in sats per ZSAT, and rises as stages sell out:

| Stage | Price (sats/ZSAT) | Price per share (sats) |
| --- | --- | --- |
{{table:MINT_STAGE_PRICES}}

A mint that crosses a stage boundary pays each stage's price for the shares that fall within it. The price of the last stage reached also becomes the market's opening price (Chapter 5).

> [!NOTE]
> The price schedule is part of the consensus rules. Nobody can change it during minting.

## 4.3 The mint window

Minting starts at Bitcoin block {{const:MINT_START_HEIGHT}} and lasts {{const:MINT_DURATION_BLOCKS}} blocks, or until every share is sold, whichever comes first. A MINT transaction confirmed outside the window is ignored; its bitcoin is not returned.

## 4.4 Making a MINT

A MINT is one Bitcoin transaction, built by the wallet on this site:

1. Choose 1 to {{const:MAX_MINT_SHARES_PER_TX}} shares. For more, send several MINTs.
2. Optionally enter a referral code (4.5).
3. Review the total and sign in your Bitcoin wallet.

The transaction pays the share price to the protocol's public treasury address, plus {{const:VOUCHERS_PER_MINT}} privacy vouchers at {{const:VOUCHER_PRICE_SATS}} sats each to the voucher pool (Chapter 7). MINT needs no zero-knowledge proof: every node computes the minted note from the public transaction.

> [!WARNING]
> Near the end of minting, fewer shares may remain than you request. A MINT then receives only the shares still available, and the sats paid beyond them are **not refunded** and do not mint extra ZSAT. The wallet checks remaining supply before you sign and warns you; transactions built by other tools get no such check.

## 4.5 Referral

Every MINT gives the minter a referral code. Sharing it is optional.

- A MINT that names an eligible referrer credits that referrer with {{const:REFERRAL_REWARD_ZSAT_PER_SHARE}} ZSAT per share.
- The first referrer recorded for a Bitcoin address stays bound to it permanently. Later MINTs and market purchases from that address use the same referrer.
- You cannot refer yourself. A code that is your own, unknown, or not eligible is ignored; the MINT stays valid and the reward follows the no-referrer rule below.
- Without a referrer, the reward goes to the no-referrer address (Chapter 1). This address is controlled by the project founder; its balance is publicly verifiable through its published view key (Chapter 1).

Referrers also earn a share of market fees, paid to a Bitcoin payout address they register and can later change (Chapter 5).

## 4.6 Locked until claimed

Minted ZSAT, referral rewards and vouchers stay locked until minting ends. Then each holder claims them with a CLAIM transaction. One CLAIM covers up to {{const:MAX_CLAIM_OWNERS}} MINTs; the wallet splits larger claims into steps. There is no claim deadline.

Locking keeps every holder on equal terms during minting: nobody can sell, transfer or stake before the mint is over.
