// What a ZSAT network has in common with others. `rehearsal` is a rehearsal of the mainnet launch: it runs on Bitcoin
// signet, so wallets, addresses and explorers treat it as signet, while its rules are mainnet's.
import {
  NETWORK_MINT_PARAMETERS, type NetworkMintParameters, type ZsatNetwork,
} from 'zerosats-validator/consensus/params';

export type BitcoinChain = 'mainnet' | 'signet' | 'regtest';

// The Bitcoin chain each network runs on. Every network is named: a new one must state its chain, because a wallet
// asked for the wrong chain would show and sign for other coins.
export const BITCOIN_CHAIN: Readonly<Record<ZsatNetwork, BitcoinChain>> = {
  mainnet: 'mainnet',
  signet: 'signet',
  regtest: 'regtest',
  rehearsal: 'signet',
};

export function hasMainnetRules(network: ZsatNetwork): boolean {
  return network === 'mainnet' || network === 'rehearsal';
}

// The validator's table has the rehearsal, its type at 653cde6c5 does not name it yet.
export const MINT_PARAMETERS_BY_NETWORK =
  NETWORK_MINT_PARAMETERS as unknown as Readonly<Record<ZsatNetwork, NetworkMintParameters>>;
