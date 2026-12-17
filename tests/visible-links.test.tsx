import { describe, expect, it } from 'vitest';
import type { VNode } from 'preact';
import { SiteFooter } from '../src/components/SiteFooter';
import { TermExplanation } from '../src/components/TermExplanation';
import { renderReferenceChapter } from '../src/docs/document-renderer';
import { GLOSSARY_SECTION_ID } from '../src/docs/glossary-anchor';

// Pages the footer may lead to: each one renders its own content.
const PAGES_WITH_CONTENT = ['home', 'node', 'docs', 'referral', 'status'];

function collectVNodes(node: unknown, found: VNode[] = []): VNode[] {
  if (Array.isArray(node)) {
    node.forEach((child) => collectVNodes(child, found));
    return found;
  }
  if (!node || typeof node !== 'object' || !('props' in node)) return found;
  const vnode = node as VNode<{ children?: unknown }>;
  found.push(vnode);
  if (typeof vnode.type === 'function') {
    collectVNodes((vnode.type as (props: unknown) => unknown)(vnode.props), found);
  }
  collectVNodes(vnode.props.children, found);
  return found;
}

describe('visible links lead to pages with content', () => {
  it('lists only footer links whose page has content', () => {
    const targets: string[] = [];
    const footer = SiteFooter({
      locale: 'en', t: (key) => key, navigate: (page) => targets.push(page),
      artifactHash: 'a'.repeat(64), nodeOnline: true,
    });
    const nodes = collectVNodes(footer);
    nodes.forEach((node) => {
      const props = node.props as { onClick?: (event: { preventDefault: () => void }) => void };
      if (node.type === 'button' && props.onClick && !(node.props as { class?: string }).class?.includes('hash')) {
        props.onClick({ preventDefault: () => {} });
      }
    });
    expect(targets).toEqual(['node', 'docs', 'referral', 'status']);
    expect(targets.every((target) => PAGES_WITH_CONTENT.includes(target))).toBe(true);
    const labels = JSON.stringify(nodes.map((node) => (node.props as { label?: string }).label ?? ''));
    expect(labels).not.toContain('common.bugBounty');
    expect(labels).not.toContain('common.source');
    expect(labels).not.toContain('common.avoidScams');
  });

  it('points glossary links at the glossary section the reference chapter renders', () => {
    const view = TermExplanation({ term: 'lot', locale: 'en', t: (key) => key });
    const link = collectVNodes(view).find((node) => node.type === 'a');
    expect((link?.props as { href?: string }).href).toBe('/en/docs/reference#9-2');
    expect(renderReferenceChapter('en', '2026-11-10', 1)).toContain(`<section id="${GLOSSARY_SECTION_ID}"`);
    expect(renderReferenceChapter('zh-CN', '2026-11-10', 1)).toContain(`<section id="${GLOSSARY_SECTION_ID}"`);
  });
});
