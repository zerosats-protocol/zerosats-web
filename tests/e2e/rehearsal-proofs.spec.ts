import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { verificationKeyPathFor } from 'zerosats-validator/proof-key-files';
import { proofArtifactsFor } from 'zerosats-validator/consensus/params';

// The rehearsal's own proof keys in a real browser: the site's loader fetches the served files and checks them against
// the rehearsal's pins, and the wallet's provers make a claim_owner and a TRANSFER proof that its verification keys
// accept. The proofs need no chain. Synthetic notes: spendSecret's owner key, and Poseidon commitments of two notes.
const SPEND_SECRET = '123456789123456789';
const OWNER = '15128186921457327474491777759990742851926071149479007796365584111569418060969';
const NOTES = [
  { ownerPk: OWNER, valueAtomic: '60000000000000', credits: '3', rho: '1001', s: '77',
    commitment: '21514110927912057548224135835552915833152208752590272705377604547109245108368' },
  { ownerPk: OWNER, valueAtomic: '50000000000000', credits: '2', rho: '1002', s: '78',
    commitment: '15342353351824275104871879996761695656854479623555099092174658968187177145047' },
];
const RECIPIENT = { ownerPk: '5510217408334007702324361158417812140260599197899656547944914489296083238586',
  viewPkHex: '132c442be010fbd57e72603328aa76e71fccc1503aae219327d14d9c9993f472' };
const CLAIM_HASH = '987654321';

const key = (circuit: 'claim-owner' | 'transfer2x2-referral', network: 'rehearsal' | 'regtest'): unknown =>
  JSON.parse(readFileSync(verificationKeyPathFor(circuit, network), 'utf8'));

test('a browser proves with the rehearsal keys, and the development keys do not accept the result', async (
  { page }, testInfo,
) => {
  test.setTimeout(5 * 60_000);
  const served: string[] = [];
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith('/proof-assets/')) served.push(`${url.pathname}${url.search}`);
  });
  await page.goto('/en');
  await expect(page.locator('.rehearsal-notice')).toBeVisible();

  const claim = (verificationKey: unknown) => page.evaluate(`(async () => {
    const { proveClaimOwners } = await import('/src/wallet/claim-owner-proofs.ts');
    const [{ proof }] = await proveClaimOwners([{ ownerId: '${OWNER}', spendSecret: '${SPEND_SECRET}' }],
      '${CLAIM_HASH}', ${JSON.stringify(verificationKey)});
    return { signals: proof.publicSignals, bytes: [...proof.proof] };
  })()`) as Promise<{ signals: string[]; bytes: number[] }>;
  const transfer = (verificationKey: unknown) => page.evaluate(`(async () => {
    const { loadWalletBrowser } = await import('/src/wallet/wallet-browser-loader.ts');
    const { proofBytes } = await import('/src/wallet/proof-sources.ts');
    const { createTransferProofInBrowser } = await loadWalletBrowser();
    const notes = ${JSON.stringify(NOTES)};
    const result = await createTransferProofInBrowser({
      inputs: notes.map((note) => ({ note, spendSecret: '${SPEND_SECRET}' })),
      leafCommitments: ['11', notes[0].commitment, '12', notes[1].commitment],
      extraOutputs: [{ sats: 500, scriptHex: '0014' + 'ab'.repeat(20) }],
      recipient: ${JSON.stringify(RECIPIENT)}, transferValueAtomic: '100000000000000',
      seedHex: 'a1'.repeat(32), changeViewKeyIndex: 1,
      wasm: await proofBytes('transfer2x2-referral', 'wasm'), zkey: await proofBytes('transfer2x2-referral', 'zkey'),
      verificationKey: ${JSON.stringify(verificationKey)},
    });
    return { payloadHex: result.payloadHex, valueOut: result.valueOut };
  })()`) as Promise<{ payloadHex: string; valueOut: string[] }>;

  const claimProof = await claim(key('claim-owner', 'rehearsal'));
  expect(claimProof.bytes).toHaveLength(256);
  expect(claimProof.signals).toContain(OWNER);
  const transferProof = await transfer(key('transfer2x2-referral', 'rehearsal'));
  expect(transferProof.valueOut).toEqual(['100000000000000', '10000000000000']);
  // For a check outside the browser with the node's own verifier.
  await testInfo.attach('proofs.json', { body: JSON.stringify({ claimProof, transferProof }),
    contentType: 'application/json' });

  const pins = proofArtifactsFor('rehearsal');
  expect(new Set(served)).toEqual(new Set([
    `/proof-assets/claim-owner.wasm?sha256=${pins.claimOwner.wasm.sha256}`,
    `/proof-assets/claim-owner.zkey?sha256=${pins.claimOwner.zkey.sha256}`,
    `/proof-assets/transfer2x2-referral.wasm?sha256=${pins.transfer2x2Referral.wasm.sha256}`,
    `/proof-assets/transfer2x2-referral.zkey?sha256=${pins.transfer2x2Referral.zkey.sha256}`,
  ]));

  await expect(claim(key('claim-owner', 'regtest'))).rejects.toThrow('claim_owner proof failed local verification');
  await expect(transfer(key('transfer2x2-referral', 'regtest'))).rejects.toThrow('differs from the pinned key');
});
