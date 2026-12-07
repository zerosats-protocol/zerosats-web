// Avoid the default plugin's filesystem reads of validator-private configuration.
export default {
  cacheDir: '/private/tmp/zerosats-web-audit-vitest',
  plugins: [{
    name: 'audit-unit-network-params',
    resolveId(id) { return id === 'virtual:zsat-network-params' ? '\0audit-network-params' : null; },
    load(id) { return id === '\0audit-network-params' ? 'export default null;' : null; },
  }],
  test: { exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**', 'dist-preview/**'] },
};
