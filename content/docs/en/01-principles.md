---
id: principles
number: "1"
title: Principles
---

Zerosats is built on a few rules that do not bend. This chapter states them, and states plainly where the project itself holds keys.

## 1.1 Bitcoin is the only base layer

Zerosats runs no chain of its own and issues no bridged asset. Every Zerosats transaction is a Bitcoin transaction. Bitcoin orders and confirms them; validation software reads them back. If Bitcoin keeps running, the Zerosats ledger can always be rebuilt from it.

## 1.2 Private by default

There are no transparent ZSAT addresses. Every balance is a shielded note: amounts and owners never appear on chain. What remains public is the Bitcoin side of each transaction, such as the address that pays a mint or a purchase.

## 1.3 Fair issuance

All {{const:TOTAL_SUPPLY_ZSAT}} ZSAT are created by public minting, at prices fixed in the rules before the first block. There is no premine, no team allocation, no investor round and no reserve. The project founder mints, if at all, on the same terms as anyone else.

## 1.4 No key over balances

No key can freeze a balance, mint outside the rules or rewrite history. The rules live in the validation software, and every node enforces them independently. A rule can change only through a new rule version (8.8). During the guardian period, the project's own node alone decides whether a new version locks in; after it, valid nodes decide by vote. Each operator chooses which software to run, but a node that stays on the old version is marked OUTDATED once the new rules take effect.

## 1.5 Show, don't claim

This documentation describes what the software does. It does not promise prices, returns or listings. Wherever a statement can be checked, it can be checked on chain, and against the published source code; every number in these pages is generated from the validator's constants.

## 1.6 Source code and license

The source code of the validator, the circuits and this website is published under the GNU General Public License v3.0 only (GPL-3.0-only) at <https://github.com/zerosats-protocol>.

## 1.7 Disclosures

The project holds a small number of addresses. Each is fixed in the consensus parameters and published, so anyone can see where protocol payments go.

| Address | What it receives | Who controls it | How to check |
| --- | --- | --- | --- |
<!-- referral-zsat -->
| Treasury (Bitcoin) | The sats paid for every minted share | The project founder | Public Bitcoin address: any block explorer |
<!-- /referral-zsat -->
<!-- referral-btc -->
| Treasury (Bitcoin) | The sats paid for every minted share, less the 10% a MINT with a referral pays the referrer (4.5) | The project founder | Public Bitcoin address: any block explorer |
<!-- /referral-btc -->
<!-- referral-zsat -->
| No-referrer address (ZSAT, shielded) | The referral reward of every MINT made without a referrer (4.5) | The project founder | Every node computes the total received; a published view key lets anyone decrypt each incoming note |
<!-- /referral-zsat -->
| No-referrer address (Bitcoin) | The {{bps:REFERRER_FEE_BPS}} referral share of market sales when the buyer has no registered referrer (5.5) | The project founder | Public Bitcoin address: any block explorer |
| Voucher wallet (Bitcoin) | Payments for privacy vouchers (Chapter 7) | The project, 2-of-3 multisig | Public Bitcoin address; settlements are written on chain |

<!-- referral-zsat -->
In the rest of this documentation, "the no-referrer address" means the one of these two that fits the context: the ZSAT address for mint rewards, the Bitcoin address for market fees.
<!-- /referral-zsat -->
<!-- referral-btc -->
In the rest of this documentation, "the no-referrer address" means the Bitcoin address above.
<!-- /referral-btc -->

<!-- referral-zsat -->
Any spending from the treasury or the no-referrer addresses is disclosed publicly, with its purpose. A view key shows what a shielded address receives, not what it spends, so for the ZSAT address this disclosure is the only record of outgoing use.
<!-- /referral-zsat -->
<!-- referral-btc -->
Any spending from the treasury or the no-referrer address is disclosed publicly, with its purpose.
<!-- /referral-btc -->

> [!NOTE]
> The project's own node is a node like any other: its public key is published on this site and on chain, but the wallet does not prefer it when it compares state roots (3.5). Its only special role is deciding whether a rule change locks in during the guardian period (8.8).
