import { startPresignDelivery } from './anchor-presign-delivery';
import { rememberPresigns } from './anchor-presigns';

type Identity = { ownerPk: string };
type Presign = { lotIndex: number; psbt: string };

export async function startListPresignsAfterBroadcast(options: {
  network: Parameters<typeof rememberPresigns>[0];
  identity: Identity;
  revealTxid: string;
  presigns: Presign[];
  nodeUrls: string[];
  configuredCount: number;
}): Promise<void> {
  const { network, identity, revealTxid, presigns, nodeUrls, configuredCount } = options;
  await rememberPresigns(network, identity, { revealTxid, presigns });
  // Start immediately after queueing; confirmation and later status checks trigger another round if needed.
  void startPresignDelivery({ network, identity, nodeUrls, configuredCount });
}
