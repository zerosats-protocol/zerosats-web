// The CSP the VPS serves (deploy/vps/server/install.sh, the "website" step): the policy from the build's _headers,
// with every node origin added right after connect-src 'self' when the site reads the nodes. The browser connects only
// to the nodes the build lists, so the origins here are the build's VITE_ZSAT_NODE_URLS; install.sh adds the same ones
// (NODE_URLS, which includes the server's own API origin).

// install.sh accepts a NODE_URLS entry only in this form.
const BARE_HTTPS_ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?$/u;
const SELF_CONNECT_SOURCE = "connect-src 'self'";

// The node origins a build reaches, or none for a build on the mock data source.
export function buildNodeOrigins(env) {
  const dataSource = env.VITE_ZSAT_DATA_SOURCE ?? 'mock';
  if (dataSource === 'mock') return [];
  if (dataSource !== 'nodes') throw new TypeError('VITE_ZSAT_DATA_SOURCE must be mock or nodes');
  const origins = [];
  for (const entry of (env.VITE_ZSAT_NODE_URLS ?? '').split(',').map((url) => url.trim()).filter(Boolean)) {
    // The build keeps each URL's origin (src/api/node-url.ts normalizeNodeUrl).
    const origin = new URL(entry).origin;
    if (!BARE_HTTPS_ORIGIN.test(origin)) {
      throw new TypeError(`node URL ${entry} is not an https origin; install.sh refuses it`);
    }
    if (!origins.includes(origin)) origins.push(origin);
  }
  if (origins.length === 0) throw new TypeError('a nodes build needs at least one VITE_ZSAT_NODE_URLS entry');
  return origins;
}

// As install.sh: the first connect-src 'self' gains the node origins; a policy without it cannot be served.
export function deployContentSecurityPolicy(policy, nodeOrigins) {
  if (nodeOrigins.length === 0) return policy;
  if (!policy.includes(SELF_CONNECT_SOURCE)) {
    throw new Error("could not add the node origins: the policy has no connect-src 'self'");
  }
  return policy.replace(SELF_CONNECT_SOURCE, `${SELF_CONNECT_SOURCE} ${nodeOrigins.join(' ')}`);
}
