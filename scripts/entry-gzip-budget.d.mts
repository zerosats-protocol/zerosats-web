export const MAX_ENTRY_GZIP_BYTES: number;
export const WARN_ENTRY_GZIP_BYTES: number;
export function assertEntryGzipBudget(gzipBytes: number, maximumBytes?: number): number;
export function entryGzipWarning(gzipBytes: number, warnBytes?: number): string | null;
export function checkEntryGzipBudget(outputDirectory: string): Promise<number>;
