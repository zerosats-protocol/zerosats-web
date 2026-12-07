# Security policy

Zerosats currently runs only on Bitcoin signet, a test network. Signet coins and ZSAT have no value.

## Reporting a vulnerability

Report security problems privately through GitHub: open the **Security** tab of this repository and choose
**Report a vulnerability**. Only the maintainers can see the report.

Include what you saw, the page or transaction involved, the build hash shown in the site footer, and the steps
to reproduce it. Never send a wallet recovery phrase, a private key or a wallet password, not even for a test wallet.

Problems that are not security issues can go to the public issue tracker.

## Scope

- This repository: the Zerosats website (wallet connection, proof generation in the browser, transaction
  building, node data checks).
- Consensus rules, circuits and node software are in
  [zerosats-validator](https://github.com/zerosats-protocol/zerosats-validator). Report problems there in the same way.
