import { afterEach, describe, expect, it } from 'vitest';
import { getMessage, loadLocale } from '../src/i18n';
import { setWalletConnected, setWalletSession } from '../src/wallet/wallet-connection-state';
import {
  nextPayoutAddress, nodePublicKeyErrorVisible, showUnstakeCard, stakeAmountHelp,
  subscribePayoutAddress, unstakeReturnOutputs,
} from '../src/pages/node-page-form';
import { normalizeNodePublicKey } from '../src/wallet/stake-node-public-key';

const t = (key: string, values?: Record<string, string | number>) => {
  const message = getMessage('zh-CN', key);
  return message.replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? ''));
};

afterEach(() => setWalletConnected(false));

describe('node stake form presentation', () => {
  it('fills a payout address when the wallet connects after the page subscribes', () => {
    let payoutAddress = '';
    let edited = false;
    const unsubscribe = subscribePayoutAddress((connected) => {
      payoutAddress = nextPayoutAddress(payoutAddress, connected, edited);
    });
    setWalletSession({ kind: 'regtest', bitcoinAddress: 'bcrt1pconnectedwallet' });
    expect(payoutAddress).toBe('bcrt1pconnectedwallet');
    payoutAddress = 'bcrt1pcustompayout';
    edited = true;
    setWalletSession({ kind: 'regtest', bitcoinAddress: 'bcrt1pnewwallet' });
    expect(payoutAddress).toBe('bcrt1pcustompayout');
    unsubscribe();
  });

  it('shows the unstake card only for an owned stake', () => {
    expect(showUnstakeCard(null)).toBe(false);
    expect(showUnstakeCard({
      stakeTxid: 'ab'.repeat(32), nodeSignPk: 'cd'.repeat(32), stakeAtomic: '10000000000000',
      unstakeRequestedHeight: null, unlockHeight: null,
    })).toBe(true);
  });

  it('shows in the UNSTAKE confirmation the ZSAT the agreed stake record returns', () => {
    const stake = { stakeTxid: 'ab'.repeat(32), nodeSignPk: 'cd'.repeat(32), stakeAtomic: '10000000000000',
      unstakeRequestedHeight: null, unlockHeight: null };
    const t = (key: string) => key;
    expect(unstakeReturnOutputs(stake, t)).toEqual([{ destination: 'node.unstakeReturned', destinationKind: 'label',
      amount: 10_000_000_000_000n, unit: 'ZSAT', purpose: 'node.unstakeReturned' }]);
    expect(unstakeReturnOutputs({ ...stake, stakeAtomic: null }, t)).toEqual([]);
  });

  it('shows the invalid public key message only after nonempty invalid input', async () => {
    await loadLocale('zh-CN');
    const invalidKey = 'abc';
    expect(() => normalizeNodePublicKey(invalidKey)).toThrow();
    expect(nodePublicKeyErrorVisible('', 'errors.stakeNodePublicKeyInvalid')).toBe(false);
    expect(nodePublicKeyErrorVisible(invalidKey, 'errors.stakeNodePublicKeyInvalid')).toBe(true);
    expect(nodePublicKeyErrorVisible('ab'.repeat(32), null)).toBe(false);
    expect(t('errors.stakeNodePublicKeyInvalid')).toBe('请输入 64 位十六进制节点公钥。');
  });

  it('shows the exact minimum and available balance or loading copy', async () => {
    await loadLocale('zh-CN');
    expect(stakeAmountHelp('100,000', '200,000', t))
      .toBe('最低 100,000 ZSAT · 可用 200,000 ZSAT');
    expect(stakeAmountHelp('100,000', null, t))
      .toBe('最低 100,000 ZSAT · 可用余额读取中');
  });
});
