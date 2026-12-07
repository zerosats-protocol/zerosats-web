import type { PrivacyPaymentMode } from '../components/PrivacyPaymentSelector';
import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { previewVoucherRequirement } from './privacy-fee-preview';
import { isNodeDataSource } from '../api/node-data-source';


export function isPrivacyPaymentModeAvailable(
  operation: 'TRANSFER' | 'LIST',
  network: ZsatNetwork,
  mode: PrivacyPaymentMode,
): boolean {
  if (mode === 'semi') return true;
  // Full-private LIST waits for the market to open (integration design, Update 2026-11-09).
  return operation === 'TRANSFER' && (network === 'regtest' || network === 'signet');
}

export function getRequiredVouchers(
  type: 'TRANSFER' | 'LIST',
  feeRateSatPerVb: number | null | undefined,
  params: { lotCount?: number } = {},
): bigint | null {
  if (feeRateSatPerVb === null || feeRateSatPerVb === undefined
    || !Number.isFinite(feeRateSatPerVb)) return null;
  try {
    return previewVoucherRequirement(type, feeRateSatPerVb, params);
  } catch {
    return null;
  }
}

export function selectPrivacyPaymentMode(
  preference: 'auto' | PrivacyPaymentMode,
  simulationEnabled: boolean,
  creditCount: bigint,
  voucherRequirement: bigint | null,
  operation: 'TRANSFER' | 'LIST',
  network: ZsatNetwork,
): PrivacyPaymentMode {
  const demoFullPrivacy = simulationEnabled && !isNodeDataSource
    && (network === 'signet' || network === 'regtest');
  // Full privacy needs transactions enabled (not a read-only preview) and enough vouchers.
  const canSelectFull = simulationEnabled && voucherRequirement !== null && creditCount >= voucherRequirement
    && (demoFullPrivacy || isPrivacyPaymentModeAvailable(operation, network, 'full'));
  // Nodes builds use full privacy only when it is open on this network and chosen explicitly.
  if (isNodeDataSource && preference === 'full'
    && simulationEnabled && isPrivacyPaymentModeAvailable(operation, network, 'full')) return 'full';
  if (isNodeDataSource && preference === 'auto') return 'semi';
  if (canSelectFull && (preference === 'auto' || preference === 'full')) return 'full';
  return 'semi';
}

// Full privacy with too few vouchers never falls back to semi-private by itself (docs 7.4): the holder buys vouchers
// or explicitly chooses to pay the fee with their own BTC, which is the validator's feeMode 'self'.
export function needsPrivacyPaymentChoice(
  preference: 'auto' | PrivacyPaymentMode,
  simulationEnabled: boolean,
  creditCount: bigint,
  voucherRequirement: bigint | null,
  operation: 'TRANSFER' | 'LIST',
  network: ZsatNetwork,
): boolean {
  if (preference === 'semi') return false;
  if (isNodeDataSource) return false;
  const demoFullPrivacy = !isNodeDataSource && (network === 'signet' || network === 'regtest');
  if (!simulationEnabled || (!demoFullPrivacy && !isPrivacyPaymentModeAvailable(operation, network, 'full'))) {
    return false;
  }
  return voucherRequirement === null || creditCount < voucherRequirement;
}
