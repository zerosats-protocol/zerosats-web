// The upgrade proposals the status page shows (board item h11): never one node's list alone. A proposal is shown when
// at least two thirds of the agreeing nodes that send a list report exactly the same record for it (the two-thirds rule
// of findAgreedRoot), so one node, or one of two, cannot add, hide or change a proposal on its own.
import { NodeApiError } from './node-client-errors';
import {
  validateUpgradeProposals,
  type RawUpgradeProposalList,
  type UpgradeProposal,
  type UpgradeProposalList,
} from './node-upgrade-proposals';

// A proposal as the nodes agree on it: its chain fields only. Whether a node's software implements the proposed rules
// is that node's own software, not chain state, so it is counted instead of compared (B2, Fable review 2026-11-25):
// during an upgrade nodes on different software report it differently, and comparing it hid the proposal.
export interface AgreedUpgradeProposal extends Omit<UpgradeProposal, 'implemented'> {
  // Of the nodes that report this proposal, how many implement its rules.
  implementedNodeCount: number;
  reportingNodeCount: number;
}

export interface AgreedUpgradeProposals {
  proposals: AgreedUpgradeProposal[];
  // The total the nodes agree on; null when no total has two thirds of them behind it.
  proposalCount: number | null;
  // How many proposals the nodes' lists hold (at most MAX_STATUS_UPGRADE_PROPOSALS), when two thirds of them agree;
  // the total less this is what no list includes (B7).
  listedCount: number | null;
  // How many nodes' lists were compared, out of how many agreeing nodes.
  comparedNodeCount: number;
  agreeingNodeCount: number;
  // Compared nodes whose list failed validateUpgradeProposals: they back no proposal.
  malformedNodeCount: number;
  // Some node's list differs from what is shown: a proposal or a total not every compared node reports alike.
  disagreement: boolean;
}

function hasTwoThirds(count: number, total: number): boolean {
  return count * 3 >= total * 2;
}

// One entry per agreeing node: its list as /status sent it, or null when its software sends none this page reads.
// The lists sent are compared among themselves; the page says when they come from fewer nodes than agree, and when
// some are malformed. Null when no node sends one.
export function agreeOnUpgradeProposals(
  nodeLists: readonly (RawUpgradeProposalList | null)[],
): AgreedUpgradeProposals | null {
  const sent = nodeLists.filter((list) => list !== null);
  if (sent.length === 0) return null;
  const nodeCount = sent.length;
  const lists = sent.map(readList).filter((list) => list !== null);
  // The same chain record, field for field: validateUpgradeProposals builds every record with the same field order.
  const reports = new Map<string, { proposal: Omit<UpgradeProposal, 'implemented'>; count: number;
    implemented: number }>();
  for (const list of lists) {
    for (const { implemented, ...proposal } of list.proposals) {
      const key = JSON.stringify(proposal);
      const report = reports.get(key) ?? { proposal, count: 0, implemented: 0 };
      report.count += 1;
      report.implemented += Number(implemented);
      reports.set(key, report);
    }
  }
  const allReports = [...reports.values()];
  const proposals = allReports
    .filter((report) => hasTwoThirds(report.count, nodeCount))
    .map((report) => ({ ...report.proposal, implementedNodeCount: report.implemented,
      reportingNodeCount: report.count }));
  const counts: (number | null)[] = [...lists.map((list) => list.proposalCount),
    ...Array<null>(nodeCount - lists.length).fill(null)];
  const proposalCount = agreedNumber(counts, nodeCount);
  const listedCount = agreedNumber([...lists.map((list) => list.proposals.length),
    ...Array<null>(nodeCount - lists.length).fill(null)], nodeCount);
  const disagreement = lists.length < nodeCount || allReports.some((report) => report.count !== nodeCount)
    || counts.some((count) => count !== counts[0]);
  return { proposals, proposalCount, listedCount, comparedNodeCount: nodeCount, agreeingNodeCount: nodeLists.length,
    malformedNodeCount: nodeCount - lists.length, disagreement };
}

function agreedNumber(values: readonly (number | null)[], nodeCount: number): number | null {
  return values.find((value) => value !== null
    && hasTwoThirds(values.filter((other) => other === value).length, nodeCount)) ?? null;
}

// A list that fails the checks counts against every proposal, like one that reports none of them.
function readList(list: RawUpgradeProposalList): UpgradeProposalList | null {
  try {
    return validateUpgradeProposals(list);
  } catch (error) {
    if (error instanceof NodeApiError && error.code === 'INVALID_RESPONSE') return null;
    throw error;
  }
}
