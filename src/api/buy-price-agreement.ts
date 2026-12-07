// A BUY note's unit price is untrusted display data from the node that served the scan. The history shows it only when
// every agreeing node reports the same value for that note (validator FRONTEND-NOTES, "BUY note 的成交信息"). Each
// agreeing node, the scanning one included, is asked for the one block holding the BUY, once per note per page load.
import type { ScannedNote } from '../wallet/scan-cursor';
import type { CheckedNode } from './node-pool';

// Older notes beyond this many BUY blocks show no price rather than cost one request per node each.
const MAX_CHECKED_BUY_BLOCKS = 50;
const CANONICAL_DECIMAL = /^(0|[1-9][0-9]*)$/;
const agreedPriceByCommitment = new Map<string, string | null>();

type NodeScanReader = Pick<CheckedNode, 'client'>;

function priceOf(note: ScannedNote): string | null {
  const value = note.unitPriceSats;
  return typeof value === 'string' && CANONICAL_DECIMAL.test(value) ? value : null;
}

async function reportedPrices(node: NodeScanReader, height: number): Promise<Map<string, unknown>> {
  const view = await node.client.notesScan(height, 1);
  const block = view.blocks.find((candidate) => candidate.height === height);
  return new Map((block?.newCommitments ?? []).map((record) => [record.commitment, record.sourceData?.unitPriceSats]));
}

// Every agreeing node's report for each block; null where a node did not answer.
async function nodeReports(heights: readonly number[], agreeingNodes: readonly NodeScanReader[]) {
  const perHeight = await Promise.all(heights.map(async (height) => [height,
    await Promise.all(agreeingNodes.map((node) => reportedPrices(node, height).catch(() => null)))] as const));
  return new Map<number, Array<Map<string, unknown> | null>>(perHeight);
}

function withoutPrice(note: ScannedNote): ScannedNote {
  const { unitPriceSats: _dropped, ...rest } = note;
  return rest as ScannedNote;
}

// The notes with unitPriceSats removed wherever the agreeing nodes do not all report that value. With no agreeing
// node to ask, no price is shown.
export async function withAgreedBuyPrices(
  notes: readonly ScannedNote[],
  agreeingNodes: readonly NodeScanReader[],
): Promise<ScannedNote[]> {
  if (agreeingNodes.length === 0) {
    return notes.map((note) => (note.unitPriceSats === undefined ? note : withoutPrice(note)));
  }
  const unchecked = notes.filter((note) => note.unitPriceSats !== undefined
    && !agreedPriceByCommitment.has(String(note.commitment)));
  const heights = [...new Set(unchecked.map((note) => note.height).filter(Number.isSafeInteger) as number[])]
    .sort((left, right) => right - left)
    .slice(0, MAX_CHECKED_BUY_BLOCKS);
  const reports = await nodeReports(heights, agreeingNodes);
  for (const note of unchecked) {
    const price = priceOf(note);
    const blockReports = reports.get(note.height as number);
    // Not checked this time (past the block limit, or a node did not answer): no price now, asked again next read.
    if (blockReports === undefined || blockReports.includes(null)) continue;
    const agreed = price !== null && blockReports.every((report) => report?.get(String(note.commitment)) === price);
    agreedPriceByCommitment.set(String(note.commitment), agreed ? price : null);
  }
  return notes.map((note) => {
    if (note.unitPriceSats === undefined) return note;
    return agreedPriceByCommitment.get(String(note.commitment)) === note.unitPriceSats ? note : withoutPrice(note);
  });
}
