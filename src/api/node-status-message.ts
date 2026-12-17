// The status page's own line when its data cannot be read; null for none: while the nodes wait for the mint start, the
// line above every page (ProtocolWarning) already says so.
export function nodeStatusMessageKey(code: string): string | null {
  if (code === 'NODE_WAITING_FOR_START') return null;
  if (code === 'NODE_DISAGREEMENT') return 'errors.nodesDisagree';
  return code === 'NODE_SYNCING' ? 'network.nodeSyncing' : 'network.offlineWarning';
}
