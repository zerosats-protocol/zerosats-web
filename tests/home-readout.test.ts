import { describe, expect, it, vi } from 'vitest';
import type { ApiNetworkStatus, ZsatApi } from '../src/api/types';
import { translateMessage } from '../src/i18n';
import { NodeApiError } from '../src/api/node-client-errors';
import {
  agreementAfterCheck, agreementText, homeReadoutItems, pendingUpgrade, readStatus, type HomeReadoutInput,
} from '../src/pages/home/home-readout';
import type { Translator } from '../src/pages/page-types';

const t: Translator = (key, values = {}) => translateMessage('en', key, values);
const base: HomeReadoutInput = {
  height: 334_581, agreement: { checked: 2, total: 2 }, waitingNodeCount: null, stakedNodeCount: null,
  priceSatsPerZsat: 16,
  upgrade: { lockedUpgrade: { V: 3, H: 334_966 } }, locale: 'en', t,
};
const rows = (input: Partial<HomeReadoutInput>) => homeReadoutItems({ ...base, ...input })
  .map((item) => [item.label, item.value, item.unit, item.tone]);

describe('the readout above the home title', () => {
  it('shows block, node agreement, reference price and the height of the locked rule upgrade', () => {
    expect(rows({})).toEqual([
      ['Block', '334,581', undefined, undefined],
      ['Nodes', '2 / 2 agree', undefined, 'ok'],
      ['Reference price', '16', 'sats/ZSAT', undefined],
      ['Rules v3 at', '334,966', undefined, undefined],
    ]);
  });

  it('shows a node that was not compared (slow, offline, excluded) neutrally, and warns only on a disagreement', () => {
    expect(rows({ agreement: { checked: 1, total: 2 } })[1]).toEqual(['Nodes', '1 / 2 checked', undefined, undefined]);
    expect(rows({ agreement: 'disagree' })[1]).toEqual(['Nodes', 'disagree', undefined, 'warn']);
    expect(rows({ agreement: null }).map((row) => row[0])).toEqual(['Block', 'Reference price', 'Rules v3 at']);
  });

  it('leaves out the price when it is not known, never showing a zero', () => {
    expect(rows({ priceSatsPerZsat: null }).map((row) => row[0])).toEqual(['Block', 'Nodes', 'Rules v3 at']);
  });

  it('shows the upgrade until the block before it, and nothing once the next block runs the new rules', () => {
    expect(pendingUpgrade(base.upgrade, 334_964)).toEqual({ V: 3, H: 334_966 });
    expect(pendingUpgrade(base.upgrade, 334_965)).toBeNull();
    expect(pendingUpgrade(base.upgrade, 334_970)).toBeNull();
    expect(rows({ height: 334_965 }).map((row) => row[0])).toEqual(['Block', 'Nodes', 'Reference price']);
    expect(pendingUpgrade({ lockedUpgrade: null }, 334_000)).toBeNull();
    expect(pendingUpgrade(undefined, 334_000)).toBeNull();
  });

  it('shows the staked node count before the market opens', () => {
    expect(rows({ stakedNodeCount: 3, priceSatsPerZsat: null }).map((row) => row.slice(0, 2))).toEqual([
      ['Block', '334,581'], ['Nodes', '2 / 2 agree'], ['Staked nodes', '3'], ['Rules v3 at', '334,966'],
    ]);
    expect(rows({ waitingNodeCount: 2, agreement: null }).map((row) => row.slice(0, 2))[1]).toEqual(['Nodes', '2']);
  });
});

describe('what a display check leaves in the readout', () => {
  it('reads a slow node that was not waited for as "1 / 2 checked", in a neutral tone', () => {
    const agreement = agreementAfterCheck({ compared: 1, configuredCount: 2 }, [{ code: 'NODE_SLOW' }]);
    expect(agreement).toEqual({ checked: 1, total: 2 });
    expect(rows({ agreement })[1]).toEqual(['Nodes', '1 / 2 checked', undefined, undefined]);
  });

  it('reads every node compared as "2 / 2 agree"', () => {
    expect(agreementAfterCheck({ compared: 2, configuredCount: 2 }, [])).toEqual({ checked: 2, total: 2 });
  });

  it('warns only on a real disagreement', () => {
    expect(agreementAfterCheck({ compared: 1, configuredCount: 2 }, [{ code: 'DIGEST_MISMATCH' }])).toBe('disagree');
    expect(agreementAfterCheck({ error: new NodeApiError('NODE_DISAGREEMENT', 'split') }, [])).toBe('disagree');
    expect(agreementAfterCheck({ error: new NodeApiError('OFFLINE', 'gone') }, [{ code: 'NODE_OFFLINE' }])).toBeNull();
  });
});

describe('the network status read of the home page', () => {
  it('shares one read per data version, and reads again after a failure', async () => {
    const status = { marketPriceSatsPerZsat: 16 } as ApiNetworkStatus;
    const getNetworkStatus = vi.fn<() => Promise<ApiNetworkStatus>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(status);
    const api = { getNetworkStatus } as unknown as ZsatApi;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await readStatus(api, 1)).toBeNull();
    expect(await readStatus(api, 1)).toBe(status);
    expect(await readStatus(api, 1)).toBe(status);
    expect(getNetworkStatus).toHaveBeenCalledTimes(2);
  });
});

describe('the node agreement of a single node', () => {
  it('is shown as checked, not as agreeing', () => {
    expect(agreementText({ checked: 1, total: 1 }, 'en', t)).toEqual({ value: '1 / 1 checked' });
  });
});
