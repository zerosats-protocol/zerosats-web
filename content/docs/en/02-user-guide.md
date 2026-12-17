---
id: guide
number: "2"
title: User guide
---

This chapter walks through Zerosats from a holder's side: connecting, minting, claiming, sending and trading. Each step happens in this site's wallet and is signed in your own Bitcoin wallet.

## 2.1 What you need

- A Bitcoin browser wallet: UniSat or OKX Wallet.
- A **Taproot** address in that wallet (addresses start with `bc1p` on mainnet and `tb1p` on signet). Other address types are refused.
- Enough bitcoin for what you plan to do, plus network fees.

<!-- signet-only -->
### Testing on signet

This site currently runs on Bitcoin's signet test network. Test bitcoin and test ZSAT have no value, and the test network may be reset without keeping balances.

1. **Wallet**: the UniSat browser extension and the OKX Wallet app have both been tested on signet. Switch your wallet's network to signet and use a Taproot address (starting with `tb1p`).
2. **Signet bitcoin**: get it from the public faucet at <https://bitcoinsignetfaucet.com> by entering your `tb1p` address. The faucet is run by a third party, not by Zerosats. Its page sets the limits; currently each request gives 1,000 to 10,000 sats, at most 5 times per IP and address in 24 hours.
3. **Buying ZSAT**: minting on signet has ended, so test ZSAT can only be bought on the market (2.7). Each lot costs at least {{const:MIN_LOT_PRICE_SATS}} sats, each purchase adds a fixed {{const:BUYER_FIXED_FEE_SATS}} sats, plus the network fee. At the faucet's current limits, at most about 50,000 sats a day, collecting enough for one lot takes at least 3 days.
<!-- /signet-only -->

<!-- rehearsal-only -->
### Using the rehearsal site

1. **Wallet**: switch your wallet's network to signet and use a Taproot address (starting with `tb1p`).
2. **Signet bitcoin**: get it from the public faucet at <https://bitcoinsignetfaucet.com> by entering your `tb1p` address. The faucet is run by a third party, not by Zerosats. Its page sets the limits.
3. **What you can do now**: mint (2.3) and register for referrals (2.8). Claiming, transfers and trading (2.4 to 2.7) are not open yet.
<!-- /rehearsal-only -->

## 2.2 Connect and create your ZSAT keys

When you first connect, the site asks your Bitcoin wallet to sign this text:

```
Zerosats - sign only on zerosats.com
This signature creates your ZSAT private keys. Any other website asking you to sign this text is phishing.
network: mainnet - key-v1
```

On signet the line reads `network: signet - key-v1`.

<!-- signet-only -->
The test network is at <https://signet.zerosats.com>. It is a subdomain of zerosats.com, so signing the text here is expected; the mainnet site is zerosats.com itself. Do not sign on any other address, including look-alike domains.
<!-- /signet-only -->

<!-- rehearsal-only -->
On the rehearsal site the line reads `network: rehearsal - key-v1`. The rehearsal site is at <https://preview.zerosats.com>. It is a subdomain of zerosats.com, so signing the text here is expected; the mainnet site is zerosats.com itself. Do not sign on any other address, including look-alike domains.
<!-- /rehearsal-only -->

Your ZSAT keys are derived from that signature, inside your browser. They are never sent to any server.

- **Always connect with the same Bitcoin address.** The same address and the same text always give the same keys. A different address gives different keys, and therefore a different, empty balance.
- **Recovery** needs nothing beyond your Bitcoin wallet: restore it, connect the same address, sign again.
- **Optional passphrase.** You can add a passphrase that is mixed into the derivation. It adds protection if your Bitcoin wallet is ever compromised, but it cannot be recovered: lose it and the keys are lost.

> [!WARNING]
> Sign this text only on the official site. Anyone who obtains the signature can derive your ZSAT keys. No support person will ever ask for it.

## 2.3 Mint

During the mint window (Chapter 4), open **Mint**, choose the number of shares, optionally enter a referral code, check the summary and sign. The wallet shows the exact price, including any stage boundary the mint crosses, before you sign.

Minted ZSAT appears as *pending claim* until minting ends.

## 2.4 Claim

<!-- referral-zsat -->
After minting ends, the wallet shows what you can claim: your minted ZSAT, any referral rewards and your privacy vouchers. Press **Claim my ZSAT** and sign. Large claims are split into several steps automatically. Claims have no deadline.
<!-- /referral-zsat -->
<!-- referral-btc -->
After minting ends, the wallet shows what you can claim: your minted ZSAT and your privacy vouchers. Press **Claim my ZSAT** and sign. Large claims are split into several steps automatically. Claims have no deadline.
<!-- /referral-btc -->

## 2.5 Send ZSAT

Open **Transfer**, enter the recipient's ZSAT address (`zsat1…`) and the amount. Choose how the network fee is paid:

| Mode | Who pays the Bitcoin fee | What is visible on chain |
| --- | --- | --- |
| **Full privacy** | A node relays the transaction and pays the fee; you spend privacy vouchers (Chapter 7) | No Bitcoin address of yours. Timing can still correlate (see 8.5) |
| **Semi-privacy** | Your own Bitcoin wallet | The Bitcoin address that paid the fee; amount and recipient stay hidden |

The wallet builds a zero-knowledge proof in your browser before sending. This takes a few seconds; keep the page open until it finishes.

## 2.6 Receive ZSAT

Share your ZSAT address from the wallet panel. Incoming notes are found by scanning with your view key; they appear once the transaction confirms and nodes have processed the block.

## 2.7 Buy and sell

When the market is open (Chapter 5):

- **Buy**: pick lots from the price ladder, or enter an amount and let the wallet pick the oldest lots first. You pay in bitcoin from your wallet; the ZSAT goes to your shielded address.
- **Sell**: choose an amount and a price on the tick grid, split it into lots, and list. Listing below the current price burns extra ZSAT (5.7); the wallet shows how much before you sign.
- **Cancel**: an unsold listing can be canceled at any time. The anchor sats are refunded.

## 2.8 Refer others

<!-- referral-zsat -->
Each MINT gives you a referral code (`zref1…`). To receive the market share of referral fees, register a Taproot payout address on the **Referral** page. You can change it later; the change takes effect after a short waiting period. Referral rules are in 4.5 and 5.5.
<!-- /referral-zsat -->
<!-- referral-btc -->
Each MINT gives you a referral code (`zref1…`). Register a Taproot payout address on the **Referral** page; you can do this during the mint. Share your link only after the registration has at least one confirmation. From then on, a MINT made with your code pays 10% of its price in bitcoin to that address, in the same transaction, and you also receive the referral share of market fees. If you want referrals to be easy to tell apart, you can use an address that receives only referrals (it must be a Taproot address you control). You can change the address later; the change takes effect after a short waiting period. Referral rules are in 4.5 and 5.5.
<!-- /referral-btc -->

## 2.9 Common problems

| Message | What to do |
| --- | --- |
| Switch your wallet to a Taproot address | UniSat: Settings → Address Type → Taproot. OKX Wallet: switch the account's Bitcoin address to Taproot. |
| Balance is zero after reconnecting | You connected a different address, or used a different passphrase. Reconnect with the original ones. |
| Not enough privacy vouchers | Buy vouchers, or choose semi-privacy explicitly. The wallet never switches for you. |
| Nodes disagree about the chain state | Wait a few blocks and check the network status page (6.6). Do not trade until nodes agree. |
