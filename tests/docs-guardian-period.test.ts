import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  EMERGENCY_THRESHOLD_BPS,
  MIN_VALID_NODES_TO_LOCK_IN,
  NETWORK_UPGRADE_PARAMETERS,
  NORMAL_THRESHOLD_BPS,
  UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT,
  UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START,
} from 'zerosats-validator/consensus/params';
import { renderDocumentMarkdown } from '../src/docs/markdown-documents';
import { DOCUMENT_LOCALES } from '../src/docs/document-formatting';

const contentRoot = resolve(process.cwd(), 'content/docs');
const GUARDIAN_PLACEHOLDERS = [
  '{{const:UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT}}',
  '{{const:UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START}}',
  '{{const:MIN_VALID_NODES_TO_LOCK_IN}}',
  '{{bps:NORMAL_THRESHOLD_BPS}}',
  '{{bps:EMERGENCY_THRESHOLD_BPS}}',
];

async function ruleChangesSection(locale: string): Promise<string> {
  const chapter = await readFile(resolve(contentRoot, locale, '08-risks.md'), 'utf8');
  const start = chapter.indexOf('## 8.8 ');
  const next = chapter.indexOf('\n## ', start + 1);
  return next === -1 ? chapter.slice(start) : chapter.slice(start, next);
}

// Docs 8.8 discloses the upgrade guardian period.
describe('documentation 8.8: upgrade guardian period', () => {
  it('uses the mainnet and signet upgrade parameters the validator enforces', () => {
    for (const network of ['mainnet', 'signet'] as const) {
      const parameters = NETWORK_UPGRADE_PARAMETERS[network];
      expect(parameters.guardianEnabled).toBe(true);
      expect(parameters.guardianBlocksAfterSoldOut).toBe(UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT);
      expect(parameters.guardianMaxBlocksFromStart).toBe(UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START);
      expect(parameters.minValidNodesToLockIn).toBe(MIN_VALID_NODES_TO_LOCK_IN);
    }
    expect(UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT).toBe(26_280);
    expect(UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START).toBe(78_840);
    expect(MIN_VALID_NODES_TO_LOCK_IN).toBe(10);
    expect(NORMAL_THRESHOLD_BPS).toBe(9_000);
    expect(EMERGENCY_THRESHOLD_BPS).toBe(7_500);
  });

  it('writes every guardian number as a validator constant in all six languages', async () => {
    for (const locale of DOCUMENT_LOCALES) {
      const section = await ruleChangesSection(locale);
      for (const placeholder of GUARDIAN_PLACEHOLDERS) expect(section).toContain(placeholder);
      expect(section).toContain('OUTDATED');
      expect(section).toContain('[!WARNING]');
      expect(section).not.toMatch(/\b\d{1,3}(?:,\d{3})+\b/u);
    }
  });

  it('renders the constants in English and no longer claims nobody can change the rules', async () => {
    const section = await ruleChangesSection('en');
    const html = renderDocumentMarkdown(section, 'en');
    expect(html).toContain('data-constant="UPGRADE_GUARDIAN_BLOCKS_AFTER_SOLD_OUT">26,280</a>');
    expect(html).toContain('data-constant="UPGRADE_GUARDIAN_MAX_BLOCKS_FROM_START">78,840</a>');
    expect(html).toContain('data-constant="MIN_VALID_NODES_TO_LOCK_IN">10</a>');
    expect(html).toContain('90%');
    expect(html).toContain('75%');
    expect(section).not.toContain('No person can change the rules unilaterally');
    expect(section).toContain('After the guardian period, no single party can change the rules.');
  });

  it('points 0.4, 1.4 and the 1.7 note at 8.8 in all six languages', async () => {
    for (const locale of DOCUMENT_LOCALES) {
      const abstract = await readFile(resolve(contentRoot, locale, '00-abstract.md'), 'utf8');
      const principles = await readFile(resolve(contentRoot, locale, '01-principles.md'), 'utf8');
      const section04 = abstract.slice(abstract.indexOf('## 0.4'), abstract.indexOf('## 0.5'));
      const section14 = principles.slice(principles.indexOf('## 1.4'), principles.indexOf('## 1.5'));
      const note17 = principles.slice(principles.indexOf('> [!NOTE]'));
      expect(section04).toContain('8.8');
      expect(section14).toContain('8.8');
      expect(section14).toContain('OUTDATED');
      expect(note17).toContain('8.8');
    }
  });
});
