import type { ReferrerPayoutStatus } from './types';

const mockReferrerPayoutStatuses: Record<string, Exclude<ReferrerPayoutStatus, 'unknown'>> = {
  'demo-referrer-registered': 'registered',
  'demo-referrer-unregistered': 'unregistered',
};

export async function getMockReferrerPayoutStatus(code: string): Promise<ReferrerPayoutStatus> {
  return mockReferrerPayoutStatuses[code.trim()] ?? 'unknown';
}
