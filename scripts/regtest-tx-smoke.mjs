// Drives the browser-side transaction code (src/wallet/regtest-actions.ts) against the regtest dev server: Vite
// loads those modules here in Node, they call the dev server's wallet and node routes over HTTP like a page does.
import { createServer } from 'vite';

process.env.VITE_ZSAT_NETWORK = 'regtest';
process.env.ZSAT_E2E = '1';
const vite = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  // ZSAT_REGTEST_SMOKE_LOG=1 shows the dev server output for diagnosis.
  logLevel: process.env.ZSAT_REGTEST_SMOKE_LOG === '1' ? 'info' : 'error',
});
let baseUrl = null;
let cleanupPromise = null;
let cleanupRequested = false;
async function cleanup() {
  cleanupPromise ??= (async () => {
    if (baseUrl) {
      try {
        await request('stop', {});
      } catch (error) {
        process.stderr.write(`regtest cleanup: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
    await vite.close();
  })();
  return cleanupPromise;
}
function handleSignal(signal) {
  cleanupRequested = true;
  // The smoke steps stop with the process: exit once the regtest processes are gone.
  void cleanup().then(() => {
    process.exit(signal === 'SIGINT' ? 130 : 143);
  }, (error) => {
    process.stderr.write(`regtest cleanup failed: ${error instanceof Error ? error.stack : String(error)}\n`);
    process.exit(1);
  });
}
process.on('SIGINT', handleSignal);
process.on('SIGTERM', handleSignal);
process.on('uncaughtException', async (error) => {
  process.stderr.write(`${error.stack ?? String(error)}\n`);
  try {
    await cleanup();
  } catch (cleanupError) {
    process.stderr.write(`regtest cleanup failed: ${cleanupError instanceof Error ? cleanupError.stack : String(cleanupError)}\n`);
  }
  process.exitCode = 1;
});
process.on('unhandledRejection', async (reason) => {
  process.stderr.write(`${reason instanceof Error ? reason.stack : String(reason)}\n`);
  try {
    await cleanup();
  } catch (cleanupError) {
    process.stderr.write(`regtest cleanup failed: ${cleanupError instanceof Error ? cleanupError.stack : String(cleanupError)}\n`);
  }
  process.exitCode = 1;
});
await vite.listen();
const address = vite.httpServer?.address();
if (!address || typeof address === 'string') throw new Error('Vite dev server has no local port');
baseUrl = `http://127.0.0.1:${address.port}`;
installPageGlobals();
const actions = await vite.ssrLoadModule('/src/wallet/regtest-actions.ts');
const { getRegtestStatus } = await vite.ssrLoadModule('/src/wallet/regtest-client.ts');
// The app does this once at startup (src/main.tsx); the builders refuse to run without it.
const { setWalletNetwork } = await vite.ssrLoadModule('zerosats-validator/consensus/browser');
setWalletNetwork('regtest');
// Six 20-share MINTs give 120,000 ZSAT after CLAIM: enough for a transfer, vouchers and one minimum stake.
const MINT_COUNT = 6;
const SHARES_PER_MINT = 20;
// Referral payout changes must be at least this many blocks apart (R3).
const PAYOUT_CHANGE_INTERVAL_BLOCKS = 144;

try {
  await actions.requestRegtestStatus();
  await actions.requestRegtestConnect();
  let mintResult = null;
  for (let mintIndex = 0; mintIndex < MINT_COUNT; mintIndex += 1) {
    mintResult = await signAndFinalize('MINT', actions.buildRegtestMint(SHARES_PER_MINT), actions.finalizeRegtestMint);
  }
  await actions.requestRegtestMineToEnd();
  // Six MINT owners need two CLAIMs (at most four owners each).
  let claimResult = null;
  while (getRegtestStatus().pending > 0) {
    claimResult = await signAndFinalize('CLAIM', actions.buildRegtestClaim(), actions.finalizeRegtestClaim);
  }
  const payoutChange = await registerAndChangePayout();
  const transferResult = await signAndFinalize('TRANSFER', actions.buildRegtestTransfer('300', []),
    actions.finalizeRegtestTransfer);
  const usedViewKeyIndexes = [transferResult.transfer.changeViewKeyIndex];
  const voucherResult = await signAndFinalize('VOUCHER_BUY',
    actions.buildRegtestVoucherBuy(5, [], usedViewKeyIndexes), actions.finalizeRegtestVoucherBuy);
  usedViewKeyIndexes.push(voucherResult.voucherBuy.viewKeyIndex);
  const stakeResult = await stakeWithMerges(usedViewKeyIndexes);
  process.stdout.write(`${JSON.stringify({
    mint: { txid: mintResult.mint.txid, height: mintResult.mint.height,
      replayAccepted: mintResult.mint.acceptedByReplay, stateRoot: mintResult.mint.stateRoot },
    claim: { txid: claimResult.claim.txid, height: claimResult.claim.height,
      replayAccepted: claimResult.claim.acceptedByReplay, stateRoot: claimResult.claim.stateRoot,
      availableZsat: claimResult.available },
    transfer: { txid: transferResult.transfer.txid, height: transferResult.transfer.height,
      replayAccepted: transferResult.transfer.acceptedByReplay, stateRoot: transferResult.transfer.stateRoot,
      changeViewKeyIndex: transferResult.transfer.changeViewKeyIndex, availableZsat: transferResult.available },
    voucherBuy: voucherResult.voucherBuy,
    payoutChange,
    stake: { ...stakeResult.stake, merges: stakeResult.merges, availableZsat: stakeResult.available },
  })}\n`);
} finally {
  await cleanup();
}
if (cleanupRequested) process.exitCode ||= 130;
else process.exit(0);

// R3: register a referral payout address, check that a change within 144 blocks is refused, then change it. Payout
// scripts must be P2WPKH, P2WSH or P2TR, so both come from fresh Taproot addresses of the dev wallet (its connect
// address is legacy, for signmessage).
async function registerAndChangePayout() {
  const firstAddress = (await request('payout-script', {})).address;
  const secondAddress = (await request('payout-script', {})).address;
  const first = await signAndFinalize('REGISTER_PAYOUT', actions.buildRegtestPayoutChange(firstAddress),
    actions.finalizeRegtestPayoutChange);
  const early = await actions.buildRegtestPayoutChange(secondAddress).then(() => null, (error) => error.code);
  if (early !== 'REFERRER_PAYOUT_CHANGE_TOO_SOON') throw new Error(`early payout change was not refused: ${early}`);
  await request('mine', { blocks: PAYOUT_CHANGE_INTERVAL_BLOCKS });
  const changed = await signAndFinalize('CHANGE_PAYOUT', actions.buildRegtestPayoutChange(secondAddress),
    actions.finalizeRegtestPayoutChange);
  return { registered: first.payoutChange, earlyChangeRefused: early, changed: changed.payoutChange };
}

// The guided flow without a page: sign each merge the wallet plans, then the STAKE.
async function stakeWithMerges(usedViewKeyIndexes) {
  for (let merges = 0; ; merges += 1) {
    const draft = await actions.buildRegtestStake(usedViewKeyIndexes);
    if (draft.step === 'STAKE' || draft.step === 'SPEND') {
      const result = await signAndFinalize('STAKE', Promise.resolve(draft), actions.finalizeRegtestStake);
      return { ...result, merges };
    }
    const merged = await signAndFinalize('MERGE', Promise.resolve(draft), actions.finalizeRegtestTransfer);
    usedViewKeyIndexes.push(merged.transfer.changeViewKeyIndex);
  }
}

// What a page provides that Node lacks: a location to resolve /api and /proof-assets against.
function installPageGlobals() {
  globalThis.location = new URL(baseUrl);
  const nodeFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => nodeFetch(typeof input === 'string' ? new URL(input, baseUrl) : input, init);
}

async function request(path, body) {
  const response = await fetch(`${baseUrl}/api/regtest/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Regtest request failed (${response.status}).`);
  return result;
}

// Signs every PSBT of a browser-built draft with the regtest wallet (as the RegtestWalletAdapter does) and finalizes it.
async function signAndFinalize(type, draftPromise, finalize) {
  process.stderr.write(`[${new Date().toISOString()}] ${type}\n`);
  const draft = await draftPromise;
  const signedPsbts = [];
  for (let index = 0; index < draft.psbts.length; index += 1) {
    const signed = await request('sign', {
      psbtBase64: draft.psbts[index],
      toSignInputs: draft.toSignInputs[index],
      carrierInputIndexes: draft.carrierInputIndexes[index],
    });
    signedPsbts.push(signed.psbtBase64);
  }
  return finalize(draft.draftId, signedPsbts);
}
