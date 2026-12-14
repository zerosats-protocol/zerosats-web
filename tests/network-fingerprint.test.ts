import { describe, expect, it } from 'vitest';
import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';
import { dropStaleNetworkCaches, networkFingerprint } from '../src/node/network-fingerprint';

class FakeStorage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  keys() { return [...this.values.keys()].sort(); }
}

const identityHash = 'ab'.repeat(32);
const cacheKeys = (network: string) => [
  `zsat:view-key-indexes:${network}:${identityHash}`,
  `zsat:voucher-key-indexes:${network}:${identityHash}`,
  `zsat:mint-key-indexes:${network}:${identityHash}`,
  `zsat:pending-listings:${network}:${identityHash}`,
  `zsat:anchor-presigns:${network}:${identityHash}`,
  `zerosats.pendingReferralCode.${network}`,
];
const preferences = ['zerosats.locale', 'zerosats.node.address'];

function filled(): FakeStorage {
  const storage = new FakeStorage();
  for (const key of [...cacheKeys('signet'), ...cacheKeys('mainnet'), ...preferences]) storage.setItem(key, 'x');
  return storage;
}

describe('network fingerprint', () => {
  it('names the network, the mint start height and a hash of the validator parameters', () => {
    const signet = NETWORK_MINT_PARAMETERS.signet as unknown as { mintStartHeight: number };
    expect(networkFingerprint('signet')).toMatch(new RegExp(`^signet:${signet.mintStartHeight}:[0-9a-f]{8}$`));
    expect(networkFingerprint('signet')).toBe(networkFingerprint('signet'));
    expect(networkFingerprint('signet')).not.toBe(networkFingerprint('regtest'));
  });

  it('drops a network\'s cached entries once when no fingerprint is recorded, keeping preferences and other networks', () => {
    const storage = filled();
    expect(dropStaleNetworkCaches('signet', storage)).toBe(cacheKeys('signet').length);
    expect(storage.keys()).toEqual([
      ...cacheKeys('mainnet'), ...preferences, 'zerosats.networkFingerprint.signet',
    ].sort());
    expect(storage.getItem('zerosats.networkFingerprint.signet')).toBe(networkFingerprint('signet'));
  });

  it('keeps entries written under the current fingerprint', () => {
    const storage = filled();
    dropStaleNetworkCaches('signet', storage);
    const key = cacheKeys('signet')[0];
    storage.setItem(key, 'new chain data');
    expect(dropStaleNetworkCaches('signet', storage)).toBe(0);
    expect(storage.getItem(key)).toBe('new chain data');
  });

  it('drops the entries again when the recorded fingerprint belongs to other parameters (a reset)', () => {
    const storage = filled();
    storage.setItem('zerosats.networkFingerprint.signet', 'signet:329281:deadbeef');
    expect(dropStaleNetworkCaches('signet', storage)).toBe(cacheKeys('signet').length);
    expect(storage.getItem('zerosats.networkFingerprint.signet')).toBe(networkFingerprint('signet'));
  });

  it('does nothing when the browser blocks site data', () => {
    expect(dropStaleNetworkCaches('signet', undefined)).toBe(0);
    const blocked = {
      length: 0, key: () => null, getItem: () => { throw new DOMException('denied', 'SecurityError'); },
      setItem: () => undefined, removeItem: () => undefined,
    };
    expect(dropStaleNetworkCaches('signet', blocked)).toBe(0);
  });
});
