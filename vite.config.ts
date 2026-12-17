import { defineConfig } from 'vite';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { createRegtestPlugin } from './src/server/regtest-plugin';
import { createProofAssetsPlugin } from './src/build/proof-assets-plugin';
import { createEntryModulesPlugin } from './src/build/entry-modules-plugin';
import { createNetworkParamsPlugin } from './src/build/network-params-plugin';
import { createDocsMarkdownPlugin } from './src/docs/markdown-documents';
import { parseExtraSignetOrigins, parseNetwork } from './src/node/network-config';
import { parseDataSource, parseNodeUrls } from './src/api/node-url';

const routerMode = process.env.ZSAT_ROUTER_MODE === 'hash' ? 'hash' : 'pathname';
const activeNetwork = parseNetwork(process.env.VITE_ZSAT_NETWORK);
const extraSignetOrigins = parseExtraSignetOrigins(process.env.ZSAT_EXTRA_SIGNET_ORIGINS, activeNetwork);
const dataSource = parseDataSource(process.env.VITE_ZSAT_DATA_SOURCE);
const nodeUrls = parseNodeUrls(process.env.VITE_ZSAT_NODE_URLS, dataSource);
const e2eValidatorWatchIgnores = process.env.ZSAT_E2E === '1'
  ? [
    resolve(process.cwd(), '../zerosats_validator'),
    realpathSync(resolve(process.cwd(), 'node_modules/zerosats-validator')),
  ].map((validatorPath) => `${validatorPath}/**`)
  : undefined;

const previewFontLoader = {
  name: 'preview-font-loader',
  enforce: 'pre' as const,
  transform(source: string, id: string) {
    if (routerMode !== 'hash' || !id.endsWith('/src/App.tsx')) return null;
    return source.replace("'./fonts/load-locale-fonts'", "'./fonts/load-preview-fonts'");
  },
};

export default defineConfig(({ command }) => {
  const demoBuild = command === 'serve' || routerMode === 'hash';
  return {
    plugins: [
      previewFontLoader,
      preact(),
      createDocsMarkdownPlugin(activeNetwork),
      // The single-file preview cannot build transactions, so it ships no proving files.
      createProofAssetsPlugin({ includeInBuild: routerMode !== 'hash', network: activeNetwork }),
      createNetworkParamsPlugin(activeNetwork),
      createRegtestPlugin(activeNetwork),
      // The single-file preview puts everything into one file.
      ...(routerMode === 'hash' ? [] : [createEntryModulesPlugin()]),
    ],
    base: routerMode === 'hash' ? './' : '/',
    define: {
      'import.meta.env.VITE_ZSAT_ROUTER_MODE': JSON.stringify(routerMode),
      'import.meta.env.VITE_ZSAT_DEMO_BUILD': JSON.stringify(String(demoBuild)),
      'import.meta.env.VITE_ZSAT_NETWORK': JSON.stringify(activeNetwork),
      'import.meta.env.VITE_ZSAT_EXTRA_SIGNET_ORIGINS': JSON.stringify(extraSignetOrigins.join(',')),
      'import.meta.env.VITE_ZSAT_DATA_SOURCE': JSON.stringify(dataSource),
      'import.meta.env.VITE_ZSAT_NODE_URLS': JSON.stringify(nodeUrls.join(',')),
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      assetsInlineLimit: 4096,
      ...(routerMode === 'hash' ? {
        cssCodeSplit: false,
        rollupOptions: { output: { format: 'iife' as const, inlineDynamicImports: true } },
      } : {}),
    },
    server: {
      host: '127.0.0.1',
      fs: { allow: ['..'] },
      ...(e2eValidatorWatchIgnores ? { watch: { ignored: e2eValidatorWatchIgnores } } : {}),
    },
  };
});
