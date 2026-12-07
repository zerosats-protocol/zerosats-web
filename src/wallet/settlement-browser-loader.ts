// The single-file preview build inlines every dynamic import and evaluates it at page load. This entry pulls in
// Poseidon, which needs Buffer, so the preview (a mock demo that never derives real wallet keys) leaves it out.
// Each loader destructures one function so the bundler drops the entry's other exports from the browser build.
const SINGLE_FILE_BUILD = import.meta.env.VITE_ZSAT_ROUTER_MODE === 'hash';
const UNAVAILABLE_MESSAGE = 'Wallet key derivation is not available in the single-file preview build.';

type SettlementBrowser = typeof import('zerosats-validator/market-settlement-browser');

export async function loadDeriveSpendKeyIdentity(): Promise<SettlementBrowser['deriveSpendKeyIdentity']> {
  if (SINGLE_FILE_BUILD) throw new Error(UNAVAILABLE_MESSAGE);
  const { deriveSpendKeyIdentity } = await import('zerosats-validator/market-settlement-browser');
  return deriveSpendKeyIdentity;
}

export async function loadDeriveMintOneTimeKeyFromSeed(): Promise<SettlementBrowser['deriveMintOneTimeKeyFromSeed']> {
  if (SINGLE_FILE_BUILD) throw new Error(UNAVAILABLE_MESSAGE);
  const { deriveMintOneTimeKeyFromSeed } = await import('zerosats-validator/market-settlement-browser');
  return deriveMintOneTimeKeyFromSeed;
}

export async function loadDeriveBuyerOneTimeKeyFromSeed(): Promise<SettlementBrowser['deriveBuyerOneTimeKeyFromSeed']> {
  if (SINGLE_FILE_BUILD) throw new Error(UNAVAILABLE_MESSAGE);
  const { deriveBuyerOneTimeKeyFromSeed } = await import('zerosats-validator/market-settlement-browser');
  return deriveBuyerOneTimeKeyFromSeed;
}

export async function loadDeriveVoucherBuyOneTimeKeyFromSeed():
  Promise<SettlementBrowser['deriveVoucherBuyOneTimeKeyFromSeed']> {
  if (SINGLE_FILE_BUILD) throw new Error(UNAVAILABLE_MESSAGE);
  const { deriveVoucherBuyOneTimeKeyFromSeed } = await import('zerosats-validator/market-settlement-browser');
  return deriveVoucherBuyOneTimeKeyFromSeed;
}
