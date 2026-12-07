// These pages make sense before the first node answer; the others would show the sample snapshot as real data.
const PAGES_WITHOUT_NODE_DATA = new Set(['docs', 'tribute', 'settings', 'status']);

export function needsNodeData(pageName: string): boolean {
  return !PAGES_WITHOUT_NODE_DATA.has(pageName);
}
