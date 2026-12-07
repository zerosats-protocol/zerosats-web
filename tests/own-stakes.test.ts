import { beforeEach, describe, expect, it, vi } from 'vitest';

// isOwnStake's derivation is the validator's (its own tests); here: which stakes the wallet keeps, what it returns,
// and which refund-key windows the gap-limit scan asks about. The double owns 'mine' at any index, and 'mine@N' at
// refund key index N; like the validator it checks firstRefundKeyIndex…max(lastRefundKeyIndex, first + 19).
const doubles = vi.hoisted(() => ({
  windows: [] as Array<[number, number]>,
  usedViewKeyIndexes: [] as number[],
  stored: new Map<string, string>(),
}));

vi.mock('../src/wallet/wallet-browser-loader', async () => ({
  loadWalletBrowser: async () => ({
    // The window the scan steps by: the validator's own constant, exported from 4c4694322.
    MAX_REFUND_KEY_SCAN_RANGE: (await import('zerosats-validator/wallet-browser')).MAX_REFUND_KEY_SCAN_RANGE,
    isOwnStake: async (
      stake: { unstakeRefundPk?: string },
      keys: { seedHex: string; firstRefundKeyIndex?: number; lastRefundKeyIndex?: number },
    ) => {
      const first = keys.firstRefundKeyIndex ?? 1;
      const last = Math.max(keys.lastRefundKeyIndex ?? 0, first + 19);
      doubles.windows.push([first, last]);
      if (keys.seedHex !== 'seed') return false;
      if (stake.unstakeRefundPk === 'mine') return true;
      const index = Number(/^mine@([0-9]+)$/.exec(stake.unstakeRefundPk ?? '')?.[1] ?? NaN);
      return index >= first && index <= last;
    },
  }),
}));
vi.mock('../src/wallet/view-key-indexes', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/wallet/view-key-indexes')>(),
  getUsedViewKeyIndexes: async () => [...doubles.usedViewKeyIndexes],
}));
vi.mock('../src/node/network', () => ({ ACTIVE_NETWORK: 'regtest' }));

const {
  findOwnStakeByTxid, findOwnStakes, stakesStillHeld, stakeToManage, unstakeStatus, MAX_MANUAL_REFUND_KEY_SCAN_INDEX,
  MAX_REFUND_KEY_SCAN_INDEX,
} = await import('../src/wallet/own-stakes');
const { walletStorageKey } = await import('../src/wallet/view-key-indexes');
const OWNER_PK = '12345';

beforeEach(() => {
  doubles.windows.length = 0;
  doubles.usedViewKeyIndexes = [];
  doubles.stored.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => doubles.stored.get(key) ?? null,
    setItem: (key: string, value: string) => { doubles.stored.set(key, value); },
  });
});

const NODE_KEY = 'ab'.repeat(32);

describe('findOwnStakes', () => {
  it('keeps the stakes isOwnStake recognizes for this seed', async () => {
    const stakes = [
      { stakeTxid: 'a'.repeat(64), nodeSignPk: NODE_KEY, unstakeRefundPk: 'mine' },
      { stakeTxid: 'b'.repeat(64), nodeSignPk: NODE_KEY, unstakeRefundPk: 'theirs' },
    ];
    expect(await findOwnStakes(stakes, 'seed')).toEqual([{
      stakeTxid: 'a'.repeat(64),
      nodeSignPk: NODE_KEY,
      stakeAtomic: null,
      unstakeRequestedHeight: null,
      unlockHeight: null,
    }]);
  });

  it('returns nothing without a seed or for records missing their txid or node key', async () => {
    const own = { stakeTxid: 'a'.repeat(64), nodeSignPk: NODE_KEY, unstakeRefundPk: 'mine' };
    expect(await findOwnStakes([own], undefined)).toEqual([]);
    expect(await findOwnStakes([{ nodeSignPk: NODE_KEY, unstakeRefundPk: 'mine' },
      { stakeTxid: 'd'.repeat(64), unstakeRefundPk: 'mine' }], 'seed')).toEqual([]);
  });

  it('selects the unstake form, pending status, and returned status from concrete heights', async () => {
    const [notRequested] = await findOwnStakes([{
      stakeTxid: 'a'.repeat(64), nodeSignPk: NODE_KEY, unstakeRefundPk: 'mine',
    }], 'seed');
    expect(unstakeStatus(notRequested, 500)).toBeNull();

    const [requested] = await findOwnStakes([{
      stakeTxid: 'b'.repeat(64), nodeSignPk: NODE_KEY, unstakeRefundPk: 'mine',
      unstakeRequestedHeight: 510, unlockHeight: 522,
    }], 'seed');
    expect(unstakeStatus(requested, 521)).toEqual({ message: 'node.unstaking', height: 522 });
    expect(unstakeStatus(requested, 522)).toEqual({ message: 'node.unstaked' });
  });
});

