import { describe, expect, it } from 'vitest';
import { explorerTxUrl } from '../src/format/explorer-tx-url';

const txid = '4245422b'.padEnd(64, 'a');

describe('block explorer link for a transaction', () => {
  it('links signet and mainnet txids to mempool.space', () => {
    expect(explorerTxUrl(txid, 'signet')).toBe(`https://mempool.space/signet/tx/${txid}`);
    expect(explorerTxUrl(txid, 'mainnet')).toBe(`https://mempool.space/tx/${txid}`);
  });

  it('gives no link on regtest', () => {
    expect(explorerTxUrl(txid, 'regtest')).toBeNull();
  });

  it('refuses anything that is not 64 lowercase hex characters', () => {
    expect(explorerTxUrl('mock-transfer-1', 'signet')).toBeNull();
    expect(explorerTxUrl(txid.slice(1), 'signet')).toBeNull();
    expect(explorerTxUrl(txid.toUpperCase(), 'signet')).toBeNull();
    expect(explorerTxUrl(`${txid.slice(0, 63)}/`, 'signet')).toBeNull();
  });
});

describe('transaction status shows the txid with a link and a copy button', () => {
  it('passes the explorer link and the txid copy message to the identifier control', async () => {
    const { TransactionStatus } = await import('../src/components/TransactionStatus');
    const { CopyableSensitiveIdentifier } = await import('../src/components/CopyableSensitiveIdentifier');
    const { ACTIVE_NETWORK } = await import('../src/node/network');
    const status = TransactionStatus({ state: { status: 'mempool', txid }, locale: 'en', t: (key: string) => key });
    const find = (node: unknown): { props: Record<string, unknown> } | undefined => {
      if (!node || typeof node !== 'object') return undefined;
      const vnode = node as { type?: unknown; props?: { children?: unknown } };
      if (vnode.type === CopyableSensitiveIdentifier) return vnode as { props: Record<string, unknown> };
      const children = vnode.props?.children;
      for (const child of Array.isArray(children) ? children : [children]) {
        const found = find(child);
        if (found) return found;
      }
      return undefined;
    };
    const control = find(status);
    expect(control?.props.value).toBe(txid);
    expect(control?.props.href).toBe(explorerTxUrl(txid, ACTIVE_NETWORK));
    expect(control?.props.copyFailedKey).toBe('transaction.txidCopyFailed');
  });
});
