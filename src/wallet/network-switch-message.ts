import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

export function networkSwitchMessage(
  t: (key: string, values?: Record<string, string>) => string,
  network: ZsatNetwork,
) {
  const name = network === 'mainnet' ? t('wallet.networkMainnet') : t('wallet.networkSignet');
  return t('wallet.switchNetworkRequired', { network: name });
}
