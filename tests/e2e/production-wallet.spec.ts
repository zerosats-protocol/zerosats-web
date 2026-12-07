import { expect, test, type Page } from '@playwright/test';
import { bip137MessageSigner } from './helpers/test-signer';

// W1 connect in the production build (no dev server, no polyfills) with UniSat- and OKX-shaped providers. It runs
// buildDerivationMessage, two signatures, deriveSpendKeys and deriveSpendKeyIdentity in a real browser, so a
// validator browser entry that needs Node globals (Buffer, process) fails here.

const TEST_PRIVATE_KEY = new Uint8Array(32).fill(7);
// A regtest Taproot address (v1 connects Taproot accounts only) and a native segwit one, which is refused.
const TEST_ADDRESS = `bcrt1p${'q'.repeat(58)}`;
const NATIVE_SEGWIT_ADDRESS = 'bcrt1qtestwalletaddress0000000000000000000';

// deterministic: RFC 6979 like real wallets; otherwise a fresh random nonce for every call.
async function exposeSigner(page: Page, deterministic: boolean) {
  await page.exposeFunction('zsatTestSignMessage', await bip137MessageSigner(TEST_PRIVATE_KEY, deterministic));
}

async function injectUnisat(page: Page, accountAddress = TEST_ADDRESS) {
  await page.addInitScript((address) => {
    const signer = (window as unknown as { zsatTestSignMessage: (message: string) => Promise<string> });
    (window as unknown as { unisat: unknown }).unisat = {
      getAccounts: async () => [address],
      on: () => {},
      off: () => {},
      requestAccounts: async () => [address],
      signMessage: async (message: string, type: string) => {
        if (type !== 'ecdsa') throw new Error('test wallet signs ecdsa only');
        return signer.zsatTestSignMessage(message);
      },
    };
  }, accountAddress);
}

async function injectOkx(page: Page) {
  await page.addInitScript((address) => {
    const signer = (window as unknown as { zsatTestSignMessage: (message: string) => Promise<string> });
    (window as unknown as { okxwallet: unknown }).okxwallet = {
      bitcoin: {
        getAccounts: async () => [address],
        on: () => {},
        off: () => {},
        connect: async () => [{ address }],
        signMessage: async (message: string, type: string) => {
          if (type !== 'ecdsa') throw new Error('test wallet signs ecdsa only');
          return signer.zsatTestSignMessage(message);
        },
      },
    };
  }, TEST_ADDRESS);
}

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function connectFromWalletPage(page: Page) {
  await page.goto('/en/transfer');
  await page.getByRole('button', { name: 'Connect wallet', exact: true }).click();
}

for (const [walletName, inject] of [['UniSat', injectUnisat], ['OKX', injectOkx]] as const) {
  test(`${walletName}-shaped wallet connects and derives ZSAT keys in the production build`, async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await exposeSigner(page, true);
    await inject(page);
    await connectFromWalletPage(page);
    await expect(page.locator('#wallet-account-panel')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('pre.signing-message')).toHaveCount(0);
    await expect(page.locator('#wallet-account-panel')).toContainText('My ZSAT address');
    // The derivation message wraps: the page stays as wide as the phone, so nothing covers the bottom navigation.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
      .toBe(0);
    expect(pageErrors).toEqual([]);
  });
}

test('a wallet that signs the derivation message non-deterministically cannot connect', async ({ page }) => {
  const pageErrors = collectPageErrors(page);
  await exposeSigner(page, false);
  await injectOkx(page);
  await connectFromWalletPage(page);
  await expect(page.getByText('Wallet returned different signatures for the same message.'))
    .toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#wallet-account-panel')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('a native segwit account is asked to switch to Taproot before it signs anything', async ({ page }) => {
  const pageErrors = collectPageErrors(page);
  let signatureRequests = 0;
  await page.exposeFunction('zsatTestSignMessage', () => {
    signatureRequests += 1;
    return '';
  });
  await injectUnisat(page, NATIVE_SEGWIT_ADDRESS);
  await connectFromWalletPage(page);
  await expect(page.getByText('Switch your wallet to a Taproot address (bcrt1p…) to connect.')).toBeVisible();
  await expect(page.locator('#wallet-account-panel')).toHaveCount(0);
  await expect(page.locator('pre.signing-message')).toHaveCount(0);
  expect(signatureRequests).toBe(0);
  expect(pageErrors).toEqual([]);
});
