export type NodeDigestState = 'disabled' | 'unavailable' | 'no_stake' | 'waiting' | 'ready' | 'sending'
  | 'pending' | 'replacing' | 'fee_capped' | 'recovering' | 'error';

export interface NodeDigestStatusView {
  state: NodeDigestState;
  lastError: string | null;
  lastAttemptHeight: number | null;
  lastAcceptedHeight: number | null;
  pendingTxid: string | null;
  stakeTxid: string | null;
}
