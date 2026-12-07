import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { STATUS_DIGEST_INTERVAL_BLOCKS } from 'zerosats-validator/consensus/params';
import { mockApi } from '../src/api/mock-api';
import { getMessage, loadLocale, type Locale } from '../src/i18n';
import { NetworkSection } from '../src/pages/StatusSections';

function translator(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => Object.entries(values ?? {})
    .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)), getMessage(locale, key));
}

// Visible text of a rendered tree, one entry per summary row or paragraph.
function blockTexts(node: unknown, blocks: string[] = []): string[] {
  if (Array.isArray(node)) {
    node.forEach((child) => blockTexts(child, blocks));
    return blocks;
  }
  if (node === null || typeof node !== 'object') return blocks;
  const vnode = node as VNode<{ children?: unknown; class?: string }>;
  if (typeof vnode.type === 'function') {
    return blockTexts((vnode.type as (props: unknown) => unknown)(vnode.props), blocks);
  }
  if (vnode.type === 'p' || vnode.props.class === 'status-row') {
    blocks.push(inlineText(vnode.props.children));
    return blocks;
  }
  return blockTexts(vnode.props.children, blocks);
}

function inlineText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(inlineText).filter((text) => text !== '').join(' ');
  const vnode = node as VNode<{ children?: unknown }>;
  if (typeof vnode.type === 'function') return inlineText((vnode.type as (props: unknown) => unknown)(vnode.props));
  return inlineText(vnode.props.children);
}

// Signet on 2026-11-21 at block 331,947: node 1 last wrote a DIGEST at 331,878 and node 2 at 331,882, both matching
// the other node's root there. GET /digests/331947 lists no DIGEST, so the count of signers at this block was 0.
async function liveStatus() {
  return { ...await mockApi.getNetworkStatus(), bitcoinHeight: 331_947, matchingNodeCount: 0, nodeWarnings: [] };
}

describe('the state root signer count on the status page', () => {
  it('says the count is for this block and that a node signs only every 144 blocks', async () => {
    expect(STATUS_DIGEST_INTERVAL_BLOCKS).toBe(144);
    const texts = blockTexts(NetworkSection({ status: await liveStatus(), locale: 'en', t: translator('en') }));
    const row = texts.indexOf('Staked nodes that signed the state root at this block 0 nodes');
    expect(row).toBeGreaterThan(-1);
    expect(texts[row + 1]).toBe('A staked node signs (DIGEST) about once every 144 blocks, each at its own block, so '
      + 'most blocks have no signature. Each node\'s last DIGEST is in the Nodes list below.');
  });

  it('gives the same explanation in Chinese', async () => {
    await loadLocale('zh-CN');
    const texts = blockTexts(NetworkSection({ status: await liveStatus(), locale: 'zh-CN', t: translator('zh-CN') }));
    const row = texts.indexOf('在本区块签名状态根的质押节点 0 个节点');
    expect(row).toBeGreaterThan(-1);
    expect(texts[row + 1]).toBe('质押节点大约每 144 个区块签名（DIGEST）一次，各自在不同的区块，所以大多数区块没有签名。'
      + '每个节点最近一次 DIGEST 见下方节点列表。');
  });
});

// CTO, 2026-11-25: a node the page stopped waiting for is named on the status page, with what that means for trading.
describe('a node too slow to wait for, on the status page', () => {
  it('is named as slow, in every language', async () => {
    const node2 = 'https://198.51.100.2:8443';
    const expected: Record<Locale, string> = {
      en: `${node2} is responding slowly. Meanwhile the page shows data from the nodes that answered; a transaction `
        + 'still waits to check it against this node too.',
      'zh-CN': `${node2} 响应较慢：页面先显示已应答节点的数据；发起交易时仍会等它一起核对。`,
      'zh-TW': `${node2} 回應較慢：頁面先顯示已回應節點的資料；發起交易時仍會等它一起核對。`,
      ja: `${node2} の応答が遅れています。ページは先に応答したノードのデータを表示します。取引ではこのノードとの照合も待ちます。`,
      ko: `${node2}의 응답이 느립니다. 페이지는 먼저 응답한 노드의 데이터를 보여 주며, 거래는 이 노드와의 대조도 기다립니다.`,
      vi: `${node2} đang phản hồi chậm. Trong lúc chờ, trang hiển thị dữ liệu từ các nút đã phản hồi; giao dịch vẫn chờ `
        + 'đối chiếu với cả nút này.',
    };
    const status = { ...await liveStatus(), nodeWarnings: [{ url: node2, code: 'NODE_SLOW' }] };
    for (const locale of Object.keys(expected) as Locale[]) {
      await loadLocale(locale);
      expect(blockTexts(NetworkSection({ status, locale, t: translator(locale) }))).toContain(expected[locale]);
    }
  });
});

// Fable review 13, L-3: no agreed root only because a node has no root yet is shown as syncing.
describe('the no-agreed-root warning on the status page', () => {
  it('says the nodes are syncing for NODE_SYNCING and that they disagree for NODE_DISAGREEMENT', async () => {
    const shown = async (code: string) => blockTexts(NetworkSection({
      status: { ...await liveStatus(), nodeWarnings: [{ url: '', code }] }, locale: 'en', t: translator('en'),
    }));
    expect(await shown('NODE_SYNCING')).toContain('Node is syncing with Bitcoin');
    expect(await shown('NODE_DISAGREEMENT'))
      .toContain('Nodes disagree on the chain state. Signing waits until they agree.');
  });
});
