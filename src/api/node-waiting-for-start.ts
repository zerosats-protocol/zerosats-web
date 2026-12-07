import { NodeApiError, NodeWaitingForStartError } from './node-client-errors';
import { isRecord } from './node-validation-helpers';

// The node reports syncing while its chain is behind the mint start height. It is waiting, not syncing, only when it
// has every block and header Bitcoin has (not initial block download, blocks equal headers) and the start it waits for
// is the start this build was made with (the validator's parameters) and still ahead of its tip. A node that waits for
// another start belongs to another chain configuration: that is a protocol mismatch, not a wait. Anything else that
// reports syncing is syncing (null).
export function waitingForStart(
  progress: unknown,
  bundledStartHeight: number | null,
): NodeWaitingForStartError | NodeApiError | null {
  if (!isRecord(progress) || bundledStartHeight === null) return null;
  const { blocks, headers, requiredStartHeight } = progress;
  if (!Number.isSafeInteger(requiredStartHeight)) return null;
  if (requiredStartHeight !== bundledStartHeight) {
    return new NodeApiError('STATUS_VIEW_MISMATCH', 'node waits for another mint start height', undefined,
      'progress.requiredStartHeight');
  }
  if (progress.initialblockdownload !== false || !Number.isSafeInteger(blocks) || !Number.isSafeInteger(headers)) {
    return null;
  }
  return (blocks as number) >= (headers as number) && (blocks as number) < bundledStartHeight
    ? new NodeWaitingForStartError(blocks as number) : null;
}
