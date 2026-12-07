import { useEffect, useState } from 'preact/hooks';
import { isNodeDataSource } from '../api/node-data-source';
import { mockStatusView } from '../api/mock-status-view';
import { getActiveDerivedWallet } from '../wallet/key-derivation';
import { getNodeWallet } from '../wallet/node-wallet';
import { nodeTxBackend } from '../wallet/node-tx-backend';
import {
  findOwnStakeByTxid, findOwnStakes, stakesStillHeld, stakeToManage, type OwnStake,
} from '../wallet/own-stakes';

type StakeRecord = Record<string, unknown>;

async function readStakes(): Promise<StakeRecord[]> {
  const statusView = isNodeDataSource ? await (await nodeTxBackend()).statusView() : mockStatusView;
  return (statusView.nodes as { stakes?: StakeRecord[] } | undefined)?.stakes ?? [];
}

function ownStakesOf(stakes: StakeRecord[]): Promise<OwnStake[]> {
  if (isNodeDataSource) {
    return findOwnStakes(stakes, getActiveDerivedWallet()?.seed, getActiveDerivedWallet()?.ownerPk);
  }
  return Promise.resolve(stakes.map((stake) => ({
    stakeTxid: String(stake.stakeTxid), nodeSignPk: String(stake.nodeSignPk),
    stakeAtomic: typeof stake.stakeAtomic === 'string' ? stake.stakeAtomic : null,
    unstakeRequestedHeight: Number(stake.unstakeRequestedHeight), unlockHeight: Number(stake.unlockHeight),
  })));
}

// The total ZSAT of the given stakes, or null when a record does not state its amount.
function totalAtomic(stakes: StakeRecord[], held: readonly OwnStake[]): string | null {
  const heldTxids = new Set(held.map((stake) => stake.stakeTxid));
  const amounts = stakes.filter((stake) => heldTxids.has(String(stake.stakeTxid))).map((stake) => stake.stakeAtomic);
  const known = amounts.length === held.length && amounts.every((amount) => typeof amount === 'string'
    && /^\d+$/.test(amount));
  return known ? amounts.reduce<bigint>((total, amount) => total + BigInt(amount as string), 0n).toString() : null;
}

// The node page's own stakes (B3, Fable review 2026-11-25): the one it manages, and the count and ZSAT of those still
// held. findByTxid finds a stake the regular scan cannot reach (B4); found, it is part of every later read.
export function useOwnStakes(input: { dataVersion: number; height: number; walletAddress: string }) {
  const [owned, setOwned] = useState<{ stakes: StakeRecord[]; own: OwnStake[] } | null>(null);
  const [lookups, setLookups] = useState(0);
  // The stake last found by its txid: the page acts on it (N5).
  const [foundTxid, setFoundTxid] = useState<string | undefined>(undefined);
  useEffect(() => {
    let active = true;
    if (isNodeDataSource && !getNodeWallet()?.account) {
      setOwned(null);
      return;
    }
    void readStakes().then(async (stakes) => {
      const own = await ownStakesOf(stakes);
      if (active) setOwned({ stakes, own });
    }).catch((error: unknown) => {
      console.warn('Unable to read active stake for unstaking.', error);
    });
    return () => {
      active = false;
    };
  }, [input.dataVersion, input.height, input.walletAddress, lookups]);
  const held = owned ? stakesStillHeld(owned.own, input.height) : [];
  const findByTxid = async (stakeTxid: string): Promise<boolean> => {
    const wallet = getActiveDerivedWallet();
    if (!wallet) return false;
    const found = await findOwnStakeByTxid(await readStakes(), stakeTxid, wallet.seed, wallet.ownerPk);
    if (found) {
      setFoundTxid(found.stakeTxid);
      setLookups((count) => count + 1);
    }
    return found !== null;
  };
  return {
    activeStake: owned ? stakeToManage(owned.own, input.height, foundTxid) : null,
    ownStakeCount: held.length,
    ownStakeAtomic: owned ? totalAtomic(owned.stakes, held) : null,
    findByTxid,
  };
}
