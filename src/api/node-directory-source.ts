import { NODE_URLS } from '../build-mode';
import { ACTIVE_NETWORK } from '../node/network';
import { NodeApiClient } from './node-client';
import { probeNodeDirectory, type NodeDirectory } from './node-directory';

// One short attempt per node and refresh: a node that does not answer within it is shown offline, and the status page
// asks again on its next refresh.
const NODE_PROBE_TIMING = { timeoutMs: 5_000, retryDelaysMs: [] };

function createProbeClient(url: string): NodeApiClient {
  return new NodeApiClient(url, { ...NODE_PROBE_TIMING, firstContact: NODE_PROBE_TIMING });
}

export function getNodeDirectory(): Promise<NodeDirectory> {
  return probeNodeDirectory({
    sources: NODE_URLS.map(createProbeClient),
    configuredUrls: NODE_URLS,
    // The deployed CSP connect-src lists exactly the configured nodes.
    connectableUrls: NODE_URLS,
    network: ACTIVE_NETWORK,
    createClient: createProbeClient,
  });
}
