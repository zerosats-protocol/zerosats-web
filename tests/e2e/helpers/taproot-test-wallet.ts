// Test-only Taproot wallet for E2E against a real regtest node: injected as window.unisat or window.okxwallet.bitcoin
// with the extensions' method names and argument shapes. It signs like the extensions: only the inputs listed in
// toSignInputs, an address entry with the account's key-path key, a publicKey + disableTweakSigner entry on the script
// path with the untweaked key; anything it is asked to sign but cannot is an error, as in the real wallet, so a wrong
// signingPlan → toSignInputs mapping fails here too. Keys and coins exist only in the test's regtest chain.
import type { Page } from '@playwright/test';
import { bip137MessageSigner, importValidatorDependency } from './test-signer';

const REGTEST = { bech32: 'bcrt', pubKeyHash: 0x6f, scriptHash: 0xc4, wif: 0xef };

type SigningInput = {
  index: number;
  address?: string;
  publicKey?: string;
  sighashTypes?: number[];
  disableTweakSigner?: boolean;
  useTweakedSigner?: boolean;
};
type SignPsbtOptions = { autoFinalized?: boolean; toSignInputs?: SigningInput[] };

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}

export async function createTaprootTestWallet(privateKey: Uint8Array) {
  const btc = await importValidatorDependency('@scure/btc-signer/index.js');
  const { secp256k1 } = await importValidatorDependency('@noble/curves/secp256k1.js');
  const publicKey: Uint8Array = secp256k1.getPublicKey(privateKey, true);
  const xOnly = publicKey.subarray(1);
  const payment = btc.p2tr(xOnly, undefined, REGTEST);
  const scriptHex = hex(payment.script);
  const signMessage = await bip137MessageSigner(privateKey);

  function signOne(tx: any, entry: SigningInput) {
    if (!Number.isSafeInteger(entry.index) || entry.index < 0 || entry.index >= tx.inputsLength) {
      throw new Error(`Invalid input index ${entry.index}`);
    }
    const input = tx.getInput(entry.index);
    const scriptPath = entry.disableTweakSigner === true || entry.useTweakedSigner === false;
    if (entry.address !== undefined && entry.address !== payment.address) {
      throw new Error(`Can not sign for address ${entry.address}`);
    }
    if (entry.publicKey !== undefined && entry.publicKey.toLowerCase() !== hex(publicKey)) {
      throw new Error(`Can not sign for public key ${entry.publicKey}`);
    }
    if (scriptPath) {
      const ownLeaf = (input.tapLeafScript ?? []).some(([, script]: [unknown, Uint8Array]) =>
        hex(script).includes(hex(xOnly)));
      if (!ownLeaf) throw new Error(`Can not sign input #${entry.index}: no script leaf for this key`);
    } else {
      if (hex(input.witnessUtxo?.script ?? new Uint8Array()) !== scriptHex) {
        throw new Error(`Can not sign input #${entry.index}: it does not spend this account's output`);
      }
      // The extensions add the internal key of their own Taproot outputs before signing.
      if (!input.tapInternalKey) tx.updateInput(entry.index, { tapInternalKey: xOnly });
    }
    const allowed = entry.sighashTypes ?? [btc.SigHash.DEFAULT];
    if (!tx.signIdx(privateKey, entry.index, allowed)) throw new Error(`Can not sign input #${entry.index}`);
  }

  function signPsbtHex(psbtHex: string, options: SignPsbtOptions = {}): string {
    const tx = btc.Transaction.fromPSBT(Buffer.from(psbtHex, 'hex'), { allowUnknownInputs: true });
    const entries = options.toSignInputs ?? [];
    if (entries.length === 0) throw new Error('toSignInputs is required');
    for (const entry of entries) signOne(tx, entry);
    if (options.autoFinalized !== false) for (const entry of entries) tx.finalizeIdx(entry.index);
    return hex(tx.toPSBT());
  }

  return {
    address: payment.address as string,
    publicKeyHex: hex(publicKey),
    scriptHex,
    signPsbtHex,
    signMessage,
  };
}

export type TaprootTestWallet = Awaited<ReturnType<typeof createTaprootTestWallet>>;

