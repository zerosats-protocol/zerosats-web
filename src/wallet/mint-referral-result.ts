// What a confirmed "btc-10pct" MINT received. When its referral was not established at its place in the chain, the
// buyer is allocated for what the treasury received, about 10% less (rules v4 section 5.4), and the user is told.
import type { NodeApiClient } from '../api/node-client';
import { getAgreeingNodesForWallet } from '../api/node-data-source';
import type { MintShortfall } from '../api/types';
import { changeMintReferralRecord, readMintReferralRecords, type MintReferralWallet } from './mint-referral-records';

type ScanClient = Pick<NodeApiClient, 'notesScan'>;
export type MintReferralResult = { established: boolean; allocatedAtomic: string; reason: string | null };

// A node may list the block a moment after it reports the confirmation.
const RESULT_RETRY_DELAYS_MS: readonly number[] = [2_000, 4_000, 8_000];
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

// The referral fields of a block's MINT rows are not in the scan accumulator, so the checked block leaves them out
// (node-scan-validation.ts); they are read from the block as received, for this notice only.
function resultIn(block: { mints?: ReadonlyArray<{ txid: string; allocatedAtomic: string }>;
  readonly wire?: Readonly<Record<string, unknown>> } | undefined, txid: string): MintReferralResult | null {
  const checked = block?.mints?.find((mint) => mint.txid === txid);
  const wire = Array.isArray(block?.wire?.mints) ? block.wire.mints as Array<Record<string, unknown>> : [];
  const row = wire.find((mint) => String(mint?.txid).toLowerCase() === txid);
  if (!checked || typeof row?.referralPaidSats !== 'string') return null;
  return { established: row.referralPaidSats !== '0', allocatedAtomic: checked.allocatedAtomic,
    reason: typeof row.referralIgnoredReason === 'string' ? row.referralIgnoredReason : null };
}

// The result as every agreeing node that lists the MINT reports it; null when none does, or when they differ.
export async function readMintReferralResult(txid: string, height: number, options: {
  clients?: () => Promise<readonly ScanClient[]>; wait?: ((ms: number) => Promise<void>) | null;
} = {}): Promise<MintReferralResult | null> {
  const clients = options.clients
    ?? (async () => (await getAgreeingNodesForWallet()).nodes.map((node) => node.client));
  // null: one read, no waiting.
  const wait = options.wait === undefined ? sleep : options.wait;
  for (let attempt = 0; ; attempt += 1) {
    const answers = await clients().then((nodes) => Promise.all(nodes.map((client) => client.notesScan(height, 1)
      .then((view) => resultIn(view.blocks.find((block) => block.height === height), txid), () => null))), () => []);
    const results = answers.filter((answer) => answer !== null);
    if (results.length > 0) {
      const [first] = results;
      const same = results.every((result) => JSON.stringify(result) === JSON.stringify(first));
      return same ? first : null;
    }
    if (wait === null || attempt >= RESULT_RETRY_DELAYS_MS.length) return null;
    await wait(RESULT_RETRY_DELAYS_MS[attempt]);
  }
}

export function mintReferralShortfall(result: MintReferralResult, expectedAtomic: string): MintShortfall | null {
  if (result.established || BigInt(result.allocatedAtomic) >= BigInt(expectedAtomic)) return null;
  return { allocatedAtomic: result.allocatedAtomic, expectedAtomic, reason: result.reason };
}

// Looks up the MINTs whose page was closed before their result was known: the wallet scan gives each one's height, the
// block its result. A MINT the scan has not seen yet stays open.
export async function settleMintReferralRecords(wallet: MintReferralWallet,
  entitlements: ReadonlyArray<{ txid?: unknown; height: number }>, read = readMintReferralResult): Promise<void> {
  for (const record of await readMintReferralRecords(wallet)) {
    if (record.txid === null || record.shortfall) continue;
    const height = entitlements.find((entry) => String(entry.txid).toLowerCase() === record.txid)?.height;
    const result = height === undefined ? null : await read(record.txid, height, { wait: null });
    if (!result) continue;
    const shortfall = mintReferralShortfall(result, record.expectedAtomic);
    await changeMintReferralRecord(wallet, record.id, shortfall ? { shortfall } : null);
  }
}
