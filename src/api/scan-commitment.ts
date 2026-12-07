// The other nodes' word on a block a scan reached (scan v2): GET /notes/scan-commitment/:height. A node with no
// commitment there (404: not recorded, or restored from a checkpoint) or answering in a version this site does not
// know gives none: that node leaves the block unchecked, it does not contradict it (validator FRONTEND-NOTES).
import { NodeApiError } from './node-client-errors';
import { KNOWN_SCAN_ACC_VERSION, type ScanCommitmentView } from './node-scan-types';

export type ScanCommitment = Omit<ScanCommitmentView, 'version'>;
export type ScanCommitmentSource = { get(path: string): Promise<unknown> };

export async function readScanCommitment(node: ScanCommitmentSource, height: number): Promise<ScanCommitment | null> {
  if (!Number.isSafeInteger(height) || height < 0) {
    throw new NodeApiError('INVALID_PARAMETER', 'height must be a nonnegative integer');
  }
  let view: ScanCommitmentView;
  try {
    view = await node.get(`/notes/scan-commitment/${height}`) as ScanCommitmentView;
  } catch (error) {
    if (error instanceof NodeApiError && error.status === 404) return null;
    throw error;
  }
  if (view.version !== KNOWN_SCAN_ACC_VERSION) return null;
  const { version: _version, ...commitment } = view;
  return commitment;
}
