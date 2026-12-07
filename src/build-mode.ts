import { parseDataSource, parseNodeUrls } from './api/node-url';

export const DATA_SOURCE = parseDataSource(import.meta.env.VITE_ZSAT_DATA_SOURCE);
export const IS_DEMO_BUILD = (import.meta.env.DEV || import.meta.env.VITE_ZSAT_DEMO_BUILD === 'true')
  && DATA_SOURCE === 'mock';
export const NODE_URLS = parseNodeUrls(import.meta.env.VITE_ZSAT_NODE_URLS, DATA_SOURCE);
