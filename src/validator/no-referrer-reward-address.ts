import { NETWORK_MINT_PARAMETERS } from 'zerosats-validator/consensus/params';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

// TODO: 验证器导出该字段后去掉兼容判断。
export function getNoReferrerRewardAddress(
  network: ZsatNetwork,
  networkParameters: unknown = NETWORK_MINT_PARAMETERS,
): string | null {
  if (!networkParameters || typeof networkParameters !== 'object') return null;
  const parametersByNetwork = networkParameters as Record<string, unknown>;
  const networkConfig = parametersByNetwork[network];
  if (!networkConfig || typeof networkConfig !== 'object') return null;

  const address = (networkConfig as Record<string, unknown>).noReferrerRewardAddress;
  if (typeof address !== 'string') return null;
  if (!address.startsWith('zsat1') && !address.startsWith('rzsat1')) return null;
  return address;
}
