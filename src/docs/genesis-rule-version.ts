import { GENESIS_RULE_VERSION, type ZsatNetwork } from 'zerosats-validator/consensus/params';

const HIGHEST_VERSION_TRIED = 64;

// The rule version a network's chain starts with: 1 on the test networks, 4 on mainnet and its rehearsal.
// GENESIS_RULE_VERSION is the test networks' alone, and the validator does not export its table by network
// (ruleVersionsFor), so this takes the lowest version its wallet accepts there. Build time only: it sets the network
// of the wallet library in this process to the one being built.
export async function genesisRuleVersionFor(network: ZsatNetwork): Promise<number> {
  const { setWalletNetwork, setWalletPayloadRuleVersion, walletPayloadRuleVersion } =
    await import('zerosats-validator/wallet-browser');
  const isAccepted = (ruleVersion: number): boolean => {
    try {
      setWalletPayloadRuleVersion(ruleVersion);
      return true;
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
  };
  // No await from here on, so chapters generated at the same time cannot mix networks.
  const before = walletPayloadRuleVersion();
  setWalletNetwork(network);
  for (let ruleVersion = GENESIS_RULE_VERSION; ruleVersion <= HIGHEST_VERSION_TRIED; ruleVersion += 1) {
    if (!isAccepted(ruleVersion)) continue;
    isAccepted(before);
    return ruleVersion;
  }
  throw new RangeError(`the validator accepts no rule version on ${network}`);
}
