// A lying node for the regtest-liar E2E project (MAINNET-CHECKLIST M13): an HTTP proxy in front of the honest regtest
// node that answers every request with the honest node's answer, except that the mode set on its control port
// rewrites one kind of answer. The website is built with both node URLs, so it sees one honest and one lying node.
// Control port: POST /mode {"mode": "<name>"} sets the lie, GET /state reports the mode and how many answers were
// rewritten (a test asserts the lie was actually served) and how many requests reached it on each path (whether the
// website asked this node at all), POST /reset goes back to honest.
// Scan v2 (validator a28947a89 and later): with {"consistent": true} a scan or lot lie also recomputes the node's own
// scanAcc (and /notes/scan-commitment) or lotsDigest over the changed data, so the lying node does not contradict
// itself and only a comparison with the other node can catch it. The hashes come from the linked validator
// (zerosats-validator/wallet-browser), loaded only when a consistent lie is first served.
import { createServer } from 'node:http';

const MAX_BODY_BYTES = 1024 * 1024;
const HOP_HEADERS = new Set(['connection', 'content-encoding', 'content-length', 'keep-alive', 'transfer-encoding']);

let upstreamUrl = '';
let selfUrl = '';
// The honest node's /nodes lists only itself; the website keeps the nodes discovery returns (node-data-source.ts), so
// without this entry the lying node would leave the pool after the first discovery and no lie would reach it
// (withSelfListed).
const SELF_STAKE_ID = 'm13-lying-node';
let mode = 'honest';
let rewritten = {};
// Every request but a CORS preflight, by path, since the mode was set.
let requested = {};
let consistent = false;
// state-proof-stale: false while it records answers, true once it plays them back.
let replaying = false;

// A different field element of the same form: hex keeps its length, decimal strings get one added.
export function otherValue(value) {
  if (/^[0-9a-f]+$/.test(value) && !/^[0-9]+$/.test(value)) {
    const last = value.at(-1) === '0' ? '1' : '0';
    return `${value.slice(0, -1)}${last}`;
  }
  if (/^[0-9]+$/.test(value)) return (BigInt(value) + 1n).toString();
  throw new TypeError(`cannot alter ${value}`);
}

