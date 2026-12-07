# Security policy

Zerosats currently runs only on Bitcoin signet, a test network. Signet coins and ZSAT have no value.

## Reporting a problem during the test network phase

Report security problems in the public Zerosats Telegram group: TODO (group link).

Include what you saw, the page or transaction involved, the build hash shown in the site footer, and the steps
to reproduce it. Never post a wallet recovery phrase, a private key or a wallet password, not even for a test wallet.

## Before mainnet

A private reporting channel will be set up before mainnet launches, and this file will say how to use it.
Until then, nothing reported here should involve real funds.

## Scope

- This repository: the Zerosats website (wallet connection, proof generation in the browser, transaction
  building, node data checks).
- Consensus rules, circuits and node software are in
  [zerosats-validator](https://github.com/zerosats-protocol/zerosats-validator). Report problems there in the same way.