async function mempoolSpentOutputs(helperUrl: string): Promise<Set<string>> {
  const { txids } = await (await fetch(`${helperUrl}/mempool`)).json() as { txids: string[] };
  const transactions = await Promise.all(txids.map(async (txid) =>
    (await fetch(`${helperUrl}/raw-tx?txid=${txid}`)).json() as Promise<{ vin: Array<{ txid: string; vout: number }> }>));
  return new Set(transactions.flatMap(({ vin }) => vin.map((input) => `${input.txid}:${input.vout}`)));
}

// Exposes the wallet to the page as UniSat or OKX. helperUrl lists the account's outputs, as the extensions' own
// backends do (scripts/e2e-regtest-node.mjs).
export async function injectTaprootTestWallet(
  page: Page,
  wallet: TaprootTestWallet,
  // hideMempoolSpent: leave out outputs an unconfirmed transaction spends, as a real wallet does.
  options: { provider: 'unisat' | 'okx'; helperUrl: string; hideMempoolSpent?: boolean },
) {
  await page.exposeFunction('zsatTestWalletSignPsbt', (psbtHex: string, signOptions: SignPsbtOptions) =>
    wallet.signPsbtHex(psbtHex, signOptions));
  await page.exposeFunction('zsatTestWalletSignMessage', (message: string, type: string) => {
    if (type !== 'ecdsa') throw new Error(`test wallet signs ecdsa messages only, not ${type}`);
    return wallet.signMessage(message);
  });
  await page.exposeFunction('zsatTestWalletUtxos', async () => {
    const response = await fetch(`${options.helperUrl}/utxos?address=${wallet.address}`);
    const utxos = await response.json() as Array<{ txid: string; vout: number }>;
    if (!options.hideMempoolSpent) return utxos;
    const spent = await mempoolSpentOutputs(options.helperUrl);
    return utxos.filter((utxo) => !spent.has(`${utxo.txid}:${utxo.vout}`));
  });
  await page.addInitScript(({ provider, address, publicKey }) => {
    type Bridge = {
      zsatTestWalletSignPsbt(psbt: string, options: unknown): Promise<string>;
      zsatTestWalletSignMessage(message: string, type: string): Promise<string>;
      zsatTestWalletUtxos(): Promise<unknown[]>;
    };
    const bridge = window as unknown as Bridge;
    // Test-only control, kept on the injected wallet object and never persisted.
    const accountControl = { accounts: [address] as string[] | null, failNextLookup: false,
      stallNextLookup: false, requestCount: 0 };
    const api = {
      accountControl,
      getAccounts: async () => {
        if (accountControl.stallNextLookup) {
          accountControl.stallNextLookup = false;
          return new Promise<string[] | null>(() => {});
        }
        if (accountControl.failNextLookup) {
          accountControl.failNextLookup = false;
          throw new Error('test account lookup failure');
        }
        return accountControl.accounts;
      },
      on: () => {},
      off: () => {},
      getPublicKey: async () => publicKey,
      getBitcoinUtxos: async (cursor = 0, size = 100) => (await bridge.zsatTestWalletUtxos()).slice(cursor, cursor + size),
      signMessage: (message: string, type = 'ecdsa') => bridge.zsatTestWalletSignMessage(message, type),
      signPsbt: (psbt: string, options: unknown) => bridge.zsatTestWalletSignPsbt(psbt, options),
      signPsbts: async (psbts: string[], options: unknown[]) => {
        const signed: string[] = [];
        for (const [index, psbt] of psbts.entries()) signed.push(await bridge.zsatTestWalletSignPsbt(psbt, options[index]));
        return signed;
      },
      getNetwork: async () => 'testnet',
    };
    if (provider === 'unisat') {
      (window as unknown as { unisat: unknown }).unisat = {
        ...api,
        requestAccounts: async () => {
          accountControl.requestCount += 1;
          accountControl.accounts = [address];
          return [address];
        },
      };
    } else {
      (window as unknown as { okxwallet: unknown }).okxwallet = {
        bitcoin: { ...api, connect: async () => [{ address, publicKey }] },
      };
    }
  }, { provider: options.provider, address: wallet.address, publicKey: wallet.publicKeyHex });
}
