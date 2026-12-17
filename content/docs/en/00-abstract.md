---
id: abstract
number: "0"
title: Abstract
---

<!-- rehearsal-only -->
> [!WARNING]
> **This is the rehearsal site.** It rehearses the launch on Bitcoin's signet under mainnet's rules. Rehearsal coins have no value, are void when the rehearsal ends and do not carry over to mainnet. The project made the proof keys alone and could forge proofs on this network.
>
> The launch has two phases. The first opens **minting** and **referral registration** only. Claiming, transfers, the market, privacy vouchers and node staking wait for the second phase, which has no date yet. These documents describe them too, but they cannot be used now.
<!-- /rehearsal-only -->

Zerosats (ZSAT) is a token that exists only in shielded form. Its data is written to Bitcoin, and its rules are enforced by validation software. Balances, amounts and recipients are not public. Anyone can run a node, rebuild the same public state from Bitcoin blocks under the same rules, and check it.

## 0.1 The problem

Bitcoin's ledger is fully public. Once an address is linked to an identity, every past and future payment to and from it can be traced. Zerosats adds a ledger on top of Bitcoin that proves its rules without revealing its holders. Transactions are still ordered and confirmed by Bitcoin; who owns how much ZSAT is known only to each holder.

## 0.2 How it works

1. **Data is written to Bitcoin.** Every Zerosats transaction is a set of Bitcoin transactions, with an encrypted payload in Taproot witness data. Bitcoin provides ordering and confirmation; Zerosats runs no consensus chain of its own.
2. **Balances are notes.** A ZSAT balance is a private note controlled by local keys. Only a commitment to the note appears on chain, never its value or owner.
3. **Zero-knowledge proofs enforce the rules.** To spend, a holder produces a proof that the input notes are theirs, unspent, and equal in value to the outputs, without revealing any of these values. The proof system is Groth16.
4. **Every node replays independently.** Nodes process Bitcoin blocks in order and each computes the same state root. Nodes do not vote on balances; a root mismatch raises a warning for the operator to investigate.

## 0.3 Issuance and market

<!-- referral-zsat -->
The total supply is {{const:TOTAL_SUPPLY_ZSAT}} ZSAT, all created through public minting, with nothing reserved. Each minted share gives the minter {{const:ZSAT_PER_SHARE}} ZSAT and creates {{const:REFERRAL_REWARD_ZSAT_PER_SHARE}} ZSAT as a referral reward; without a referrer, that reward is credited to the no-referrer address (Chapter 1). Minting runs in {{const:MINT_STAGE_COUNT}} stages of {{const:MINT_STAGE_SHARES}} shares each, with a rising price per stage.
<!-- /referral-zsat -->
<!-- referral-btc -->
The total supply is {{const:TOTAL_SUPPLY_ZSAT}} ZSAT, all created through public minting, with nothing reserved. Each minted share gives the minter {{const:ZSAT_PER_SHARE}} ZSAT. No ZSAT is created for referrals: a MINT with a referral pays 10% of its price in bitcoin to the referrer (4.5). Minting runs in {{const:MINT_STAGE_COUNT}} stages of {{const:MINT_STAGE_SHARES}} shares each, with a rising price per stage.
<!-- /referral-btc -->

After minting ends, holders can list ZSAT for sale in the protocol's market. Each sale settles atomically in one Bitcoin transaction, with no custodian (Chapter 5).

## 0.4 What Zerosats does not do

- It has no transparent ZSAT addresses. All ZSAT moves between shielded addresses; the Bitcoin payment side is public.
- No key can touch balances. Nobody can freeze, inflate or rewrite another holder's balance. Protocol upgrades follow 8.8, including a guardian period after launch in which the project's own node alone decides.
- It does not depend on a centralized exchange listing and makes no price promises.

## 0.5 How this documentation is organized

| Chapter | Covers |
| --- | --- |
| 1 Principles | The rules that do not change, and what the project itself controls |
| 2 User guide | Connecting, minting, claiming, sending and trading, step by step |
| 3 How it works | Notes, proofs, nodes, state roots and the trusted setup |
| 4 Minting | Supply, stage prices, the mint window, referral and claiming |
| 5 Market | Listings, prices, fees and burns |
| 6 Nodes | Running and staking a node, earnings, reading the network status |
| 7 Privacy vouchers | Full-privacy fees and how nodes are paid |
| 8 Risks and limits | What can go wrong, and what Zerosats does not do |
| 9 Reference | Constants and glossary |
| 10 Prior art | The work Zerosats builds on |

Every number in this text is generated at build time from the validator's constants, so it matches the rules nodes actually enforce.
