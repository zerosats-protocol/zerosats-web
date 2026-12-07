import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

export const MAX_ENTRY_GZIP_BYTES = 60 * 1024;
// Above this the build still passes, with a warning, so the entry is slimmed before it reaches the limit (CTO,
// 2026-11-30: the entry had grown to 61,109 of 61,440 bytes).
export const WARN_ENTRY_GZIP_BYTES = 60_000;

// The warning for an entry over the warning line and within the limit; null below the line.
export function entryGzipWarning(gzipBytes, warnBytes = WARN_ENTRY_GZIP_BYTES) {
  if (gzipBytes <= warnBytes) return null;
  return `Warning: entry gzip size ${gzipBytes} bytes is over the ${warnBytes}-byte warning line `
    + `(limit ${MAX_ENTRY_GZIP_BYTES} bytes); move code out of the first page load.`;
}

export function assertEntryGzipBudget(gzipBytes, maximumBytes = MAX_ENTRY_GZIP_BYTES) {
  if (!Number.isSafeInteger(gzipBytes) || gzipBytes < 0) {
    throw new RangeError('Entry gzip size must be a nonnegative safe integer.');
  }
  if (gzipBytes > maximumBytes) {
    throw new RangeError(
      `Entry gzip size ${gzipBytes} bytes exceeds the ${maximumBytes}-byte budget.`,
    );
  }
  return gzipBytes;
}

export async function checkEntryGzipBudget(outputDirectory) {
  const assetDirectory = join(outputDirectory, 'assets');
  const entryFiles = (await readdir(assetDirectory)).filter((filename) => (
    /^index-.*\.js$/.test(filename)
  ));
  if (entryFiles.length !== 1) {
    throw new Error(`Expected one production entry bundle, found ${entryFiles.length}.`);
  }

  const entryPath = join(assetDirectory, entryFiles[0]);
  const gzipBytes = gzipSync(await readFile(entryPath)).byteLength;
  assertEntryGzipBudget(gzipBytes);
  console.log(`Entry gzip size: ${gzipBytes} bytes (warning line ${WARN_ENTRY_GZIP_BYTES}, `
    + `limit ${MAX_ENTRY_GZIP_BYTES} bytes).`);
  const warning = entryGzipWarning(gzipBytes);
  if (warning) console.warn(warning);
  return gzipBytes;
}
