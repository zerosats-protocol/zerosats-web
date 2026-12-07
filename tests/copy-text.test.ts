import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from '../src/format/copy-text';

const fullAddress = 'zsat1abcdefgh1234567890wxyz';

function mockFallback(result: boolean) {
  let attached = false;
  const field = {
    value: '',
    readOnly: false,
    style: { position: '', left: '' },
    select: vi.fn(),
    remove: vi.fn(() => { attached = false; }),
  };
  const append = vi.fn(() => { attached = true; });
  const execCommand = vi.fn(() => result);
  vi.stubGlobal('document', {
    createElement: vi.fn(() => field),
    body: { append },
    execCommand,
  });
  return { field, append, execCommand, isAttached: () => attached };
}

describe('copyText', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns true when clipboard writes the full value', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const fallback = mockFallback(true);

    expect(await copyText(fullAddress)).toBe(true);
    expect(writeText).toHaveBeenCalledWith(fullAddress);
    expect(fallback.append).toHaveBeenCalledTimes(0);
  });

  it('uses and removes the textarea when clipboard rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const fallback = mockFallback(true);

    expect(await copyText(fullAddress)).toBe(true);
    expect(fallback.field.value).toBe(fullAddress);
    expect(fallback.field.readOnly).toBe(true);
    expect(fallback.field.select).toHaveBeenCalledTimes(1);
    expect(fallback.execCommand).toHaveBeenCalledWith('copy');
    expect(fallback.field.remove).toHaveBeenCalledTimes(1);
    expect(fallback.isAttached()).toBe(false);
  });

  it('returns false and removes the textarea when both methods fail', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    const fallback = mockFallback(false);

    expect(await copyText(fullAddress)).toBe(false);
    expect(fallback.field.remove).toHaveBeenCalledTimes(1);
    expect(fallback.isAttached()).toBe(false);
  });

  it('uses the textarea when the clipboard API is absent', async () => {
    vi.stubGlobal('navigator', {});
    const fallback = mockFallback(true);

    expect(await copyText(fullAddress)).toBe(true);
    expect(fallback.field.value).toBe(fullAddress);
    expect(fallback.field.remove).toHaveBeenCalledTimes(1);
  });
});
