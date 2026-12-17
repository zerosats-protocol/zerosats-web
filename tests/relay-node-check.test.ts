import { describe, expect, it } from 'vitest';
import { validNodePayoutScripts } from 'zerosats-validator/wallet-browser';
import { checkRelayNodePayout, type ValidNodePayoutScripts } from '../src/wallet/relay-node-check';

const honest = `5120${'11'.repeat(32)}`;
const deviant = `5120${'22'.repeat(32)}`;
const stranger = `5120${'33'.repeat(32)}`;
const stake = (stakeTxid: string, nodePayoutScriptHex: string) => ({
  stakeTxid, nodePayoutScriptHex, stakedAtHeight: 10, unstakeCompleted: false, unstakeRequestedHeight: null,
});
// A raw status view as nodes send it: stakes and digests as lists; deviant and upgrade fields present.
const checkedView = {
  height: 100,
  nodes: {
    stakes: [stake('aa'.repeat(32), honest), stake('bb'.repeat(32), deviant)],
    digests: [{ stakeTxid: 'aa'.repeat(32), height: 90 }, { stakeTxid: 'bb'.repeat(32), height: 90 }],
    deviantStakeTxids: ['bb'.repeat(32)],
    upgradeRequired: null,
  },
};
const { deviantStakeTxids: _deviant, upgradeRequired: _upgrade, ...olderNodes } = checkedView.nodes;
const olderView = { height: 100, nodes: olderNodes };
const valid = validNodePayoutScripts as unknown as ValidNodePayoutScripts;

describe('relay node payout check (H1)', () => {
  it('accepts a relay node whose payout script belongs to a valid staked node', () => {
    expect(checkRelayNodePayout({
      validNodePayoutScripts: valid, rawStatusView: checkedView, nodePayoutScriptHex: honest, network: 'mainnet',
    })).toEqual({ checked: true });
  });

  it('refuses a deviant node and a script no staked node uses, on every network', () => {
    for (const script of [deviant, stranger]) {
      for (const network of ['signet', 'mainnet'] as const) {
        expect(() => checkRelayNodePayout({
          validNodePayoutScripts: valid, rawStatusView: checkedView, nodePayoutScriptHex: script, network,
        })).toThrow(expect.objectContaining({ code: 'RELAY_NODE_NOT_VALID' }));
      }
    }
  });

  it('warns on signet but refuses on mainnet and its rehearsal when the status view cannot show deviant or outdated nodes', () => {
    expect(checkRelayNodePayout({
      validNodePayoutScripts: valid, rawStatusView: olderView, nodePayoutScriptHex: honest, network: 'signet',
    })).toEqual({ checked: false });
    for (const network of ['mainnet', 'rehearsal'] as const) {
      expect(() => checkRelayNodePayout({
        validNodePayoutScripts: valid, rawStatusView: olderView, nodePayoutScriptHex: honest, network,
      })).toThrow(expect.objectContaining({ code: 'RELAY_NODE_UNCHECKED' }));
    }
  });

  it('names why a staked node is not valid yet: no mined DIGEST, or a DIGEST older than the interval', () => {
    const fresh = `5120${'44'.repeat(32)}`;
    const view = (digests: Array<{ stakeTxid: string; height: number }>) => ({
      height: 1000,
      nodes: { ...checkedView.nodes, stakes: [stake('cc'.repeat(32), fresh)], digests, deviantStakeTxids: [] },
    });
    const reject = (digests: Array<{ stakeTxid: string; height: number }>) => {
      try {
        checkRelayNodePayout({
          validNodePayoutScripts: valid, rawStatusView: view(digests), nodePayoutScriptHex: fresh, network: 'regtest',
        });
      } catch (error) {
        return (error as { code: string }).code;
      }
      return null;
    };
    expect(reject([])).toBe('RELAY_NODE_NO_DIGEST');
    // The node must be valid at the next block (1001), so a DIGEST 143 blocks behind the view (857) still counts and
    // one 144 blocks behind (856) does not.
    expect(reject([{ stakeTxid: 'cc'.repeat(32), height: 856 }])).toBe('RELAY_NODE_DIGEST_STALE');
    expect(reject([{ stakeTxid: 'cc'.repeat(32), height: 857 }])).toBeNull();
  });
});
