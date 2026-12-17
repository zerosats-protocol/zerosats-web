// v1 connects Taproot accounts only (coordinator 2026-11-02): the funding and carrier signatures are verified for
// them, while a nested-segwit funding input carries no redeemScript and native-segwit script-path signing is not yet
// checked on real wallets.
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

const BECH32_DATA = '[02-9ac-hj-np-z]';

export const TAPROOT_ADDRESS_PREFIX: Record<ZsatNetwork, string> = {
  mainnet: 'bc1p',
  signet: 'tb1p',
  regtest: 'bcrt1p',
  rehearsal: 'tb1p',
};

// A segwit v1 address of this network: the "1p" after the human-readable part is witness version 1, followed by the
// 32-byte output key and checksum (58 characters).
export function isTaprootAddress(address: string, network: ZsatNetwork): boolean {
  const prefix = TAPROOT_ADDRESS_PREFIX[network];
  return new RegExp(`^${prefix}${BECH32_DATA}{58}$`).test(address.toLowerCase());
}

// OP_1 followed by a 32-byte push: the output script of a Taproot address.
export function isTaprootScriptHex(scriptHex: string): boolean {
  return /^5120[0-9a-f]{64}$/.test(scriptHex.toLowerCase());
}
