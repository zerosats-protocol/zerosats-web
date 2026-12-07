---
id: prior-art
number: "10"
title: Prior art
---

Nothing in Zerosats was invented from nothing. Each piece was first imagined, built or proven by someone else. Some of those projects no longer exist; some survive only as a mailing-list post. Together they showed that privacy is not a privilege but a right that mathematics can defend. Their names belong here.

Bitcoin itself was made this way. Its nine-page white paper cites b-money, Hashcash, timestamping by Haber and Stornetta, and Merkle's hash trees. Each idea already existed; combined, they solved double spending for the first time. Zerosats tries to follow the same path: combine proven work honestly, and say where each part comes from.

## 10.1 Ideas

- **1982 · Blind signatures and eCash.** David Chaum showed that a payment need not reveal the payer, and later founded DigiCash. The company went bankrupt in 1998; the idea did not.
- **1992 · The cypherpunks.** Eric Hughes, Timothy C. May and John Gilmore started the cypherpunks mailing list. A year later, *A Cypherpunk's Manifesto* stated: "Privacy is necessary for an open society in the electronic age."
- **1997 · Hashcash.** Adam Back used computation as proof of cost, the forerunner of proof of work.
- **1998 · b-money.** Wei Dai described electronic cash maintained by anonymous participants.
- **1998 · Bit Gold.** Nick Szabo proposed scarce digital value created by publicly verifiable computation.
- **2004 · RPOW.** Hal Finney built reusable proofs of work. He later received the first bitcoin transaction.
- **2008 · Bitcoin.** Satoshi Nakamoto published the white paper and mined the genesis block in January 2009. Every Zerosats transaction is written to Bitcoin; without it there would be no Zerosats.

## 10.2 Protocols and cryptography

- **Zerocoin, Zerocash and Zcash.** The private ledger model of notes, commitments and nullifiers comes from this line of work. Zcash's public disclosures of circuit bugs taught that review is never finished.
- **Groth16.** The proof system by Jens Groth (2016). Every Zerosats proof uses it.
- **Poseidon.** The hash function by Grassi, Khovratovich, Rechberger, Roy and Schofnegger, designed for use inside circuits.
- **Taproot.** BIP 340–342 by Pieter Wuille, Jonas Nick, Tim Ruffing, Anthony Towns and others, activated in 2021. Zerosats data lives in Taproot witnesses.
- **Bech32m.** BIP 350 by Pieter Wuille. ZSAT addresses are built on it.
- **Ordinals.** Casey Rodarmor's inscriptions established a common way to write arbitrary data to Bitcoin.
- **Shielded Ordinals.** Private ownership of ordinals on Bitcoin, with Groth16 circuits that Zerosats adapted (MIT license).
- **Powers of Tau.** Thanks to every participant in the public Hermez / PSE ceremony that the Zerosats setup builds on. One honest participant is enough.

## 10.3 Open-source software

- **circom, circomlib, circomlibjs and snarkjs** (iden3): the circuits are written, compiled, proven and verified with them.
- **noble and scure** (Paul Miller): elliptic curves, hashes, ciphers and Bitcoin transaction building.
- **Bitcoin Core** and its contributors: every node depends on it.
- **Preact, Vite, markdown-it and KaTeX**: this website.

The full license texts are in the LICENSE file of each repository.

## 10.4 Closing

Thank you to everyone who wrote the code, published the papers, disclosed the bugs and spoke up for privacy. Zerosats is one more small step on the same road.

We chose Bitcoin as the only base layer because it is the most decentralized and the most tested by time. Zerosats launches no new chain. It adds a private ledger on top of Bitcoin.
