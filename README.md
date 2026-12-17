# Zerosats Web

The website for Zerosats, private ZSAT notes on Bitcoin with zero-knowledge proofs. It connects a Bitcoin wallet,
builds and proves transactions in the browser, and reads chain state from Zerosats nodes. It checks node answers
against one another and never sends keys to a node.

- Live on the signet test network: <https://signet.zerosats.com>. Signet coins have no value.
- Rehearsal of the mainnet launch: <https://preview.zerosats.com>. It runs mainnet's launch rules on Bitcoin signet. Its
  coins have no value and do not carry over to mainnet. The project made its proof keys alone and could forge proofs on
  that network. See [docs/REHEARSAL-NODE.md](https://github.com/zerosats-protocol/zerosats-validator/blob/rehearsal-1/docs/REHEARSAL-NODE.md)
  in the validator repository.
- Documentation: the Docs page of the site. The source is in `content/docs/<language>/`.
- Consensus rules, circuits and node software: [zerosats-validator](https://github.com/zerosats-protocol/zerosats-validator).

Built with Preact, TypeScript and Vite. Pages: Home, Mint, Wallet, Claim, Market, Transfer, Node, Referral, Status, Docs and
Settings, in English, Simplified Chinese, Traditional Chinese, Japanese, Korean and Vietnamese.

## Repository layout

The website takes every consensus rule, constant, encoder and proof from the validator. It implements none of them
itself. The two repositories are checked out side by side, and the validator folder must be named `zerosats_validator`:

```sh
mkdir zerosats && cd zerosats
git clone --branch rehearsal-1 https://github.com/zerosats-protocol/zerosats-validator zerosats_validator
git clone https://github.com/zerosats-protocol/zerosats-web zerosats_web
```

`package.json` links `../zerosats_validator/e2e1` as the `zerosats-validator` package.

This source needs the validator at tag `rehearsal-1`. Both repositories are published as snapshots of internal commits,
and the build checks the internal commit id: `REQUIRED_VALIDATOR_COMMIT` in `scripts/validator-exports.mjs` must match
the file `zerosats_validator/.zsat-validator-commit`. A clone does not contain that file. Create it once you have checked
out the tag, whose commit message names the same id:

```sh
git -C zerosats_validator log -1 --format=%s rehearsal-1     # ... (internal commit 395b3bb08)
echo 395b3bb08c8b259d5c496d469b838c213194262f > zerosats_validator/.zsat-validator-commit
```

The file only guards against building with the wrong checkout by mistake. It does not prove what the checkout contains.

## Requirements

- Node.js 22.23.5
- git, because the documentation date shown on each page is the date of the last commit that changed
  `content/docs/`, so builds must run from a git checkout and not from an exported archive.
- For the regtest end-to-end tests only: Bitcoin Core (`bitcoind`) on the PATH.

```sh
(cd zerosats_validator && npm ci)
(cd zerosats_web && npm ci)
```

## Proving files

The site serves the files a browser needs to make proofs (`.wasm` and `.zkey`). They are not in either repository. Each
network has its own, and the validator pins their size and SHA-256: a build stops if a file differs.

**For the rehearsal.** The verification keys are in the validator repository. The proving files come from the rehearsal's
website, as in `docs/REHEARSAL-NODE.md` of the validator, which also shows how to compile the two `.wasm` files yourself
and how to check the keys against the circuits. Run this in the folder that holds both repositories:

```sh
cd zerosats_validator/e2e1
mkdir -p build/rehearsal && cp -R keys/rehearsal/. build/rehearsal/
SITE=https://preview.zerosats.com/proof-assets
curl -fo build/rehearsal/claim-owner/claim_owner.wasm "$SITE/claim-owner.wasm"
curl -fo build/rehearsal/claim-owner/claim_owner-rehearsal-only.zkey "$SITE/claim-owner.zkey"
curl -fo build/rehearsal/transfer2x2-referral/transfer2x2-referral.wasm "$SITE/transfer2x2-referral.wasm"
curl -fo build/rehearsal/transfer2x2-referral/transfer2x2-referral-rehearsal-only.zkey "$SITE/transfer2x2-referral.zkey"
shasum -a 256 build/rehearsal/*/*.wasm build/rehearsal/*/*.zkey
cd ../..
```

| File under `e2e1/build/rehearsal/` | SHA-256 |
|---|---|
| `claim-owner/claim_owner.wasm` | `dd43fc7e499d8c2f7ab03928d2b06a6dc3afb245bea163d8dd9b472e15f35edc` |
| `claim-owner/claim_owner-rehearsal-only.zkey` | `333d88b8bdb0fa5bcfa184214790dd0cd810d340ea8a345788bba6e3cceeae72` |
| `transfer2x2-referral/transfer2x2-referral.wasm` | `00ecd49773cb677d4977a8b438199aa71417d76704e12dd9ac9bc370f5a1fbf7` |
| `transfer2x2-referral/transfer2x2-referral-rehearsal-only.zkey` | `d04e9bfc42c497d570ef27df87334c9d22f6a02d46dfb45ae38eeda9d6ee05b2` |

**For signet, regtest, the development server and the tests.** These use signet's keys: run the commands that fill
`build/` under "Build and test" in the validator's README, from `mkdir -p build` to `shasum`.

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

The unit tests need signet's keys and proving files (see [Proving files](#proving-files)). Three tests in
`tests/regtest-server.test.ts` fail in a public checkout: they read a recorded chain (`fixtures/m4-one-fifth-v26`) that
the public validator repository does not contain.

## Build the rehearsal site

```sh
cd zerosats_web
VITE_ZSAT_NETWORK=rehearsal \
VITE_ZSAT_DATA_SOURCE=nodes \
VITE_ZSAT_NODE_URLS="https://preview.zerosats.com:8443" \
ZSAT_EXTRA_SIGNET_ORIGINS="https://preview.zerosats.com" \
WEB_VALIDATOR_REF=395b3bb08 \
node scripts/build.mjs dist
```

- `VITE_ZSAT_NODE_URLS`: the nodes the site reads, separated by commas. To use more than one, add their addresses here.
  With two or more nodes the site compares their answers.
- `ZSAT_EXTRA_SIGNET_ORIGINS`: the origin the site is served from. The wallet opens on no other origin.
- Build after running the checks: `npm run check:orphans` writes signet's proving files into `dist/`.

## Build and check the site you use

Each production build hashes every output file. The footer shows this artifact hash, and `dist/build-hash.json` holds it
as `artifactHash`. The same source, settings and validator give the same hash.

The signet site is built from commit `dfd5430d` of this repository with commit `ee1bd4ef` of the validator. Check out both,
install, fill `build/` from signet's keys, and write `3f17ec0932354ba7e0cbee6dec9feee379f8fa8b` to
`zerosats_validator/.zsat-validator-commit`. Then:

```sh
VITE_ZSAT_NETWORK=signet \
VITE_ZSAT_DATA_SOURCE=nodes \
VITE_ZSAT_NODE_URLS="https://signet.zerosats.com:8443,<signet-node-2-url>" \
ZSAT_EXTRA_SIGNET_ORIGINS="https://signet.zerosats.com" \
WEB_VALIDATOR_REF=3f17ec093 \
node scripts/build.mjs dist
cat dist/build-hash.json
```

A build from this repository does not give the live sites' hash, because these are snapshots with commit dates of their
own. Compare the files instead. What differs:

- The documentation pages (`assets/<chapter>-*.js`) show the date of the last commit that changed `content/docs/`. File
  names contain a hash of the content, so the names of these files and of the files that load them change too.
- On the rehearsal, `assets/mainnet-launch-guard-*.js` also differs in one sentence that the public validator words
  differently: a reason why phase two is not open.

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