describe('findOwnStakes refund-key gap scan', () => {
  const stakeAt = (index: number, txidCharacter = 'c') => ({
    stakeTxid: txidCharacter.repeat(64), nodeSignPk: NODE_KEY, unstakeRefundPk: `mine@${index}`,
  });
  const windowsAsked = () => [...new Set(doubles.windows.map(([first, last]) => `${first}-${last}`))];

  it('finds a stake at refund index 35 when the wallet has used view-key indexes up to 30', async () => {
    doubles.usedViewKeyIndexes = [1, 2, 30];

    const found = await findOwnStakes([stakeAt(35)], 'seed', OWNER_PK);

    expect(found.map((stake) => stake.stakeTxid)).toEqual(['c'.repeat(64)]);
    expect(windowsAsked()).toEqual(['1-20', '21-40']);
  });

  it('finds a stake at index 35 past another own stake in the first window, then stops after the gap', async () => {
    const stakes = [stakeAt(12, 'a'), stakeAt(35, 'b'), { ...stakeAt(0, 'd'), unstakeRefundPk: 'theirs' }];

    const found = await findOwnStakes(stakes, 'seed', OWNER_PK);

    expect(found.map((stake) => stake.stakeTxid)).toEqual(['a'.repeat(64), 'b'.repeat(64)]);
    expect(windowsAsked()).toEqual(['1-20', '21-40', '41-60']);
  });

  it('stops a fresh wallet after one window of twenty unused indexes', async () => {
    const found = await findOwnStakes([stakeAt(35), { ...stakeAt(0, 'd'), unstakeRefundPk: 'theirs' }],
      'seed', OWNER_PK);

    expect(found).toEqual([]);
    expect(windowsAsked()).toEqual(['1-20']);
    expect(doubles.windows).toHaveLength(2);
    expect(doubles.stored.size).toBe(0);
  });

  it('remembers how far it found a stake and reaches it again from that hint alone', async () => {
    doubles.usedViewKeyIndexes = [30];
    await findOwnStakes([stakeAt(35)], 'seed', OWNER_PK);
    expect([...doubles.stored.values()]).toEqual(['40']);

    doubles.usedViewKeyIndexes = [];
    doubles.windows.length = 0;
    const found = await findOwnStakes([stakeAt(35)], 'seed', OWNER_PK);

    expect(found.map((stake) => stake.stakeTxid)).toEqual(['c'.repeat(64)]);
    expect(windowsAsked()).toEqual(['1-20', '21-40']);
  });

  it('does not let the hint decide ownership: a stake that is not the wallet\'s stays out', async () => {
    doubles.usedViewKeyIndexes = [30];
    await findOwnStakes([stakeAt(35)], 'seed', OWNER_PK);

    expect(await findOwnStakes([stakeAt(35)], 'other-seed', OWNER_PK)).toEqual([]);
  });

  it('keeps the scan within the bound when the local records claim a huge index', async () => {
    doubles.usedViewKeyIndexes = [0xffffffff];

    expect(await findOwnStakes([stakeAt(5_000)], 'seed', OWNER_PK)).toEqual([]);
    expect(doubles.windows.at(-1)).toEqual([MAX_REFUND_KEY_SCAN_INDEX - 19, MAX_REFUND_KEY_SCAN_INDEX]);
    expect(doubles.windows).toHaveLength(MAX_REFUND_KEY_SCAN_INDEX / 20);
  });

  it('reads a stored hint only as a whole index within the bound', async () => {
    const hintKey = await walletStorageKey('zsat:stake-refund-scan-hint', 'regtest', { ownerPk: OWNER_PK });
    doubles.stored.set(hintKey, String(MAX_REFUND_KEY_SCAN_INDEX));
    await findOwnStakes([stakeAt(5_000)], 'seed', OWNER_PK);
    expect(doubles.windows).toHaveLength(MAX_REFUND_KEY_SCAN_INDEX / 20);

    for (const value of [String(MAX_REFUND_KEY_SCAN_INDEX + 1), '-40', '40.5', '040', 'forty']) {
      doubles.stored.set(hintKey, value);
      doubles.windows.length = 0;
      await findOwnStakes([stakeAt(35)], 'seed', OWNER_PK);
      expect(windowsAsked()).toEqual(['1-20']);
    }
  });
});

