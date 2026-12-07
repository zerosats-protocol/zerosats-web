import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

// The only thing kept about the backup prompt: that this browser's user ticked the box for this network and address.
// No key material and no signature is stored. Storage can be blocked, so every access is guarded.
function ackKey(network: ZsatNetwork, address: string): string {
  return `zerosats.backupAcknowledged.${network}.${address.toLowerCase()}`;
}

export function hasBackupAcknowledgement(network: ZsatNetwork, address: string): boolean {
  try {
    return globalThis.localStorage?.getItem(ackKey(network, address)) === '1';
  } catch {
    return false;
  }
}

export function recordBackupAcknowledgement(network: ZsatNetwork, address: string): void {
  try {
    globalThis.localStorage?.setItem(ackKey(network, address), '1');
  } catch {
    // Without storage the prompt simply shows again next time.
  }
}
