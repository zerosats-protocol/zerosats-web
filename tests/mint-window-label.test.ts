import { describe, expect, it } from 'vitest';
import { formatMintWindow } from '../src/components/MintProgress';
import { mintParameters } from '../src/node/network-params';

describe('network mint window labels', () => {
  it('shows the signet duration as 144 blocks and about one day', () => {
    const blocks = mintParameters('signet').durationBlocks;
    const translate = (key: string, values?: Record<string, string | number>) => {
      if (key === 'mint.windowDays') return `约 ${values?.days} 天`;
      if (key === 'mint.windowHours') return `约 ${values?.hours} 小时`;
      return key;
    };

    expect(blocks).toBe(144);
    expect(formatMintWindow(blocks, 'zh-CN', translate)).toBe('约 1 天');
  });
});
