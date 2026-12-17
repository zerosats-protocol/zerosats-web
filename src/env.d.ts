/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ZSAT_ROUTER_MODE?: 'pathname' | 'hash';
  readonly VITE_ZSAT_DEMO_BUILD?: 'true' | 'false';
  readonly VITE_ZSAT_NETWORK?: 'mainnet' | 'signet' | 'regtest' | 'rehearsal';
  readonly VITE_ZSAT_EXTRA_SIGNET_ORIGINS?: string;
  readonly VITE_ZSAT_DATA_SOURCE?: 'mock' | 'nodes';
  readonly VITE_ZSAT_NODE_URLS?: string;
}

declare module 'virtual:zsat-network-params' {
  // The active network's config and verification keys (src/build/network-params-plugin.ts); null on mainnet.
  const params: { config: Record<string, unknown>; proofKeys: Record<string, unknown> } | null;
  export default params;
}
