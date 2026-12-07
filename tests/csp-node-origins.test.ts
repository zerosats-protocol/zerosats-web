import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildNodeOrigins, deployContentSecurityPolicy } from '../scripts/csp-node-origins.mjs';

// check:csp serves a nodes build with the CSP install.sh writes for nginx: _headers' policy with the node origins
// added after connect-src 'self'. The browser side (a request to a non-node origin must be reported) runs in
// check:csp itself; here, the policy it serves.
const NODE_A = 'https://198.51.100.1:8443';
const NODE_B = 'https://198.51.100.2:8443';
const DEPLOY_ENV = {
  VITE_ZSAT_NETWORK: 'signet',
  VITE_ZSAT_DATA_SOURCE: 'nodes',
  VITE_ZSAT_NODE_URLS: `${NODE_A},${NODE_B}`,
};
const HEADERS_POLICY = /Content-Security-Policy:\s*(.+)/u.exec(readFileSync('public/_headers', 'utf8'))![1].trim();

function connectSources(policy: string): string[] {
  const directive = policy.split(';').map((part) => part.trim()).find((part) => part.startsWith('connect-src '));
  return directive!.split(/\s+/u).slice(1);
}

describe('the CSP check:csp serves for a build', () => {
  it('adds the deploy build\'s two node origins after connect-src \'self\', as install.sh does', () => {
    const policy = deployContentSecurityPolicy(HEADERS_POLICY, buildNodeOrigins(DEPLOY_ENV));

    expect(connectSources(HEADERS_POLICY)).toEqual(["'self'"]);
    expect(policy).toBe(HEADERS_POLICY.replace("connect-src 'self'", `connect-src 'self' ${NODE_A} ${NODE_B}`));
    expect(connectSources(policy)).toEqual(["'self'", NODE_A, NODE_B]);
  });

  it('leaves a non-node origin out of connect-src, including the node host on another port', () => {
    const sources = connectSources(deployContentSecurityPolicy(HEADERS_POLICY, buildNodeOrigins(DEPLOY_ENV)));

    expect(sources).not.toContain('https://csp-canary.invalid');
    expect(sources).not.toContain('https://198.51.100.1');
    expect(sources).not.toContain('*');
    expect(sources).toHaveLength(3);
  });

  it('keeps the Netlify policy unchanged for a mock build', () => {
    expect(buildNodeOrigins({ VITE_ZSAT_NETWORK: 'signet' })).toEqual([]);
    expect(buildNodeOrigins({ VITE_ZSAT_DATA_SOURCE: 'mock', VITE_ZSAT_NODE_URLS: NODE_A })).toEqual([]);
    expect(deployContentSecurityPolicy(HEADERS_POLICY, [])).toBe(HEADERS_POLICY);
  });

  it('takes each URL\'s origin once, as the build does', () => {
    expect(buildNodeOrigins({ VITE_ZSAT_DATA_SOURCE: 'nodes',
      VITE_ZSAT_NODE_URLS: ` ${NODE_A}/ , ${NODE_A},${NODE_B}` })).toEqual([NODE_A, NODE_B]);
  });

  it('refuses what install.sh refuses: no node URL, plain http, an unknown data source, no connect-src \'self\'', () => {
    expect(() => buildNodeOrigins({ VITE_ZSAT_DATA_SOURCE: 'nodes', VITE_ZSAT_NODE_URLS: ' , ' }))
      .toThrow('a nodes build needs at least one VITE_ZSAT_NODE_URLS entry');
    expect(() => buildNodeOrigins({ VITE_ZSAT_DATA_SOURCE: 'nodes', VITE_ZSAT_NODE_URLS: 'http://198.51.100.1:8443' }))
      .toThrow('node URL http://198.51.100.1:8443 is not an https origin; install.sh refuses it');
    expect(() => buildNodeOrigins({ VITE_ZSAT_DATA_SOURCE: 'node' }))
      .toThrow('VITE_ZSAT_DATA_SOURCE must be mock or nodes');
    expect(() => deployContentSecurityPolicy("default-src 'self'; connect-src https://x.example", [NODE_A]))
      .toThrow("could not add the node origins: the policy has no connect-src 'self'");
  });
});
