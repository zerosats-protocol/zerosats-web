import { describe, expect, it } from 'vitest';
import { ATOMIC_PER_ZSAT, REFERRAL_REWARD_ATOMIC_PER_SHARE, REFERRER_FEE_BPS } from 'zerosats-validator/consensus/params';
import { loadLocale, translateMessage } from '../src/i18n';
import { getReferralRewardText } from '../src/mint/referral-reward-display';
import { formatBurnPercent } from '../src/market/price-view';

describe('referral rules copy', () => {
  it('states the mint reward and the market share from the validator constants', async () => {
    await loadLocale('zh-CN');
    const values = {
      mintReward: getReferralRewardText(),
      buyPercent: formatBurnPercent(Number(REFERRER_FEE_BPS)),
    };
    const rewardZsat = REFERRAL_REWARD_ATOMIC_PER_SHARE / ATOMIC_PER_ZSAT;
    const mintReward = rewardZsat.toLocaleString('en');
    expect(values).toEqual({ mintReward, buyPercent: String(Number(REFERRER_FEE_BPS) / 100) });
    expect(translateMessage('zh-CN', 'referral.neutralRules', values))
      .toBe(`别人用你的引荐码铸造时，每份你得到 ${mintReward} ZSAT；在市场买入时，你得到成交价的 ${values.buyPercent}%，`
        + '这部分从卖家的所得中扣除，不额外增发。每个地址只能绑定一个引荐人，也不能引荐自己。');
  });
});
