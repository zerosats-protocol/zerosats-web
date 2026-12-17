import type { ZsatNetwork } from 'zerosats-validator/consensus/params';
import { isBtcReferralMode, networkMintReferralMode } from '../mint/referral-mode';
import { hasMainnetRules } from '../node/network-kind';

// Documentation text that holds for some builds only. In the markdown:
//
//   <!-- signet-only -->
//   ...
//   <!-- /signet-only -->
//
// - signet-only: the test networks only (signet and regtest), such as their site's address (docs 2.2).
// - rehearsal-only: the rehearsal of the mainnet launch, which has its own site, keys and open functions.
// - referral-btc / referral-zsat: a build network whose MINT referral mode is "btc-10pct" (mainnet) or "zsat-note-v1"
//   (signet, and regtest by default), so each network's docs state the MINT referral its nodes run.
//
// Each marker stands alone on its line. A build that does not keep a block drops it with its markers; one that keeps
// it drops only the marker lines. Blocks do not nest, and an unclosed one stops the build. So does any other line that
// mentions a block name (B8, Fable review 2026-11-25): a marker written slightly wrong ("<!-- Signet-only -->",
// "<!--signet-only-->") is not a marker, so its block would reach the wrong build unnoticed.
const BLOCKS: Readonly<Record<string, (network: ZsatNetwork) => boolean>> = {
  'signet-only': (network) => !hasMainnetRules(network),
  'rehearsal-only': (network) => network === 'rehearsal',
  'referral-btc': (network) => isBtcReferralMode(networkMintReferralMode(network)),
  'referral-zsat': (network) => !isBtcReferralMode(networkMintReferralMode(network)),
};
const NAMES = Object.keys(BLOCKS);
const NEAR_MARKER = new RegExp(NAMES.join('|'), 'iu');

export function hasNetworkBlocks(markdownText: string): boolean {
  return markdownText.split(/\r?\n/u).some((line) => NEAR_MARKER.test(line));
}

function parseMarker(line: string): { name: string; closing: boolean } | null {
  const match = /^<!-- (\/?)([a-z-]+) -->$/u.exec(line.trim());
  return match && NAMES.includes(match[2]) ? { name: match[2], closing: match[1] === '/' } : null;
}

export function selectNetworkBlocks(markdownText: string, network: ZsatNetwork): string {
  const kept: string[] = [];
  let open: string | null = null;
  for (const [index, line] of markdownText.split(/\r?\n/u).entries()) {
    const marker = parseMarker(line);
    if (marker) {
      if (marker.closing !== (open !== null) || (marker.closing && marker.name !== open)) {
        throw new SyntaxError(`documentation line ${index + 1}: ${line.trim()} ${open === null ? 'outside' : 'inside'} `
          + `a ${open ?? marker.name} block`);
      }
      open = marker.closing ? null : marker.name;
      continue;
    }
    const near = NEAR_MARKER.exec(line);
    if (near) {
      const name = near[0].toLowerCase();
      throw new SyntaxError(`documentation line ${index + 1}: write the marker exactly as <!-- ${name} --> or `
        + `<!-- /${name} -->, alone on its line`);
    }
    if (open === null || BLOCKS[open](network)) kept.push(line);
  }
  if (open !== null) throw new SyntaxError(`documentation: <!-- ${open} --> has no <!-- /${open} -->`);
  return kept.join('\n');
}
