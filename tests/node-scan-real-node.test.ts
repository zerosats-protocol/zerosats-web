import { realpathSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NodeApiClient } from '../src/api/node-client';
import { readScanPage } from '../src/api/node-scan-pages';
import { SCAN_PAGE_BYTE_BUDGET } from '../src/api/node-scan-validation';
import { validator } from '../src/server/regtest-paths';
import { readScanBlocks } from '../src/wallet/node-wallet-scan';
import { NodeTxBackend } from '../src/wallet/tx-backend';

// The pinned validator's own HTTP server (node-api/server.mjs createNodeApiServer, the node the E2E runs) answers
// /notes/scan for a synthetic chain, so the pages are shaped by the node's real page rules: its byte budget ends pages
// early in a dense stretch, and one block larger than the budget comes as a page of its own. Adapted from the Fable
// review probe of 7939fa1 (2026-11-26). Blocks without a record (below FIRST) are skipped by the node.
const TEMPLATE = JSON.parse(readFileSync(new URL('./fixtures/node-api-regtest/notes-scan.json', import.meta.url),
  'utf8')).blocks[0];
const FIELD = 2188824287183927522224640574525727508854836440041603434369820418657580849561n;
const FIRST = 30;
const TIP = 399;
const HUGE = 200;
const hex = (value: number) => value.toString(16).padStart(64, '0');
const txid = (height: number, index: number) => hex(height * 1000 + index);

// Quiet blocks, a dense band of 12 transfers a block from 250 to 300, and one block of about 2.3 MB at HUGE.
function transfersAt(height: number): number {
  if (height === HUGE) return 3;
  if (height >= 250 && height <= 300) return 12;
  return height % 3 === 0 ? 1 : 0;
}

function chainRecords(): Map<number, Record<string, unknown>> {
  const records = new Map<number, Record<string, unknown>>();
  let leaf = 0;
  for (let height = FIRST; height <= TIP; height += 1) {
    const leaves: string[] = [];
    const newCommitments: Array<Record<string, unknown>> = [];
    const payloads: Array<Record<string, unknown>> = [];
    const nullifiers: string[] = [];
    for (let index = 0; index < transfersAt(height); index += 1) {
      payloads.push({ txid: txid(height, index), txIndex: index + 1,
        payloadHex: 'ab'.repeat(height === HUGE ? 390_000 : 1_500) });
      for (let output = 0; output < 2; output += 1) {
        const commitment = (FIELD - BigInt(leaf + leaves.length)).toString();
        newCommitments.push({ leafIndex: leaf + leaves.length, commitment, txid: txid(height, index), type: 'TRANSFER',
          ciphertextHex: 'cd'.repeat(600) });
        leaves.push(commitment);
        nullifiers.push((FIELD - BigInt(10_000_000 + height * 100 + index * 2 + output)).toString());
      }
    }
    records.set(height, { ...TEMPLATE, height, hash: hex(height + 7_000_000), firstLeafIndex: leaf,
      leafCount: leaves.length, leaves, newCommitments, payloads, nullifiers, refunds: [], mints: [], claims: [],
      explorer: { transactions: [] } });
    leaf += leaves.length;
  }
  return records;
}

const answers: Array<{ query: string; bytes: number; blocks: number; nextHeight: number | null }> = [];
const fetcher: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const text = await response.clone().text();
  const body = JSON.parse(text) as { blocks?: unknown[]; nextHeight?: number | null };
  answers.push({ query: String(input).split('?')[1] ?? '', bytes: Buffer.byteLength(text),
    blocks: body.blocks?.length ?? -1, nextHeight: body.nextHeight ?? null });
  return response;
};
let server: Server;
let url = '';

beforeAll(async () => {
  const serverModule = pathToFileURL(join(realpathSync(validator), 'node-api/server.mjs')).href;
  const { createNodeApiServer } = await import(/* @vite-ignore */ serverModule);
  const snapshot = { height: TIP, blockRecords: chainRecords(), stateRoot: hex(1) };
  server = createNodeApiServer({ follower: { read: async (reader: (value: unknown) => unknown) => reader(snapshot) },
    network: 'regtest', relayTransaction: async () => { throw new Error('no relay in this test'); },
    proofKeySha256: {}, logInternalError: () => undefined });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const client = () => new NodeApiClient(url, { fetcher, timeoutMs: 20_000,
  firstContact: { timeoutMs: 20_000, retryDelaysMs: [] } });

describe('/notes/scan from the pinned validator node', () => {
  it('reads every block to the tip at full pages, through pages the node ended early and one huge block', async () => {
    answers.length = 0;
    const blocks = await readScanBlocks(client(), 0);
    expect(blocks.map((block) => block.height)).toEqual(Array.from({ length: TIP - FIRST + 1 },
      (_, index) => FIRST + index));
    expect(answers.every((answer) => answer.query.endsWith('limit=144'))).toBe(true);
    const endedEarly = answers.filter((answer) => answer.nextHeight !== null && answer.blocks < 144);
    expect(endedEarly.length).toBeGreaterThan(1);
    expect(Math.max(...answers.filter((answer) => answer.blocks > 1).map((answer) => answer.bytes)))
      .toBeLessThanOrEqual(SCAN_PAGE_BYTE_BUDGET + 16_384);
    expect(answers.some((answer) => answer.blocks === 1 && answer.bytes > SCAN_PAGE_BYTE_BUDGET)).toBe(true);
  }, 60_000);

  it('lets the confirmation watcher find a transaction past an early-ended page and in the huge block', async () => {
    const node = client();
    Object.assign(node, { status: async () => ({ height: 240 }) });
    const backend = new NodeTxBackend({ nodes: [node] } as never);
    expect(await backend.awaitConfirmation(txid(TIP, 0), { timeoutMs: 20_000, pollMs: 5 })).toBe(TIP);
    Object.assign(node, { status: async () => ({ height: HUGE - 1 }) });
    expect(await backend.awaitConfirmation(txid(HUGE, 2), { timeoutMs: 20_000, pollMs: 5 })).toBe(HUGE);
  }, 60_000);

  it('answers past the tip with an empty last page, and the tip with one block', async () => {
    expect((await readScanPage(client(), TIP + 5)).view).toMatchObject({ nextHeight: null, blocks: [] });
    expect((await readScanPage(client(), TIP)).view.blocks).toHaveLength(1);
  });
});
