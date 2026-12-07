# Zerosats Web

The website for Zerosats, private ZSAT notes on Bitcoin with zero-knowledge proofs. It connects a Bitcoin wallet,
builds and proves transactions in the browser, and reads chain state from Zerosats nodes. It checks node answers
against one another and never sends keys to a node.

- Live on the signet test network: <https://signet.zerosats.com>. Signet coins have no value.
- Documentation: the Docs page of the site. The source is in `content/docs/<language>/`.
- Consensus rules, circuits and node software: [zerosats-validator](https://github.com/zerosats-protocol/zerosats-validator).

Built with Preact, TypeScript and Vite. Pages: Home, Mint, Wallet, Claim, Market, Transfer, Node, Referral, Status, Docs and
Settings, in English, Simplified Chinese, Traditional Chinese, Japanese, Korean and Vietnamese.

## Repository layout

The website takes every consensus rule, constant, encoder and proof from the validator. It implements none of them
itself. The two repositories are checked out side by side, and the validator folder must be named `zerosats_validator`:

```sh
mkdir zerosats && cd zerosats
git clone https://github.com/zerosats-protocol/zerosats-validator zerosats_validator
git clone https://github.com/zerosats-protocol/zerosats-web zerosats_web
```

`package.json` links `../zerosats_validator/e2e1` as the `zerosats-validator` package. A production build checks
that the linked validator is the commit this source requires (`REQUIRED_VALIDATOR_COMMIT` in
`scripts/validator-exports.mjs`), using the commit id stored in `../zerosats_validator/.zsat-validator-commit`.

TODO: validator snapshot and proving files. Confirm how the public validator snapshot provides
`.zsat-validator-commit` and the proving files in `e2e1/build/` (for example, a release download).

## Requirements

- Node.js 22.23.5
- git, because the documentation date shown on each page is the date of the last commit that changed
  `content/docs/`, so builds must run from a git checkout and not from an exported archive.
- For the regtest end-to-end tests only: Bitcoin Core (`bitcoind`) on the PATH.

```sh
(cd zerosats_validator && npm ci)
(cd zerosats_web && npm ci)
```

## Run locally

```sh
cd zerosats_web
npm run dev
```

The development server uses mock nodes and demonstrates the mint, premarket and market stages. On loopback only,
the Mint page also offers a local Bitcoin Core regtest workflow, which creates a temporary chain and wallets. It has
peer connections disabled and never connects to mainnet or signet. Production builds do not include the local API.

## Test

```sh
npx tsc --noEmit
npm run check:style
npm run test:unit
npm run test:e2e        # Playwright; regtest specs start a local bitcoind
```

## Build and check the site you use

Each production build hashes every output file. The footer shows this artifact hash, and
`dist/build-hash.json` holds it as `artifactHash`. To check that the signet site was built from this source, build
the commit it names with the same settings and compare the hashes:

```sh
VITE_ZSAT_NETWORK=signet \
VITE_ZSAT_DATA_SOURCE=nodes \
VITE_ZSAT_NODE_URLS="https://signet.zerosats.com:8443,<signet-node-2-url>" \
ZSAT_EXTRA_SIGNET_ORIGINS="https://signet.zerosats.com" \
WEB_VALIDATOR_REF=ee703c35f \
node scripts/build.mjs dist
cat dist/build-hash.json
```

`VITE_ZSAT_NODE_URLS` must list the same nodes as the live build, in the same order. Take them from the
`connect-src` directive of the live site's `Content-Security-Policy` response header: the node addresses after
`'self'`, in that order, joined with commas.

The node list and the network are compiled into the site. A different node list, network or validator gives a
different hash. A mainnet build (`VITE_ZSAT_NETWORK=mainnet`) drops all signet-only text.

## Documentation content

The documentation chapters are in `content/docs/<language>/`. To keep text for the test networks only, such as
faucet links, put it between two marker lines:

```md
<!-- signet-only -->
### Testing on signet
...
<!-- /signet-only -->
```

A mainnet build drops the whole block. Signet and regtest builds keep the text and drop only the marker lines.
Each marker must be alone on its line. Blocks do not nest, and an unclosed block fails the build
(`src/docs/document-network-blocks.ts`). `tests/docs-network-blocks.test.ts` checks that no chapter of a mainnet
build contains a signet faucet.

## Security

See [SECURITY.md](SECURITY.md). Never enter a wallet recovery phrase on any website, this one included.

## License

Copyright (C) 2026 Zerosats contributors.

Licensed under the GNU General Public License v3.0 only (`SPDX-License-Identifier: GPL-3.0-only`).
See [LICENSE](LICENSE) for the license text and [NOTICE](NOTICE) for third-party components and fonts.
