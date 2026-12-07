// For tests that mock node-tx-backend: nodeWriteBackend hands out the mocked nodeTxBackend's backend with the agreed
// rules in writeRules.current, and records which payload each call was for. The default is a network on rule
// version 1 with no upgrade in sight. With RULE_VERSION_2 (after H of the rule version 2 upgrade), the backend's
// statusView also carries the rule state every validator builder reads its header version from (ruleVersion,
// upgrade), as the agreed /status-view does (tx-backend.ts agreedRawStatusView).
import type { AgreedRuleState, PayloadOperation } from '../../src/wallet/payload-rule-version';

export const RULE_VERSION_1: AgreedRuleState = {
  ruleVersion: 1, lockedUpgrade: null, quietPeriod: false, status: 'CURRENT',
};
export const RULE_VERSION_2: AgreedRuleState = {
  ruleVersion: 2, lockedUpgrade: { V: 2, H: 336_000 }, quietPeriod: false, status: 'CURRENT',
};

export const writeOperations: PayloadOperation[] = [];
export const writeRules: { current: AgreedRuleState } = { current: RULE_VERSION_1 };
// How many nodes the backend's full check found agreeing (nodeWriteBackend's agreeingNodes).
export const writeAgreeingNodes = { current: 1 };

type MockedBackend = { statusView?: () => Promise<Record<string, unknown>> } & Record<string, unknown>;

function withRuleState(backend: MockedBackend, rules: AgreedRuleState): MockedBackend {
  if (rules === RULE_VERSION_1 || !backend.statusView) return backend;
  const statusView = backend.statusView;
  return {
    ...backend,
    statusView: async () => ({ ...await statusView(), ruleVersion: rules.ruleVersion,
      upgrade: { status: rules.status, quietPeriod: rules.quietPeriod } }),
  };
}

export function withWriteBackend<T extends { nodeTxBackend: () => Promise<unknown> }>(mocked: T) {
  return {
    ...mocked,
    nodeWriteBackend: async (operation: PayloadOperation) => {
      writeOperations.push(operation);
      const rules = writeRules.current;
      return { backend: withRuleState(await mocked.nodeTxBackend() as MockedBackend, rules), rules,
        agreeingNodes: writeAgreeingNodes.current };
    },
  };
}
