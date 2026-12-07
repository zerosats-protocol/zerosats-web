export const pageRoutes = {
  home: '',
  mint: 'mint',
  wallet: 'wallet',
  claim: 'claim',
  transfer: 'wallet',
  'voucher-transfer': 'wallet',
  market: 'market',
  'my-listings': 'market',
  status: 'status',
  node: 'node',
  referral: 'referral',
  docs: 'docs',
  settings: 'settings',
};

export function parseArguments(args) {
  const parsed = {
    baseUrl: 'http://127.0.0.1:5281',
    out: 'reports/web-08e',
    hashRoutes: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--base-url' && args[index + 1]) parsed.baseUrl = args[++index];
    else if (args[index] === '--out' && args[index + 1]) parsed.out = args[++index];
    else if (args[index] === '--hash-routes') parsed.hashRoutes = true;
    else throw new Error(`Unknown or incomplete argument: ${args[index]}`);
  }
  return parsed;
}

// Each row lists a meaningful route, state, and network stage combination.
export const scenarios = [
  { page: 'home', state: 'disconnected', stage: 'mint' },
  { page: 'home', state: 'premarket', stage: 'premarket' },
  { page: 'home', state: 'market', stage: 'market' },
  { page: 'mint', state: 'default', stage: 'mint' },
  { page: 'mint', state: 'signature-summary', stage: 'mint', action: 'mint-summary' },
  { page: 'wallet', state: 'disconnected', stage: 'mint' },
  { page: 'wallet', state: 'connected', stage: 'market', action: 'connect' },
  { page: 'transfer', state: 'invalid-address', stage: 'market', action: 'invalid-address' },
  { page: 'transfer', state: 'insufficient-balance', stage: 'market', action: 'insufficient-balance' },
  { page: 'transfer', state: 'signature-summary', stage: 'market', action: 'transfer-summary' },
  { page: 'voucher-transfer', state: 'empty', stage: 'market' },
  { page: 'voucher-transfer', state: 'signature-summary', stage: 'market', action: 'voucher-summary' },
  { page: 'claim', state: 'pending-records', stage: 'premarket' },
  { page: 'claim', state: 'ready', stage: 'market' },
  { page: 'market', state: 'premarket-empty', stage: 'premarket' },
  { page: 'market', state: 'market-data', stage: 'market' },
  { page: 'market', state: 'insufficient-balance', stage: 'market', action: 'listing-shortfall' },
  { page: 'market', state: 'race-error', stage: 'market', action: 'race-error' },
  { page: 'market', state: 'signature-summary', stage: 'market', action: 'buy-summary' },
  { page: 'my-listings', state: 'empty', stage: 'market' },
  { page: 'my-listings', state: 'connected', stage: 'market', action: 'connect' },
  { page: 'status', state: 'default', stage: 'mint' },
  { page: 'status', state: 'divergence-error', stage: 'market', action: 'divergence' },
  { page: 'node', state: 'default', stage: 'mint' },
  { page: 'referral', state: 'default', stage: 'mint' },
  { page: 'docs', state: 'default', stage: 'mint' },
  { page: 'settings', state: 'default', stage: 'mint' },
  { page: 'wallet', state: 'transaction-status', stage: 'market', action: 'transfer-status' },
];
