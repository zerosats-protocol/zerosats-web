// What the regtest dev server offers a browser wallet: the role of a Bitcoin wallet (UTXOs, signing) and chain helpers
// (mining). Chain state, fees and broadcast go through the regtest node (regtest-node.ts); transactions and proofs are
// built in the browser.
import { createPrivateKey, createPublicKey, randomBytes } from 'node:crypto';
import { encodeZsatAddress } from 'zerosats-validator/consensus/browser';
import { createSmallFundingUtxo, selectFundingUtxos } from './regtest-funding';
import { getCarrierSigner } from './regtest-signer';
import { validator } from './regtest-paths';

const CONTEXT_FUNDING_OUTPUTS = 2;
// Proof-carrier reveals are funded from a small output of this size (see src/wallet/proof-reveal-change.ts).
const MIN_SMALL_FUNDING_SATS = 1_000n;
const MAX_SMALL_FUNDING_SATS = 1_000_000n;
// PKCS#8 DER prefix of a raw 32-byte X25519 private key.
const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex');

export async function walletContext(runtime: any) {
  if (!runtime.firstAddress) throw new Error('connect the regtest wallet first');
  const replay = await runtime.replayMarket();
  const fundingUtxos = await selectFundingUtxos(runtime, CONTEXT_FUNDING_OUTPUTS);
  return {
    // The chain tip: the browser waits for the regtest node to reach it, then reads status view and fees there.
    height: replay.marketPriceView.height,
    fundingUtxos,
    carrierSigningPubKeyHex: (await getCarrierSigner(runtime)).publicKeyHex,
    noteCommitments: replay.state.noteCommitments,
    pendingEntitlements: entitlementRows(replay),
    secondWalletAddress: await secondWalletAddress(runtime),
  };
}

const MAX_MINED_BLOCKS = 2_016;

// Mines blocks on the regtest chain (a chain helper, like mine-to-end) and lets the follower catch up.
export async function mineBlocks(runtime: any, blocks: unknown) {
  if (!Number.isSafeInteger(blocks) || (blocks as number) < 1 || (blocks as number) > MAX_MINED_BLOCKS) {
    throw new RangeError(`blocks must be a whole number from 1 to ${MAX_MINED_BLOCKS}`);
  }
  await runtime.rpc('generatetoaddress', blocks, runtime.minerAddress);
  await runtime.replayMarket();
  return runtime.publicStatus();
}

// The output script of any regtest address, as a node's validateaddress reports it.
export async function addressScript(runtime: any, address: unknown) {
  if (typeof address !== 'string' || address.length > 100) throw new TypeError('address must be a short string');
  const info = await runtime.rpc('validateaddress', address);
  if (!info.isvalid) throw new RangeError('not a valid regtest address');
  return { scriptHex: String(info.scriptPubKey) };
}

// A fresh Taproot address of the dev server's wallet, as a node operator's payout script.
export async function newPayoutScript(runtime: any) {
  const address = await runtime.rpc('getnewaddress', '', 'bech32m', runtime.firstWallet);
  const info = await runtime.rpc('getaddressinfo', address, runtime.firstWallet);
  return { scriptHex: String(info.scriptPubKey), address: String(address) };
}

// A wallet's send-to-self of a small amount, confirmed in one block.
export async function smallFunding(runtime: any, amountSats: unknown) {
  if (typeof amountSats !== 'string' || !/^[0-9]{1,7}$/.test(amountSats)
    || BigInt(amountSats) < MIN_SMALL_FUNDING_SATS || BigInt(amountSats) > MAX_SMALL_FUNDING_SATS) {
    throw new RangeError('amountSats must be a whole number of sats from 1,000 to 1,000,000');
  }
  return createSmallFundingUtxo(runtime, BigInt(amountSats));
}

// The session's second test wallet lives in the dev server; the browser sees only its ZSAT address.
export async function getSecondWalletKeys(runtime: any) {
  if (runtime.secondWalletKeys) return runtime.secondWalletKeys;
  const { deriveMintOneTimeKeyFromSeed } = await import(`${validator}/src/market-settlement-browser.mjs`);
  const key = await deriveMintOneTimeKeyFromSeed({ seedHex: randomBytes(32).toString('hex'), keyIndex: 0 });
  runtime.secondWalletKeys = {
    spendSecret: String(key.buyerSpendSecret),
    viewSecretHex: key.buyerViewSecretKeyHex,
    ownerPk: String(key.buyerPk),
  };
  return runtime.secondWalletKeys;
}

async function secondWalletAddress(runtime: any) {
  const keys = await getSecondWalletKeys(runtime);
  const privateKey = createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, Buffer.from(keys.viewSecretHex, 'hex')]),
    format: 'der',
    type: 'pkcs8',
  });
  const viewPk = Buffer.from(String(createPublicKey(privateKey).export({ format: 'jwk' }).x), 'base64url');
  return encodeZsatAddress({ network: 'regtest', ownerPk: keys.ownerPk, viewPk: viewPk.toString('hex') });
}

// Broadcasts, mines one block and returns the replayed state for the browser to check acceptance itself.
function entitlementRows(replay: any) {
  return replay.state.pendingEntitlements.map((entry: any) => {
    const row = Array.isArray(entry) ? entry[1] : entry;
    return {
      id: String(Array.isArray(entry) ? entry[0] : row.id),
      ownerId: String(row.ownerId),
      txid: String(row.txid ?? ''),
      claimed: row.claimed === true,
    };
  });
}

// The dev server's mine-to-end helper needs the MINT the browser broadcast through the node. Its buyer key is public;
// the MINT is recorded only when the replayed chain holds that entitlement (the node lists its id with the MINT) for
// that key.
export async function recordMint(
  runtime: any,
  txid: unknown,
  shares: unknown,
  ownerId: unknown,
  entitlementId: unknown,
) {
  if (typeof txid !== 'string' || !/^[0-9a-f]{64}$/.test(txid)) {
    throw new TypeError('txid must be 64 hex characters');
  }
  if (!Number.isSafeInteger(shares) || (shares as number) < 1) {
    throw new TypeError('mint shares must be a whole number');
  }
  if (typeof ownerId !== 'string' || typeof entitlementId !== 'string') {
    throw new TypeError('mint ownerId and entitlementId must be strings');
  }
  const replay = await runtime.replayMarket();
  const owned = entitlementRows(replay).some((row: { id: string; ownerId: string }) => row.id === entitlementId
    && row.ownerId === ownerId);
  if (!owned) throw new TypeError('mint ownerId must own this replayed entitlement');
  const transaction = await runtime.rpc('getrawtransaction', txid, true);
  const height = replay.marketPriceView.height - Number(transaction.confirmations) + 1;
  runtime.mint = { txid, shares, ownerId, payloadHex: '', keys: {}, valueAtomic: '0', commitment: '' };
  runtime.mintRevealHeight = height;
  return runtime.publicStatus();
}
