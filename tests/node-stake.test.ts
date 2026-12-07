import { describe, expect, it, vi } from 'vitest';
import { defaultStakePayoutAddress, stakePayoutScriptHex } from '../src/wallet/stake-address';
import { selectStakeNotes } from '../src/wallet/stake-planning';
import { minimumStakeForRuleVersion } from '../src/node/minimum-stake';
import { parseStakeAmountAtomic, stakeAmountError } from '../src/wallet/stake-amount';

const REGTEST_PAYOUT = 'bcrt1pnc76necrfu5jjv786mmf60aj6ydxspr8tls8kdy0uue4naup3dsqrm5ccz';

describe('nodes-mode STAKE', () => {
  it('converts the chosen payout address and rejects an address from another network', () => {
    expect(stakePayoutScriptHex(REGTEST_PAYOUT, 'regtest')).toBe(
      '51209e3da9e7034f292933c7d6f69d3fb2d11a6804675fe07b348fe73359f7818b60',
    );
    expect(() => stakePayoutScriptHex(REGTEST_PAYOUT, 'signet'))
      .toThrowError(expect.objectContaining({ code: 'STAKE_PAYOUT_ADDRESS_INVALID' }));
  });

  it('defaults payout to the connected Bitcoin wallet address', () => {
    expect(defaultStakePayoutAddress('bcrt1pconnectedwallet')).toBe('bcrt1pconnectedwallet');
    expect(defaultStakePayoutAddress(undefined)).toBe('');
  });

  it('asks validator selectNotes for exactly the network minimum and preserves merge steps', () => {
    const plan = { step: 'MERGE', stepsAfterThis: 1, inputs: [{ commitment: 'note-a' }] };
    const selectNotes = vi.fn(() => plan);
    const browser = { selectNotes } as never;
    const notes = [{ commitment: 'note-a', spent: false }] as never;

    expect(minimumStakeForRuleVersion('signet', 1)).toBe(100_000_000_000n);
    expect(minimumStakeForRuleVersion('mainnet', 1)).toBe(10_000_000_000_000n);
    expect(minimumStakeForRuleVersion('regtest', 1)).toBe(10_000_000_000_000n);
    expect(selectStakeNotes(browser, notes, 100_000_000_000n)).toEqual(plan);
    expect(selectNotes).toHaveBeenCalledWith({ notes, amountAtomic: 100_000_000_000n });
  });

  it('selects the user-entered stake amount on signet', () => {
    const plan = { step: 'SPEND', stepsAfterThis: 0, inputs: [] };
    const selectNotes = vi.fn(() => plan);
    const browser = { selectNotes } as never;
    const notes = [] as never;
    expect(selectStakeNotes(browser, notes, 150_000_000_000n)).toEqual(plan);
    expect(selectNotes).toHaveBeenCalledWith({ notes, amountAtomic: 150_000_000_000n });
  });

  it('parses decimal ZSAT with BigInt and rejects malformed input', () => {
    expect(parseStakeAmountAtomic('1000')).toBe(100_000_000_000n);
    expect(parseStakeAmountAtomic('999.5')).toBe(99_950_000_000n);
    expect(parseStakeAmountAtomic('1.000000001')).toBeNull();
    expect(parseStakeAmountAtomic('1e3')).toBeNull();
    expect(parseStakeAmountAtomic('-1')).toBeNull();
  });

  it('blocks amounts below the signet minimum and above the available balance', () => {
    expect(stakeAmountError('999.5', 200_000_000_000n, 100_000_000_000n)).toBe('belowMinimum');
    expect(stakeAmountError('1000', 200_000_000_000n, 100_000_000_000n)).toBeNull();
    expect(stakeAmountError('2000', 199_999_999_999n, 100_000_000_000n)).toBe('exceedsBalance');
    expect(stakeAmountError('2000', 200_000_000_000n, 100_000_000_000n)).toBeNull();
    expect(stakeAmountError('1000', undefined, 100_000_000_000n)).toBe('balanceUnavailable');
    expect(stakeAmountError('bad', 200_000_000_000n, 100_000_000_000n)).toBe('invalid');
  });
});
