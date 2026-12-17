---
id: vouchers
number: "7"
title: Privacy vouchers
---

<!-- rehearsal-only -->
> [!NOTE]
> Minting includes privacy vouchers, but they can be claimed and used only once the second phase opens.
<!-- /rehearsal-only -->

A privacy voucher is a relay fee a holder prepays to nodes. A transaction paid with vouchers is broadcast by a node, which also pays the Bitcoin miner fee. The holder pays no miner fee from their own Bitcoin address, so no holder Bitcoin address is linked to the transaction on chain.

## 7.1 Which transactions use vouchers

These transactions use vouchers when sent in full-privacy mode:

- TRANSFER: a payment between shielded addresses.
- LIST: a market listing.
- Voucher transfer: sending vouchers to another shielded address.

A BUY requires the buyer to pay in bitcoin, so it is always a semi-privacy transaction and uses no vouchers.

## 7.2 Getting vouchers

- **When minting**: every MINT transaction also buys {{const:VOUCHERS_PER_MINT}} vouchers at {{const:VOUCHER_PRICE_SATS}} sats each.
- **After minting ends**: a VOUCHER_BUY transaction buys 1 to {{const:MAX_VOUCHERS_PER_BUY}} vouchers at {{const:VOUCHER_PRICE_SATS}} sats each. A VOUCHER_BUY during minting is invalid.

Both payments go to the protocol-designated voucher wallet. Underpayment invalidates the whole transaction; overpayment is not refunded.

## 7.3 How many vouchers a transaction uses

The count depends on the transaction's size and the miner fee rate at the time:

```latex
\text{requiredVouchers} = \max\left(1,\ \left\lceil \frac{\text{vsize} \times \text{feeRate}}{ {{const:VOUCHER_FEE_COVER_SATS}} } \right\rceil\right)
```

vsize is the transaction's virtual size in vB; feeRate is the miner fee rate in sat/vB. One voucher covers {{const:VOUCHER_FEE_COVER_SATS}} sats of miner fee, and every transaction uses at least one.

> [!EXAMPLE]
> A 405 vB transfer: at 9 sat/vB, 405 × 9 = 3,645 sats, so 1 voucher; at 20 sat/vB, 405 × 20 = 8,100 sats, so 3 vouchers.

The wallet shows the count in the summary before signing. Wallets and nodes follow this formula; the validator records the count each transaction actually states.

## 7.4 When vouchers run short

If the balance holds too few vouchers, the wallet stops and lets the holder choose: buy more vouchers, or switch to semi-privacy mode and pay the miner fee from their own Bitcoin wallet. In semi-privacy mode the ZSAT amount and recipient stay hidden, but the Bitcoin address that pays the fee is visible on chain. The wallet never makes this switch on its own.

## 7.5 Expiry and transfer

Vouchers never expire. They can be sent to other shielded addresses, but only on their own: a note sent to a recipient carries either ZSAT or vouchers, never both.

## 7.6 How nodes are paid

1. **Accrual**: when a node relays a voucher-paid transaction and it confirms, the validator credits that node with the vouchers spent. The node must be a valid staked node not flagged for a state mismatch; otherwise the vouchers are still spent but credited to no one.
2. **Period close**: accounts close every {{const:VOUCHER_SETTLEMENT_PERIOD_BLOCKS}} blocks, counting only credits with 6 confirmations at close.
3. **Settlement list**: each node is owed N × {{const:VOUCHER_PRICE_SATS}} − {{const:VOUCHER_SETTLEMENT_NODE_FEE_SATS}} sats, where N is all its unpaid vouchers at close. The {{const:VOUCHER_SETTLEMENT_NODE_FEE_SATS}} sats deducted is that node's share of the settlement transaction's miner fee. The list is sorted by a fixed rule and hashed, so any node can compute the same list independently.
4. **Payment**: the voucher wallet pays the list and writes the period number and list hash in an OP_RETURN in the same transaction. Vouchers are marked paid only when the payment matches the list item by item; otherwise it does not count and the debt rolls into the next period.

The voucher wallet is held by the project in a 2-of-3 multisig address and used to settle voucher fees to nodes. A smaller hot wallet holds about four weeks of payouts; the node software pays from it automatically, and only the addresses and amounts on the published list.

> [!NOTE]
> Credits are recorded from the first relayed transaction. Periodic settlement (steps 2 to 4 above) is not active yet; until it is, unpaid credits accumulate.

> [!NOTE]
> Each period's list, payment status and overdue count are published through every node's data API, so anyone can check them.
