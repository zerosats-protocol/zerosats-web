export class NodeApiError extends Error {
  constructor(readonly code: string, message: string, readonly status?: number, readonly field?: string) {
    super(message);
    this.name = 'NodeApiError';
  }
}

// A part of the site loaded on demand could not be loaded: most often a tab opened before a deploy, whose old file
// names are gone. Not a node failure; the page asks for a reload (Fable review 13, L-2).
export const SITE_MODULE_UNAVAILABLE = 'SITE_MODULE_UNAVAILABLE';
export async function loadSiteModule<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch {
    throw new NodeApiError(SITE_MODULE_UNAVAILABLE, 'site code did not load');
  }
}

// A node that follows the chain tip but whose mint start height is still ahead: healthy, waiting for the start.
export class NodeWaitingForStartError extends NodeApiError {
  // nodeCount is 1 for one node's answer; the data source sums the nodes that wait.
  constructor(readonly tipHeight: number, readonly nodeCount = 1) {
    super('NODE_WAITING_FOR_START', 'node is caught up and waiting for the mint start height');
  }
}
