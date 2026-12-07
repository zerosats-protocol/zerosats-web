export type DataSourceMode = 'mock' | 'nodes';

export function parseDataSource(value: string | undefined): DataSourceMode {
  const dataSource = value ?? 'mock';
  if (dataSource !== 'mock' && dataSource !== 'nodes') {
    throw new TypeError('VITE_ZSAT_DATA_SOURCE must be mock or nodes');
  }
  return dataSource;
}

export function normalizeNodeUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new TypeError('Node URL must be an absolute URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
    || parsed.search || parsed.hash) {
    throw new TypeError('Node URLs must use http(s) and cannot contain credentials, query, or fragment data');
  }
  return parsed.origin;
}

export function parseNodeUrls(value: string | undefined, dataSource: DataSourceMode): string[] {
  const urls = (value ?? '').split(',').map((url) => url.trim()).filter(Boolean).map(normalizeNodeUrl);
  if (dataSource === 'nodes' && urls.length === 0) {
    throw new TypeError('VITE_ZSAT_NODE_URLS must include at least one node URL when data source is nodes');
  }
  return urls;
}
