export function nodeStatusMessageKey(code: string): string {
  if (code === 'NODE_DISAGREEMENT') return 'errors.nodesDisagree';
  return code === 'NODE_SYNCING' ? 'network.nodeSyncing' : 'network.offlineWarning';
}