// Each lie: which answers it rewrites, and how. A rewrite returns false when the answer held nothing to lie about.
export const LIES = {
  honest: null,
  silent: null,
  // The node accepts the connection and never answers (stuck, or holding requests on purpose).
  hang: null,
  // The lots: a cheaper price, a bigger lot, another LIST height, or the first lot left out.
  'lots-price': { path: /^\/market\/lots/, rewrite: (view) => everyLot(view, (lot) => {
    lot.unitPriceSats = Math.max(1, Math.floor(lot.unitPriceSats / 2));
    lot.priceSats = (BigInt(lot.priceSats) / 2n).toString();
  }) },
  'lots-size': { path: /^\/market\/lots/, rewrite: (view) => everyLot(view, (lot) => {
    lot.valueAtomic = (BigInt(lot.valueAtomic) * 2n).toString();
  }) },
  'lots-listed-height': { path: /^\/market\/lots/, rewrite: (view) => everyLot(view, (lot) => {
    lot.listedHeight = typeof lot.listedHeight === 'number' ? Math.max(0, lot.listedHeight - 5) : 1;
  }) },
  'lots-omit': { path: /^\/market\/lots/, rewrite: (view) => {
    if (!Array.isArray(view.lots) || view.lots.length === 0) return false;
    view.lots.shift();
    view.total = Math.max(0, view.total - 1);
    return aheadOfHonest(view);
  } },
  // The wallet scan: a leaf replaced (its block's note root left as it was), or a block's note root replaced.
  'scan-leaf': { path: /^\/notes\/scan/, rewrite: (view) => firstBlockWithLeaves(view, (block) => {
    block.leaves[0] = otherValue(block.leaves[0]);
    const commitment = block.newCommitments?.find((entry) => entry.leafIndex === block.firstLeafIndex);
    if (commitment) commitment.commitment = block.leaves[0];
  }) },
  // Every block's root: the other node's check asks for one block, often one that added no leaf. A scan v2 website asks
  // the node it did not scan for /notes/scan-commitment/:height instead, so that answer's noteRoot changes too.
  'scan-root': { path: /^\/notes\/scan/, rewrite: (view) => {
    if (typeof view.noteRoot === 'string' && !Array.isArray(view.blocks)) {
      view.noteRoot = otherValue(view.noteRoot);
      return true;
    }
    return everyBlockWith(view, 'noteRoot', (block) => {
      block.noteRoot = otherValue(block.noteRoot);
    });
  } },
  // Scan v2 drill (DESIGN-SCAN-V2-20261130 §5, cases 1-5): records that add no leaf, which the note root cannot catch.
  // Each lie applies to every block of the page, so the wallet's own records are surely among those changed.
  // Fable review N-2: a spendKeyIndex added to every claims[].note. scanAcc hashes only listed note fields (validator
  // note-scan-agreement.mjs), so the commitment the other node gives still matches.
  'scan-claim-spend-key-index': { path: /^\/notes\/scan\?/, rewrite: (view) => {
    let changed = false;
    everyBlockWith(view, 'claims', (block) => {
      for (const claim of block.claims) {
        if (claim?.note && typeof claim.note === 'object') {
          claim.note.spendKeyIndex = '999999';
          changed = true;
        }
      }
    });
    return changed;
  } },
  'scan-drop-nullifier': { path: /^\/notes\/scan/, rewrite: (view) => everyBlockWith(view, 'nullifiers', (block) => {
    block.nullifiers = [];
  }) },
  'scan-drop-mint': { path: /^\/notes\/scan/, rewrite: (view) => everyBlockWith(view, 'mints', (block) => {
    block.mints = [];
  }) },
  'scan-skip-block': { path: /^\/notes\/scan/, rewrite: (view) => {
    if (!Array.isArray(view.blocks)) return false;
    const kept = view.blocks.filter((block) => block.leafCount > 0
      || !['claims', 'nullifiers', 'payloads', 'mints', 'refunds'].some((field) => block[field]?.length > 0));
    if (kept.length === view.blocks.length) return false;
    view.blocks = kept;
    return true;
  } },
  'scan-ciphertext': { path: /^\/notes\/scan/, rewrite: (view) => {
    const entries = (view.blocks ?? []).flatMap((block) => block.newCommitments ?? [])
      .filter((commitment) => typeof commitment.ciphertextHex === 'string' && commitment.ciphertextHex.length > 0);
    for (const entry of entries) entry.ciphertextHex = flipHexCharacter(entry.ciphertextHex);
    return entries.length > 0;
  } },
  'scan-payload': { path: /^\/notes\/scan/, rewrite: (view) => {
    const payloads = (view.blocks ?? []).flatMap((block) => block.payloads ?? [])
      .filter((entry) => typeof entry.payloadHex === 'string' && entry.payloadHex.length > 0);
    for (const payload of payloads) payload.payloadHex = flipHexCharacter(payload.payloadHex);
    return payloads.length > 0;
  } },
  // Case 6: a BUY state proof with one sibling hash changed.
  'proof-sibling': { path: /^\/buy-proof\//, rewrite: (view) => changeFirstSibling(view) },
  // The state-proof cases from the lying node alone. The website reads its state proofs from /buy-proof (also with scan
  // v2, web 7612d8b verify-buy.ts; it never asks /state-proof), so both lies are told there.
  // One sibling hash changed in the lying node's /buy-proof answer.
  'state-proof-sibling': { path: /^\/buy-proof\//, rewrite: (view) => changeFirstSibling(view) },
  // A proof that was true at an older height. The mode first records every /buy-proof answer; with {"replay": true} it
  // sends the recorded answer back instead of the node's current one (the same path and query's, else the latest
  // recorded), e.g. after three more blocks were mined.
  'state-proof-stale': { path: /^\/buy-proof\//, rewrite: () => false },
  // Scan v2 "unchecked" answers (§3): no scan-commitment at all (a node restored from a checkpoint), scan pages whose
  // blocks carry no scanAcc although the page names a version, or a version the website does not know.
  'commitment-404': { path: /^\/notes\/scan-commitment\//, rewrite: () => false,
    respond: () => ({ status: 404, view: { error: 'NOT_FOUND', message: 'no scan record with a scanAcc here' } }) },
  'scan-acc-missing': { path: /^\/notes\/scan\?/, rewrite: (view) => {
    const blocks = (view.blocks ?? []).filter((block) => typeof block.scanAcc === 'string');
    for (const block of blocks) delete block.scanAcc;
    return blocks.length > 0 && view.scanAccVersion !== undefined;
  } },
  'scan-acc-version': { path: /^\/notes\/scan(\?|-commitment\/)/, rewrite: (view) => {
    for (const field of ['scanAccVersion', 'version']) {
      if (view[field] !== undefined) {
        view[field] = 2;
        return true;
      }
    }
    return false;
  } },
  // Case 8: the lot list's total reported short, a truncation claimed (the last lot left out, total kept), or a lower
  // view height.
  'lots-total-low': { path: /^\/market\/lots/, rewrite: (view) => {
    if (!Number.isSafeInteger(view.total) || view.total < 1) return false;
    view.total -= 1;
    return aheadOfHonest(view);
  } },
  'lots-truncated': { path: /^\/market\/lots/, rewrite: (view) => {
    if (!Array.isArray(view.lots) || view.lots.length === 0) return false;
    view.lots.pop();
    return aheadOfHonest(view);
  } },
  'lots-low-height': { path: /^\/market\/lots/, rewrite: (view) => {
    if (!Number.isSafeInteger(view.height) || view.height < 10) return false;
    view.height -= 10;
    return true;
  } },
  // The seller's presignatures: one byte of the first one changed, or two lots' presignatures swapped.
  'presigs-corrupt': { path: /^\/listings\/[0-9a-f]{64}\/presigs$/, rewrite: (view) => {
    if (!Array.isArray(view.presigs) || view.presigs.length === 0) return false;
    view.presigs[0].psbt = flipSignatureByte(view.presigs[0].psbt);
    return true;
  } },
  'presigs-swap': { path: /^\/listings\/[0-9a-f]{64}\/presigs$/, rewrite: (view) => {
    if (!Array.isArray(view.presigs) || view.presigs.length < 2) return false;
    [view.presigs[0].psbt, view.presigs[1].psbt] = [view.presigs[1].psbt, view.presigs[0].psbt];
    return true;
  } },
  // The node's chain state. /status stateRoot is shown on the Status page only; the nodes are compared on the
  // /digests/:height localRoot, and a transaction's status view on the /status-view stateRoot.
  'status-root': { path: /^\/status$/, rewrite: (view) => {
    if (typeof view.stateRoot !== 'string') return false;
    view.stateRoot = otherValue(view.stateRoot);
    return true;
  } },
  'digest-root': { path: /^\/digests\/\d+$/, rewrite: (view) => {
    if (typeof view.localRoot !== 'string') return false;
    view.localRoot = otherValue(view.localRoot);
    return true;
  } },
  'status-view-root': { path: /^\/status-view$/, rewrite: (view) => {
    if (typeof view.stateRoot !== 'string') return false;
    view.stateRoot = otherValue(view.stateRoot);
    return true;
  } },
};

function changeFirstSibling(view) {
  const item = (view.items ?? []).find((entry) => Array.isArray(entry.siblings) && entry.siblings.length > 0);
  if (!item) return false;
  item.siblings[0] = flipHexCharacter(item.siblings[0]);
  return true;
}

function everyLot(view, change) {
  if (!Array.isArray(view.lots) || view.lots.length === 0) return false;
  for (const lot of view.lots) change(lot);
  return aheadOfHonest(view);
}

// The website takes lot rows from the view furthest ahead (node-backed-reads.ts projectAgreeingMarketLots), so a lot
// lie also claims one block more than the honest node; otherwise the honest rows would usually be shown. A consistent
// lie stays at the honest (height, blockHash) instead, where scan v2 compares the two nodes' lotsDigest.
function aheadOfHonest(view) {
  if (!consistent && Number.isSafeInteger(view.height)) view.height += 1;
  return true;
}

// The lies that can be told consistently: each changes every block (or every lot) by the same rule whatever page it
// is in, so the proxy can replay it over the whole chain when it recomputes scanAcc.
export const CONSISTENT_MODES = new Set(['scan-drop-nullifier', 'scan-drop-mint', 'scan-skip-block', 'scan-ciphertext',
  'scan-payload', 'lots-price', 'lots-size', 'lots-listed-height', 'lots-omit', 'lots-total-low', 'lots-truncated',
  'lots-low-height']);

let validatorHashes = null;
async function hashes() {
  validatorHashes ??= import('zerosats-validator/wallet-browser');
  return validatorHashes;
}

async function upstreamJson(pathAndQuery) {
  const answer = await fetch(new URL(pathAndQuery, upstreamUrl));
  if (!answer.ok) throw new Error(`upstream ${pathAndQuery} answered ${answer.status}`);
  return answer.json();
}

let upstreamNetwork = null;
async function network() {
  upstreamNetwork ??= (await upstreamJson('/status')).network;
  return upstreamNetwork;
}

// The lying node's own scanAcc chain: every block from the first record, with the current lie applied, hashed in
// order. Alongside, the honest chain is recomputed and checked against the scanAcc the honest node sent, so a proxy
// that hashes differently from the node fails loudly instead of lying by accident.
let liedChain = null;

function resetConsistency() {
  liedChain = null;
}

async function liedScanAccThrough(height) {
  const { scanAccSeed, nextScanAcc } = await hashes();
  if (liedChain === null) {
    const seed = scanAccSeed(await network());
    liedChain = { filledTo: -1, lied: seed, honest: seed, byHeight: new Map() };
  }
  const rule = LIES[mode];
  while (liedChain.filledTo < height) {
    const page = await upstreamJson(`/notes/scan?fromHeight=${liedChain.filledTo + 1}&limit=144`);
    const fresh = (page.blocks ?? []).filter((block) => block.height > liedChain.filledTo);
    for (const block of fresh) {
      liedChain.honest = nextScanAcc(liedChain.honest, block);
      if (block.scanAcc !== liedChain.honest) {
        throw new Error(`the proxy's scanAcc at ${block.height} differs from the node's; consistent lies are off`);
      }
    }
    const changed = structuredClone({ ...page, blocks: fresh });
    rule.rewrite(changed);
    for (const block of changed.blocks) {
      liedChain.lied = nextScanAcc(liedChain.lied, block);
      liedChain.byHeight.set(block.height, liedChain.lied);
    }
    const last = page.nextHeight === null || page.nextHeight === undefined ? page.height : page.nextHeight - 1;
    if (!(last > liedChain.filledTo)) break;
    liedChain.filledTo = last;
  }
}

// The lied scanAcc after the last block at or below height that the lying node still serves.
function liedScanAccAt(height) {
  for (let at = height; at >= 0; at -= 1) {
    const value = liedChain.byHeight.get(at);
    if (value !== undefined) return value;
  }
  return null;
}

// After the lie: put the lying node's own scanAcc on each served block, or on its scan-commitment answer.
async function consistentScan(pathname, view) {
  if (pathname === '/notes/scan') {
    const blocks = view.blocks ?? [];
    if (blocks.length === 0) return false;
    await liedScanAccThrough(blocks.at(-1).height);
    let changed = false;
    for (const block of blocks) {
      const value = liedScanAccAt(block.height);
      if (block.scanAcc !== value) changed = true;
      block.scanAcc = value;
    }
    return changed;
  }
  if (pathname.startsWith('/notes/scan-commitment/') && Number.isSafeInteger(view.height)) {
    await liedScanAccThrough(view.height);
    const value = liedScanAccAt(view.height);
    const changed = view.scanAcc !== value;
    view.scanAcc = value;
    return changed;
  }
  return false;
}

// After a lot lie: the lotsDigest the lying node's list hashes to, at the view's (height, blockHash). The honest
// digest is recomputed first and must match what the honest node sent. The proxy sees one page, so the lie is
// consistent only when that page holds every lot of the query (the drill reads limit=100).
async function consistentLots(url, honest, view) {
  if (typeof honest.lotsDigest !== 'string') return false;
  const { lotsDigest } = await hashes();
  const bound = (name) => (url.searchParams.has(name) ? Number(url.searchParams.get(name)) : null);
  const query = { network: await network(), minPriceSats: bound('minPrice'), maxPriceSats: bound('maxPrice') };
  if (honest.total !== honest.lots.length) throw new Error('a consistent lot lie needs every lot in one page');
  if (lotsDigest({ ...query, height: honest.height, blockHash: honest.blockHash, lots: honest.lots })
    !== honest.lotsDigest) {
    throw new Error("the proxy's lotsDigest differs from the node's; consistent lies are off");
  }
  if (view.height !== honest.height) {
    const page = await upstreamJson(`/notes/scan?fromHeight=${view.height}&limit=1`);
    view.blockHash = page.blocks?.find((block) => block.height === view.height)?.hash ?? null;
  }
  view.lotsDigest = lotsDigest({ ...query, height: view.height, blockHash: view.blockHash, lots: view.lots });
  return true;
}

// hang: the requests held open; a mode change drops their connections, so a test does not leave them to the next case.
const hanging = new Set();

function dropHangingRequests() {
  for (const response of hanging) response.destroy();
  hanging.clear();
}

// state-proof-stale: the recorded /buy-proof answers, by path and query, and the latest one.
const recordedProofs = new Map();
let latestProof = null;

function everyBlockWith(view, field, change) {
  const blocks = Array.isArray(view.blocks) ? view.blocks.filter((entry) => entry[field]?.length > 0) : [];
  for (const block of blocks) change(block);
  return blocks.length > 0;
}

// One hex digit in the middle changed, so the value keeps its length and form.
export function flipHexCharacter(hex) {
  const index = Math.floor(hex.length / 2);
  const digit = hex[index] === '0' ? '1' : '0';
  return `${hex.slice(0, index)}${digit}${hex.slice(index + 1)}`;
}

function firstBlockWithLeaves(view, change) {
  const block = Array.isArray(view.blocks) ? view.blocks.find((entry) => entry.leaves?.length > 0) : undefined;
  if (!block) return false;
  change(block);
  return true;
}

// One byte in the middle of the first input's signature (PSBT_IN_TAP_KEY_SIG 0x13, PSBT_IN_PARTIAL_SIG 0x02 or
// PSBT_IN_FINAL_SCRIPTWITNESS 0x08), so the PSBT still parses but the signature no longer verifies.
const SIGNATURE_KEY_TYPES = new Set([0x13, 0x02, 0x08]);

function readCompactSize(bytes, offset) {
  const first = bytes[offset];
  if (first < 0xfd) return [first, offset + 1];
  if (first === 0xfd) return [bytes.readUInt16LE(offset + 1), offset + 3];
  if (first === 0xfe) return [bytes.readUInt32LE(offset + 1), offset + 5];
  throw new RangeError('PSBT field is too large');
}

// [key type, value start, value end] for each pair of the map at offset, and the offset after its 0x00 separator.
function readMap(bytes, offset) {
  const pairs = [];
  let position = offset;
  while (position < bytes.length && bytes[position] !== 0x00) {
    const [keyLength, keyStart] = readCompactSize(bytes, position);
    const [valueLength, valueStart] = readCompactSize(bytes, keyStart + keyLength);
    pairs.push([bytes[keyStart], valueStart, valueStart + valueLength]);
    position = valueStart + valueLength;
  }
  if (position >= bytes.length) throw new RangeError('PSBT map has no separator');
  return [pairs, position + 1];
}

export function flipSignatureByte(psbtBase64) {
  const bytes = Buffer.from(psbtBase64, 'base64');
  if (bytes.subarray(0, 5).toString('latin1') !== 'psbt\xff') throw new TypeError('not a PSBT');
  const [, inputStart] = readMap(bytes, 5);
  const [inputPairs] = readMap(bytes, inputStart);
  const signature = inputPairs.find(([keyType]) => SIGNATURE_KEY_TYPES.has(keyType));
  if (!signature) throw new TypeError('the first input carries no signature');
  const [, valueStart, valueEnd] = signature;
  bytes[valueStart + Math.floor((valueEnd - valueStart) / 2)] ^= 0x01;
  return bytes.toString('base64');
}

// The node answers /nodes as { height, nodes: [...] } (validator node-api/views.mjs nodesView). An earlier version
// expected a bare array, left the answer unchanged, and so the website's discovery kept the honest node alone: the
// lying node left the pool after the first check (liar2 case 1, 12-01: 4292 got /status 2 times, 4290 got 23).
export function withSelfListed(bytes, self = selfUrl, stakeId = SELF_STAKE_ID) {
  let view;
  try {
    view = JSON.parse(bytes.toString('utf8'));
  } catch {
    return bytes;
  }
  const endpoints = Array.isArray(view) ? view : view?.nodes;
  // An empty list (no node staked or no DIGEST yet) stays empty: discovery then keeps both configured nodes. Listing
  // itself there made the lying node the only one discovered and left the honest node out of the pool (scan-v2
  // second-node E2E on web 7612d8b, 12-01: MINT_SCAN_UNCONFIRMED, 4290 asked only at the start).
  if (!Array.isArray(endpoints) || endpoints.length === 0
    || endpoints.some((endpoint) => endpoint?.apiUrl === self)) return bytes;
  const lastDigestHeight = endpoints[0]?.lastDigestHeight ?? 0;
  const listed = [...endpoints, { stakeId, apiUrl: self, lastDigestHeight }];
  return Buffer.from(JSON.stringify(Array.isArray(view) ? listed : { ...view, nodes: listed }));
}

async function readBody(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw new RangeError('request body is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function upstreamHeaders(request) {
  const headers = {};
  for (const [name, value] of Object.entries(request.headers)) {
    if (!HOP_HEADERS.has(name) && name !== 'host' && name !== 'accept-encoding') headers[name] = value;
  }
  return headers;
}

function lieFor(path, contentType) {
  const lie = LIES[mode];
  return lie && lie.path.test(path) && contentType.includes('application/json') ? lie : null;
}

async function proxy(request, response) {
  const url = new URL(request.url ?? '/', upstreamUrl);
  if (request.method !== 'OPTIONS') requested[url.pathname] = (requested[url.pathname] ?? 0) + 1;
  // Case 9: the node does not answer (a closed port looks the same to the browser as this 503).
  if (mode === 'silent') {
    rewritten[url.pathname] = (rewritten[url.pathname] ?? 0) + 1;
    response.writeHead(503, { 'access-control-allow-origin': '*' });
    response.end();
    return;
  }
  if (mode === 'hang') {
    rewritten[url.pathname] = (rewritten[url.pathname] ?? 0) + 1;
    hanging.add(response);
    response.on('close', () => hanging.delete(response));
    return;
  }
  const respond = LIES[mode]?.respond;
  if (respond && LIES[mode].path.test(url.pathname + url.search) && request.method !== 'OPTIONS') {
    const { status, view } = respond(url);
    rewritten[url.pathname] = (rewritten[url.pathname] ?? 0) + 1;
    response.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    response.end(JSON.stringify(view));
    return;
  }
  const body = ['GET', 'HEAD', 'OPTIONS'].includes(request.method ?? 'GET') ? undefined : await readBody(request);
  const answer = await fetch(url, { method: request.method, headers: upstreamHeaders(request), body });
  let bytes = Buffer.from(await answer.arrayBuffer());
  const lie = lieFor(url.pathname + url.search, answer.headers.get('content-type') ?? '');
  if (url.pathname === '/nodes' && answer.ok) bytes = withSelfListed(bytes);
  if (mode === 'state-proof-stale' && url.pathname.startsWith('/buy-proof/') && answer.ok) {
    const key = url.pathname + url.search;
    if (!replaying) {
      recordedProofs.set(key, bytes);
      latestProof = bytes;
    } else if (latestProof !== null) {
      bytes = recordedProofs.get(key) ?? latestProof;
      rewritten[url.pathname] = (rewritten[url.pathname] ?? 0) + 1;
    }
  }
  if (lie && answer.ok) {
    const view = JSON.parse(bytes.toString('utf8'));
    const honest = consistent ? structuredClone(view) : null;
    let changed = lie.rewrite(view);
    if (consistent && url.pathname.startsWith('/notes/scan')) changed = await consistentScan(url.pathname, view) || changed;
    if (consistent && changed && url.pathname === '/market/lots') await consistentLots(url, honest, view);
    if (changed) {
      bytes = Buffer.from(JSON.stringify(view));
      rewritten[url.pathname] = (rewritten[url.pathname] ?? 0) + 1;
    }
  }
  const headers = {};
  answer.headers.forEach((value, name) => { if (!HOP_HEADERS.has(name)) headers[name] = value; });
  headers['content-length'] = String(bytes.length);
  response.writeHead(answer.status, headers);
  response.end(request.method === 'HEAD' ? undefined : bytes);
}

async function control(request, response) {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (request.method === 'POST' && url.pathname === '/mode') {
    const options = JSON.parse((await readBody(request)).toString('utf8') || '{}');
    if (!Object.hasOwn(LIES, options.mode)) throw new RangeError(`unknown mode ${options.mode}`);
    if (options.consistent === true && !CONSISTENT_MODES.has(options.mode)) {
      throw new RangeError(`${options.mode} cannot be told consistently`);
    }
    if (options.replay === true && options.mode !== 'state-proof-stale') throw new RangeError('only state-proof-stale replays');
    // Recording starts afresh each time the stale-proof mode is set without replay.
    if (options.mode !== 'state-proof-stale' || options.replay !== true) {
      recordedProofs.clear();
      latestProof = null;
    }
    mode = options.mode;
    consistent = options.consistent === true;
    replaying = options.replay === true;
    rewritten = {};
    requested = {};
    resetConsistency();
    dropHangingRequests();
  } else if (request.method === 'POST' && url.pathname === '/reset') {
    mode = 'honest';
    consistent = false;
    replaying = false;
    rewritten = {};
    requested = {};
    recordedProofs.clear();
    latestProof = null;
    resetConsistency();
    dropHangingRequests();
  } else if (!(request.method === 'GET' && url.pathname === '/state')) {
    throw new RangeError(`unknown control route ${url.pathname}`);
  }
  return { mode, consistent, replaying, recorded: recordedProofs.size, hanging: hanging.size, rewritten,
    requested };
}

function serve(handler, label) {
  return async (request, response) => {
    try {
      await handler(request, response);
    } catch (error) {
      process.stderr.write(`${label}: ${error instanceof Error ? error.message : String(error)}\n`);
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
  };
}

function parseArguments(argv) {
  const [listenPort, upstream, controlPort] = [Number(argv[0]), argv[1], Number(argv[2])];
  const portsValid = [listenPort, controlPort].every((port) => Number.isSafeInteger(port) && port >= 1024
    && port <= 65_535);
  if (!portsValid || !/^http:\/\/127\.0\.0\.1:\d+$/.test(upstream ?? '')) {
    throw new RangeError('usage: e2e-liar-proxy.mjs <listen port> <http://127.0.0.1:upstream port> <control port>');
  }
  return { listenPort, upstream, controlPort };
}

// Starts the proxy and its control port; returns both servers once they listen (tests close them).
export async function startLiarProxy({ listenPort, upstream, controlPort }) {
  upstreamUrl = upstream;
  selfUrl = `http://127.0.0.1:${listenPort}`;
  upstreamNetwork = null;
  const listen = (server, port) => new Promise((resolveListen) => server.listen(port, '127.0.0.1', resolveListen));
  const proxyServer = createServer(serve(proxy, 'proxy'));
  const controlServer = createServer(serve(async (request, response) => {
    const state = await control(request, response);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(state));
  }, 'control'));
  await Promise.all([listen(proxyServer, listenPort), listen(controlServer, controlPort)]);
  return { proxyServer, controlServer };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const options = parseArguments(process.argv.slice(2));
  await startLiarProxy(options);
  process.stdout.write(`lying node proxy on ${options.listenPort} for ${options.upstream}, control on ${options.controlPort}\n`);
}
