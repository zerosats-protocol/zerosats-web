import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function readRegtestDebugLogTail(datadir: string) {
  if (!datadir) return { lines: '' };
  try {
    const log = await readFile(join(datadir, 'regtest', 'debug.log'), 'utf8');
    return { lines: log.split('\n').slice(-200).join('\n') };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { lines: '' };
    throw error;
  }
}
