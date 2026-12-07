import { describe, expect, it } from 'vitest';
import { getNoReferrerPayoutAvailability } from '../src/market/no-referrer-payout';
import { NETWORK_MARKET_PARAMETERS } from 'zerosats-validator/consensus/params';
import { scriptHexToBitcoinAddress } from 'zerosats-validator/consensus';

describe('no-referrer protocol payout configuration', () => {
  it('returns the validator regtest payout script', () => {
    expect(getNoReferrerPayoutAvailability('regtest')).toEqual({
      available: true,
      scriptHex: '51209e3da9e7034f292933c7d6f69d3fb2d11a6804675fe07b348fe73359f7818b60',
      address: 'bcrt1pnc76necrfu5jjv786mmf60aj6ydxspr8tls8kdy0uue4naup3dsqrm5ccz',
    });
  });

  it('returns the built-in signet payout destination', () => {
    const signet = NETWORK_MARKET_PARAMETERS.signet;
    expect(getNoReferrerPayoutAvailability('signet')).toEqual({
      available: true,
      scriptHex: signet.noReferrerPayoutScriptHex,
      address: signet.noReferrerPayoutAddress,
    });
    // The address is the script's own Taproot address, so the two validator fields agree.
    expect(scriptHexToBitcoinAddress(signet.noReferrerPayoutScriptHex, 'signet')).toBe(signet.noReferrerPayoutAddress);
  });

  it('blocks buying when a network payout script is empty', () => {
    expect(getNoReferrerPayoutAvailability('mainnet')).toEqual({
      available: false,
      reasonCode: 'PROTOCOL_PAYOUT_SCRIPT_NOT_CONFIGURED',
    });
  });
});
