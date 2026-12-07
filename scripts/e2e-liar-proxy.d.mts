import type { Server } from 'node:http';

// The proxy rewrites parsed JSON answers of any shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NodeAnswer = Record<string, any>;
export interface LieRule {
  path: RegExp;
  rewrite: (view: NodeAnswer) => boolean;
  // Answers in place of the node (commitment-404).
  respond?: (url: URL) => { status: number; view: NodeAnswer };
}
export const LIES: Record<string, LieRule | null>;
export const CONSISTENT_MODES: Set<string>;
export function otherValue(value: string): string;
export function flipSignatureByte(psbtBase64: string): string;
export function flipHexCharacter(hex: string): string;
export function withSelfListed(bytes: Buffer, self?: string, stakeId?: string): Buffer;
export function startLiarProxy(options: { listenPort: number; upstream: string; controlPort: number }):
  Promise<{ proxyServer: Server; controlServer: Server }>;