// Fable review 2026-11-25, B3, B4 and B5.
describe('the stake the node page acts on, and stakes the scan cannot reach', () => {
  const stakeAt = (index: number, txidCharacter = 'c') => ({
    stakeTxid: txidCharacter.repeat(64), nodeSignPk: NODE_KEY, unstakeRefundPk: `mine@${index}`,
  });
  const own = (txidCharacter: string, unstakeRequestedHeight: number | null, unlockHeight: number | null = null) => ({
    stakeTxid: txidCharacter.repeat(64), nodeSignPk: NODE_KEY, stakeAtomic: null, unstakeRequestedHeight,
    unlockHeight,
  });

  it('B3: manages the first stake no unstake was requested for, and counts only stakes still held', () => {
    const unstaked = own('a', 100, 200);
    const fresh = own('b', null);
    expect(stakeToManage([unstaked, fresh], 300)).toBe(fresh);
    // Every stake asked to unstake: the one still unlocking shows its status; when all are done, the first.
    const unlocking = own('c', 250, 400);
    expect(stakeToManage([unstaked, unlocking], 300)).toBe(unlocking);
    expect(stakeToManage([unstaked], 300)).toBe(unstaked);
    expect(stakeToManage([], 300)).toBeNull();
    expect(stakesStillHeld([unstaked, unlocking, fresh], 300)).toEqual([unlocking, fresh]);
    // N5: a stake found by its txid is the one managed, while it is among the wallet's own.
    expect(stakeToManage([fresh, unlocking], 300, unlocking.stakeTxid)).toBe(unlocking);
    expect(stakeToManage([fresh], 300, 'f'.repeat(64))).toBe(fresh);
  });

  it('B5: takes a stake only with a 64-character lowercase hex txid and node key', async () => {
    const valid = stakeAt(5);
    const bad = [{ ...valid, stakeTxid: 'C'.repeat(64) }, { ...valid, stakeTxid: `${'c'.repeat(63)}; rm -rf ~` },
      { ...valid, nodeSignPk: 'ab'.repeat(33) }, { ...valid, nodeSignPk: 'xy'.repeat(32) }];
    expect(await findOwnStakes(bad, 'seed')).toEqual([]);
    expect(await findOwnStakes([valid], 'seed')).toHaveLength(1);
  });

  it('B4: the scan reaches index 1,000 but not 1,001, which only the txid search finds, and remembers', async () => {
    doubles.usedViewKeyIndexes = [MAX_REFUND_KEY_SCAN_INDEX];
    expect(await findOwnStakes([stakeAt(1_000)], 'seed', OWNER_PK)).toHaveLength(1);
    expect(await findOwnStakes([stakeAt(1_001)], 'seed', OWNER_PK)).toEqual([]);
    expect(await findOwnStakeByTxid([stakeAt(1_001)], 'C'.repeat(64), 'seed', OWNER_PK))
      .toMatchObject({ stakeTxid: 'c'.repeat(64) });
    doubles.windows.length = 0;
    doubles.usedViewKeyIndexes = [];
    // Found once, the next scans check its window directly.
    expect(await findOwnStakes([stakeAt(1_001)], 'seed', OWNER_PK)).toHaveLength(1);
    expect(doubles.windows.at(-1)).toEqual([1_001, 1_020]);
  });

  it('B4: the txid search stops at its own bound, and finds nothing for another wallet or an unknown txid',
    async () => {
      expect(await findOwnStakeByTxid([stakeAt(MAX_MANUAL_REFUND_KEY_SCAN_INDEX)], 'c'.repeat(64), 'seed', OWNER_PK))
        .not.toBeNull();
      expect(await findOwnStakeByTxid([stakeAt(MAX_MANUAL_REFUND_KEY_SCAN_INDEX + 1)], 'c'.repeat(64), 'seed',
        OWNER_PK)).toBeNull();
      expect(await findOwnStakeByTxid([stakeAt(1_500)], 'c'.repeat(64), 'other seed', OWNER_PK)).toBeNull();
      expect(await findOwnStakeByTxid([stakeAt(1_500)], 'd'.repeat(64), 'seed', OWNER_PK)).toBeNull();
    });

  it('the gap edge: a stake 20 indexes past the last used one is found, 21 past is not', async () => {
    doubles.usedViewKeyIndexes = [40];
    expect(await findOwnStakes([stakeAt(60)], 'seed', OWNER_PK)).toHaveLength(1);
    doubles.stored.clear();
    expect(await findOwnStakes([stakeAt(61)], 'seed', OWNER_PK)).toEqual([]);
  });
});

describe('the txid search and the page (N4)', () => {
  it('lets the page run between batches of windows instead of holding it for the whole search', async () => {
    const stake = { stakeTxid: 'e'.repeat(64), nodeSignPk: NODE_KEY, unstakeRefundPk: 'mine@1500' };
    let pageRan = false;
    setTimeout(() => {
      pageRan = true;
    }, 0);
    let pageRanBeforeAnswer = false;
    await findOwnStakeByTxid([stake], 'e'.repeat(64), 'seed', OWNER_PK).then(() => {
      pageRanBeforeAnswer = pageRan;
    });
    expect(pageRanBeforeAnswer).toBe(true);
  });
});
