import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseExtraSignetOrigins } from '../src/node/network-config';

// The production build checks WEB_VALIDATOR_REF against the linked archive's commit marker.
const linkedValidatorCommit = readFileSync(join(dirname(realpathSync('node_modules/zerosats-validator')),
  '.zsat-validator-commit'), 'utf8').trim();

describe('extra signet signing origins', () => {
  it('parses a comma list of bare origins for signet builds', () => {
    expect(parseExtraSignetOrigins('https://203.0.113.7:8443, https://test.example', 'signet'))
      .toEqual(['https://203.0.113.7:8443', 'https://test.example']);
    expect(parseExtraSignetOrigins(undefined, 'signet')).toEqual([]);
    expect(parseExtraSignetOrigins('', 'mainnet')).toEqual([]);
  });

  it('refuses the variable outside signet and anything that is not a bare https origin', () => {
    expect(() => parseExtraSignetOrigins('http://203.0.113.7', 'mainnet')).toThrow('only in signet and rehearsal builds');
    expect(() => parseExtraSignetOrigins('http://203.0.113.7', 'regtest')).toThrow('only in signet and rehearsal builds');
    expect(() => parseExtraSignetOrigins('https://203.0.113.7/path', 'signet')).toThrow('not a bare https origin');
    expect(() => parseExtraSignetOrigins('http://203.0.113.7', 'signet')).toThrow('not a bare https origin');
  });

  it('lets the rehearsal name its own site, and no other network\'s', () => {
    expect(parseExtraSignetOrigins('https://rehearsal.example', 'rehearsal')).toEqual(['https://rehearsal.example']);
    for (const other of ['https://zerosats.com', 'https://www.zerosats.com', 'https://signet.zerosats.com']) {
      expect(() => parseExtraSignetOrigins(other, 'rehearsal')).toThrow('an origin of its own');
    }
    expect(() => parseExtraSignetOrigins('http://rehearsal.example', 'rehearsal')).toThrow('not a bare https origin');
  });

  it('makes a rehearsal production build without an origin fail', () => {
    const { ZSAT_EXTRA_SIGNET_ORIGINS: _unset, ...env } = process.env;
    const result = spawnSync(process.execPath, ['scripts/build.mjs', join(tmpdir(), 'zsat-never-built')], {
      encoding: 'utf8', env: { ...env, VITE_ZSAT_NETWORK: 'rehearsal', WEB_VALIDATOR_REF: linkedValidatorCommit },
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('A rehearsal build requires ZSAT_EXTRA_SIGNET_ORIGINS');
  });

  it('makes a mainnet production build fail when the variable is set', () => {
    const outDir = join(mkdtempSync(join(tmpdir(), 'zsat-origin-build-')), 'dist');
    const result = spawnSync(process.execPath, ['scripts/build.mjs', outDir], {
      encoding: 'utf8',
      env: {
        ...process.env,
        VITE_ZSAT_NETWORK: 'mainnet',
        WEB_VALIDATOR_REF: linkedValidatorCommit,
        ZSAT_EXTRA_SIGNET_ORIGINS: 'http://203.0.113.7',
      },
    });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain('ZSAT_EXTRA_SIGNET_ORIGINS is allowed only in signet and rehearsal builds');
  }, 120_000);
});

describe('signing origin check', () => {
  it('opens the rehearsal wallet on the site its build names and nowhere else', async () => {
    vi.stubEnv('VITE_ZSAT_EXTRA_SIGNET_ORIGINS', 'https://rehearsal.example');
    vi.resetModules();
    const { expectedSigningOrigins, isAllowedSigningOrigin } = await import('../src/node/official-origin');
    expect(isAllowedSigningOrigin('https://rehearsal.example', 'rehearsal')).toBe(true);
    expect(isAllowedSigningOrigin('https://zerosats.com', 'rehearsal')).toBe(false);
    expect(isAllowedSigningOrigin('https://rehearsal.example', 'mainnet')).toBe(false);
    expect(expectedSigningOrigins('rehearsal')).toEqual(['https://rehearsal.example']);
    vi.unstubAllEnvs();
    vi.resetModules();
    const unnamed = await import('../src/node/official-origin');
    expect(unnamed.isAllowedSigningOrigin('https://rehearsal.example', 'rehearsal')).toBe(false);
  });

  it('follows the validator origin rules per network', async () => {
    const { isAllowedSigningOrigin } = await import('../src/node/official-origin');
    expect(isAllowedSigningOrigin('https://zerosats.com', 'mainnet')).toBe(true);
    expect(isAllowedSigningOrigin('https://203.0.113.7', 'mainnet')).toBe(false);
    expect(isAllowedSigningOrigin('http://127.0.0.1:4273', 'regtest')).toBe(true);
    expect(isAllowedSigningOrigin('http://192.168.0.20:4273', 'regtest')).toBe(true);
    expect(isAllowedSigningOrigin('http://203.0.113.7', 'regtest')).toBe(false);
    // No ZSAT_EXTRA_SIGNET_ORIGINS in unit tests: an unlisted signet host is refused.
    expect(isAllowedSigningOrigin('https://203.0.113.7', 'signet')).toBe(false);
  });
});
