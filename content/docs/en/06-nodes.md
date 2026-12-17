---
id: nodes
number: "6"
title: Nodes
---

<!-- rehearsal-only -->
> [!NOTE]
> The first phase does not open the staking, unstaking and node income this chapter describes. They wait for the second phase.
<!-- /rehearsal-only -->

Nodes replay Bitcoin, serve ledger data to wallets, relay full-privacy transactions and publish signed checkpoints. Anyone can run one. Staked nodes also earn bitcoin from market fees and voucher relays.

## 6.1 What a node does

- **Replays** every Bitcoin block from the mint start height and computes the state root (3.4).
- **Serves** wallets: notes to scan, listings, prices and network status, through a public data API.
- **Relays** full-privacy transactions and pays their Bitcoin fee, in exchange for vouchers (Chapter 7).
- **Publishes** a signed DIGEST at least once every {{const:STATUS_DIGEST_INTERVAL_BLOCKS}} blocks (3.5).

A node needs its own Bitcoin Core node. As guidance for mainnet: 2 CPU cores, 8 GB of memory and at least 200 GB of disk.

## 6.2 Staking

A node becomes a staked node by locking at least {{const:MIN_STAKE_ZSAT}} ZSAT in a STAKE transaction. The stake records:

- the node's **signing key**, generated on the node server by the node software. The private key never leaves the server, and the website never asks for it;
- a **Bitcoin payout address**, by default the address of the wallet that stakes;
- the node's public API address.

The payout address cannot be edited later. To change it, unstake and stake again.

> [!WARNING]
> Back up the signing key file. It is required to unstake; without it the stake cannot be released.

## 6.3 Valid nodes

A staked node counts as valid while its latest DIGEST is no more than {{const:STATUS_DIGEST_INTERVAL_BLOCKS}} blocks old. Only valid nodes earn fees, relay full-privacy transactions and count toward the market opening threshold (5.1). There is no slashing: a node that stops publishing simply stops counting until it publishes again.

## 6.4 Earnings

All earnings are paid in bitcoin:

| Source | Amount |
| --- | --- |
| Market sales | {{bps:NODE_FEE_BPS}} of each lot's sale price, paid by the seller |
| Purchases | {{const:BUYER_FIXED_FEE_SATS}} sats per BUY, paid by the buyer |
| Full-privacy relays | {{const:VOUCHER_PRICE_SATS}} sats per voucher spent, settled periodically (settlement is not active yet; see 7.6), less a share of the settlement fee (7.6). The node pays the relayed transaction's miner fee itself |

## 6.5 Unstaking

An UNSTAKE request is signed with the node's signing key on the server and submitted from the site. The stake is released {{const:UNSTAKE_DELAY_BLOCKS}} blocks (about two weeks) later, back to a shielded note of the staker.

## 6.6 Reading the network status

The **Network status** page, linked in the footer, shows what nodes report:

| Item | Meaning |
| --- | --- |
| Bitcoin block height | The latest block the node has processed |
| State root | The node's summary of the full ledger at that height |
| Nodes agreeing | How many nodes report the same root at the same height |
| Checkpoints | Each node's latest DIGEST and its height |
| Mint / market | Stage, shares sold, current price, time to the next price evaluation |
| Mint payment address | The treasury address; every mint payment can be checked in any Bitcoin explorer |

When nodes disagree, the site shows a warning. Most disagreements are short: one node is a block behind. If the warning persists, wait before trading, and compare roots across nodes. The validator is the final judge: anyone can replay the chain with it and see which root is correct.
