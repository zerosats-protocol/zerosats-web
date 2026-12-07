import { defineConfig } from 'vitest/config';
import { createNetworkParamsPlugin } from './src/build/network-params-plugin';

export default defineConfig({
  // Unit tests run against the regtest network parameters.
  plugins: [createNetworkParamsPlugin('regtest')],
  test: {
    setupFiles: ['./tests/setup.ts'],
    exclude: ['tests/e2e/**', 'node_modules/**', '.validator-w1/**', 'dist/**', 'dist-preview/**'],
  },
});
