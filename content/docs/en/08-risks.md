---
id: risks
number: "8"
title: Risks and limits
---

Zerosats is new software that handles real money. This chapter lists what can go wrong and what the protocol does not do. Read it before using it.

## 8.1 Software risk

The circuits, the validator and the wallet have been reviewed repeatedly, but they have not been audited by a paid third-party firm. A bug in a circuit or in the validator could cause loss of funds. Use amounts you can afford to lose.

## 8.2 The website is a point of trust

Your keys are derived and your proofs built by the code this site serves. If that code were replaced, it could steal keys. To reduce this risk:

- use only the official domain, and check it before signing (2.2);
- compare the build hash shown in the footer with the hash the project publishes for each release;
- if you prefer, build the site yourself from the published source and compare the hash.

## 8.3 Few nodes at launch

Early on there may be only one to three nodes, so the two-thirds rule (3.5) rests on one or two of them. With a single node, the wallet has no second source to compare against. Anyone can remove this dependency by running a node and comparing state roots.

## 8.4 Trusted setup

The proofs are only as sound as the setup ceremony (3.6). If every participant had kept their secret contribution and colluded, they could forge proofs and create ZSAT out of nothing. The ceremony is public so that anyone can take part and become the one honest participant.

## 8.5 Privacy limits

- The Bitcoin side is public. A semi-privacy transaction, a mint or a purchase reveals the Bitcoin address that paid.
- Timing can be correlated. Receiving ZSAT and spending it immediately, or buying and moving the same amount, can link actions.
- Network-level privacy, such as hiding your IP address from nodes, is outside the protocol. Use Tor or a VPN if that matters to you.
<!-- referral-btc -->
- A MINT with a referral pays the referrer's payout address in the same transaction as the minter's payment, so the two Bitcoin addresses are publicly linked on chain.
<!-- /referral-btc -->

## 8.6 Keys

- Your ZSAT keys come from a signature by one Bitcoin address. Connecting another address shows another, empty balance (2.2).
- A passphrase, if set, cannot be recovered.
- Anyone who obtains your signature over the key text can spend your ZSAT.

## 8.7 Known limits

- **Minimum lot**: a lot's total price must be at least {{const:MIN_LOT_PRICE_SATS}} sats. One share of {{const:ZSAT_PER_SHARE}} ZSAT is worth that much only at {{const:ONE_SHARE_MIN_LIST_PRICE_SATS_PER_ZSAT}} sats/ZSAT or more, so below that price a single share cannot be listed on its own; combine two shares or wait for the price to rise. This website lists only standard lot sizes of 1, 2 or 5 × 10ⁿ ZSAT, so its smallest lot is the smallest such size worth at least {{const:MIN_LOT_PRICE_SATS}} sats at the listing price. The listing form says when your balance is below it.
- **Mint overpayment**: near sell-out a MINT may receive fewer shares than requested; the excess is not refunded (4.4).
<!-- referral-btc -->
- **Minting at 90%**: a referral pays 10% of a MINT's price to the referrer, so a minter who refers their own second wallet in effect mints at 90% of the price. The protocol cannot tell this from a real referral.
- **Referral paid by an invalid MINT**: the 10% is paid in the MINT transaction itself. If the MINT is invalid, for example confirmed after the mint window, the referral payment is not returned, like the rest of the payment.
- **Registration and reorganisations**: if a block reorganisation undoes a referrer's registration, MINTs that named the referrer in the meantime still pay the referrer's address, but the referral is not recorded and does not bind the payer. This is why a link should be shared only after the registration is confirmed.
<!-- /referral-btc -->
- **Wallets**: only UniSat and OKX Wallet, Taproot addresses only.
- **Market access**: the market is the only built-in way to trade ZSAT for bitcoin. There is no exchange listing and none is promised.

## 8.8 Rule changes

The consensus rules are fixed at genesis. A change requires a new rule version, whose rule hash is published in an on-chain upgrade proposal. A new version is first proposed and signaled over a defined period; if it locks in, it takes effect only after a further delay. Who decides whether it locks in depends on the period:

- **Guardian period.** From the start of minting until {{const:UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT}} blocks (about six months) after the mint sells out, and never longer than {{const:UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START}} blocks (about 18 months) from the start of minting. If minting ends without selling out, the period runs to that limit. During it, the project's own node alone decides whether a proposal locks in: its stake must be active and must signal that exact proposal; other nodes' signals are recorded but not counted. The number of valid nodes makes no difference in this period.
- **After the guardian period.** A proposal locks in only if at least {{const:MIN_VALID_NODES_TO_LOCK_IN}} valid nodes are running and at least {{bps:NORMAL_THRESHOLD_BPS}} of active stakes signal for it ({{bps:EMERGENCY_THRESHOLD_BPS}} for an emergency fix), each stake counting once. With fewer valid nodes, no proposal can lock in, including one signaled by the project's own node.

The end of the guardian period is fixed by the consensus rules: every node computes it from the mint's start and sell-out heights, and it takes effect without any announcement. After the guardian period, no single party can change the rules.

Each operator chooses which software to run. A node that stays on the old version is marked OUTDATED from the height where the new rules take effect, and no longer counts as a valid node.

> [!WARNING]
> We do not defend against theft of the project node's signing key. During the guardian period, whoever held that key could lock in a new rule version on their own.

## 8.9 Planned, not live

The features below are not in the software you are using. Listing them here is not a promise of a release date.

| Feature | Status |
| --- | --- |
| Private group chat for holders | Planned, not live |
