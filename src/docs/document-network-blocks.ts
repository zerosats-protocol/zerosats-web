import type { ZsatNetwork } from 'zerosats-validator/consensus/params';

// Documentation text for the test networks only, such as where to get signet coins (docs 2.1). In the markdown:
//
//   <!-- signet-only -->
//   ...
//   <!-- /signet-only -->
//
// Each marker stands alone on its line. A mainnet build drops the block with its markers; signet and regtest keep the
// text and drop only the marker lines. Blocks do not nest, and an unclosed one stops the build. So does any other line
// that mentions signet-only (B8, Fable review 2026-11-25): a marker written slightly wrong ("<!-- Signet-only -->",
// "<!--signet-only-->") is not a marker, so its block would reach a mainnet build unnoticed.
const OPEN_MARKER = '<!-- signet-only -->';
const CLOSE_MARKER = '<!-- /signet-only -->';

const NEAR_MARKER = /signet-only/iu;

export function hasNetworkBlocks(markdownText: string): boolean {
  return markdownText.split(/\r?\n/u).some((line) => NEAR_MARKER.test(line));
}

export function selectNetworkBlocks(markdownText: string, network: ZsatNetwork): string {
  const kept: string[] = [];
  let insideBlock = false;
  for (const [index, line] of markdownText.split(/\r?\n/u).entries()) {
    if (isMarker(line)) {
      const marker = line.trim();
      if ((marker === OPEN_MARKER) === insideBlock) {
        throw new SyntaxError(`documentation line ${index + 1}: ${marker} ${insideBlock ? 'inside' : 'outside'} `
          + 'a signet-only block');
      }
      insideBlock = !insideBlock;
      continue;
    }
    if (NEAR_MARKER.test(line)) {
      throw new SyntaxError(`documentation line ${index + 1}: write the marker exactly as ${OPEN_MARKER} or `
        + `${CLOSE_MARKER}, alone on its line`);
    }
    if (!insideBlock || network !== 'mainnet') kept.push(line);
  }
  if (insideBlock) throw new SyntaxError(`documentation: ${OPEN_MARKER} has no ${CLOSE_MARKER}`);
  return kept.join('\n');
}

function isMarker(line: string): boolean {
  const marker = line.trim();
  return marker === OPEN_MARKER || marker === CLOSE_MARKER;
}
