import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';
import glossary from '../../src/i18n/glossary.json' with { type: 'json' };
import { parseArguments, scenarios } from './scenarios.mjs';
import { appEntryUrl } from './routes.mjs';
import { addScenarioFailure, describeError, resetPage } from './scenario-flow.mjs';

const options = parseArguments(process.argv.slice(2));
const viewports = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
const locales = ['en', 'zh-CN'];
const exaggerationTerms = {
  en: ['!', 'amazing', 'guaranteed', '100x', 'to the moon', 'don’t miss', 'last chance', 'surge'],
  'zh-CN': ['！', '暴涨', '稳赚', '暴富', '马上涨', '最后机会', '别错过'],
};
const deprecatedGlossaryField = ['deprecated', 'notRecommended', 'avoid', 'legacy', 'oldTerms']
  .find((field) => Object.values(glossary).some((entry) => (
    entry && typeof entry === 'object' && Object.hasOwn(entry, field)
  )));
const deprecatedTerms = deprecatedGlossaryField
  ? Object.values(glossary).flatMap((entry) => entry?.[deprecatedGlossaryField] ?? [])
  : [];

const browser = await chromium.launch({ headless: true });
const findings = [];
let screenshotCount = 0;
try {
  await mkdir(options.out, { recursive: true });
  for (const locale of locales) {
    for (const viewport of viewports) {
      for (const scenario of scenarios) {
        const fileName = `${locale}-${viewport.width}-${scenario.page}-${scenario.state}.png`;
        let context;
        let page;
        try {
          context = await browser.newContext({ viewport, locale });
          page = await context.newPage();
          await page.goto(appEntryUrl(options.baseUrl, locale, options.hashRoutes));
          const stageLabel = locale === 'en' ? 'Mock network stage' : '模拟网络阶段';
          await page.getByLabel(stageLabel).waitFor();
          await resetPage(page, locale, scenario, viewport.width, options.hashRoutes);
          await page.screenshot({ path: path.join(options.out, fileName), fullPage: true });
          screenshotCount += 1;
          const pageFindings = await inspectPage(page, locale, viewport.width, fileName);
          findings.push(...pageFindings);
        } catch (error) {
          const failedFileName = fileName.replace(/\.png$/, '-FAILED.png');
          let errorMessage = describeError(error);
          if (page) {
            try {
              await page.screenshot({
                path: path.join(options.out, failedFileName),
                fullPage: true,
              });
              screenshotCount += 1;
            } catch (screenshotError) {
              errorMessage += `; failure screenshot failed: ${describeError(screenshotError)}`;
            }
          }
          addScenarioFailure(findings, failedFileName, scenario, errorMessage);
        } finally {
          if (context) {
            try {
              await context.close();
            } catch (error) {
              const failedFileName = fileName.replace(/\.png$/, '-FAILED.png');
              let detail = `browser context close failed: ${describeError(error)}`;
              if (page) {
                try {
                  await page.screenshot({
                    path: path.join(options.out, failedFileName),
                    fullPage: true,
                  });
                  screenshotCount += 1;
                } catch (screenshotError) {
                  detail += `; failure screenshot failed: ${describeError(screenshotError)}`;
                }
              }
              addScenarioFailure(findings, failedFileName, scenario, detail);
            }
          }
        }
      }
    }
  }
  const report = {
    screenshotCount,
    routing: options.hashRoutes ? 'hash' : 'pathname',
    glossaryDeprecatedField: deprecatedGlossaryField ?? null,
    glossaryDeprecatedTermsSkipped: deprecatedGlossaryField === undefined,
    theme: 'dark only; light theme is pending per brief',
    checks: ['overflow', 'truncation', 'orange-count', 'gradient', 'emoji', 'exaggeration',
      'cjk-latin-spacing', 'button-verb-object-review', 'glossary-deprecated-terms', 'contrast',
      'keyboard-focus'],
    counts: summarizeFindings(findings),
    findings,
  };
  await writeFile(path.join(options.out, 'findings.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Screenshots: ${screenshotCount}`);
  for (const [category, count] of Object.entries(report.counts)) {
    console.log(`${category}: ${count}`);
  }
  const failedScenarios = findings.filter((item) => item.check === 'scenario-failed');
  console.log(`Failed scenarios: ${failedScenarios.length}`);
  for (const failure of failedScenarios) {
    console.log(`${failure.filename}: ${failure.detail}`);
  }
  if (deprecatedGlossaryField === undefined) {
    console.log('Glossary deprecated-term check skipped: glossary has no deprecated or avoid field.');
  }
} finally {
  await browser.close();
}

async function inspectPage(page, locale, width, fileName) {
  const focusableSelector = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'summary',
    'audio[controls]',
    'video[controls]',
    'iframe',
    '[contenteditable="true"]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');
  const results = await page.evaluate(({ localeCode, deprecatedWords, exaggeratedWords }) => {
    const findings = [];
    const add = (check, detail) => findings.push({ filename: '', check, detail });
    if (document.documentElement.scrollWidth > window.innerWidth) {
      const scrollWidth = document.documentElement.scrollWidth;
      add('horizontal-overflow', `documentElement.scrollWidth=${scrollWidth}; innerWidth=${window.innerWidth}`);
    }
    const visible = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden'
        && style.display !== 'none' && Number(style.opacity) > 0;
    };
    const allElements = [...document.querySelectorAll('body *')];
    let orangeCount = 0;
    for (const element of allElements) {
      if (!visible(element)) continue;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const formControl = element.matches('input, textarea, select, option');
      const overflowVisible = style.overflowX === 'visible' || style.overflowY === 'visible';
      const visibleText = (element.textContent ?? '').trim();
      if (visibleText && !formControl && !overflowVisible
        && element.scrollWidth > element.clientWidth && style.textOverflow !== 'ellipsis'
        && !element.matches('[data-middle-ellipsis], .sensitive-identifier')) {
        const text = visibleText.slice(0, 90);
        add('content-truncation', `${selectorOf(element)} text="${text}"`);
      }
      if (rect.top < 0 || rect.top >= window.innerHeight || rect.left >= window.innerWidth) continue;
      const orangeValues = [style.color, style.backgroundColor, style.borderColor,
        getComputedStyle(element).fill, getComputedStyle(element).stroke];
      const usesOrange = orangeValues.some((value) => /(?:#f7931a|rgb\(247,\s*147,\s*26\))/i.test(value));
      if (usesOrange) orangeCount += 1;
      const backgroundImage = style.backgroundImage;
      if (backgroundImage.includes('gradient(')) {
        add('gradient', `${selectorOf(element)} background-image=${backgroundImage}`);
      }
      const text = (element.childElementCount === 0 ? element.textContent : '').trim();
      const textWithoutArrows = text.replace(/[↗↘→←↑↓↖↙↔↕]/gu, '');
      if (textWithoutArrows && /[\p{Extended_Pictographic}\uFE0F]/u.test(textWithoutArrows)) {
        add('emoji', `${selectorOf(element)} text="${text.slice(0, 90)}"`);
      }
      if (text && localeCode === 'zh-CN') {
        for (const match of text.matchAll(/([\u3400-\u9fff])([A-Za-z0-9])|([A-Za-z0-9])([\u3400-\u9fff])/g)) {
          const start = Math.max(0, match.index - 12);
          add('cjk-latin-spacing', `${selectorOf(element)} text="${text.slice(start, match.index + 14)}"`);
        }
      }
      if (text) {
        const normalizedText = text.toLocaleLowerCase();
        const exaggerated = exaggeratedWords.some((word) => normalizedText.includes(word.toLocaleLowerCase()));
        if (exaggerated) add('exaggeration', `${selectorOf(element)} text="${text.slice(0, 120)}"`);
        for (const deprecatedWord of deprecatedWords) {
          if (deprecatedWord && text.toLocaleLowerCase().includes(deprecatedWord.toLocaleLowerCase())) {
            const snippet = text.slice(0, 100);
            add('glossary-deprecated-term', `${selectorOf(element)} term="${deprecatedWord}" text="${snippet}"`);
          }
        }
      }
      if (text && isTextNodeElement(element)) {
        const foreground = style.color;
        const background = findOpaqueBackground(element);
        if (foreground && background) {
          const ratio = calculateContrast(foreground, background);
          const fontSize = Number.parseFloat(style.fontSize);
          const largeText = fontSize >= 24 || (fontSize >= 18.66 && Number(style.fontWeight) >= 700);
          const minimum = largeText ? 3 : 4.5;
          if (ratio < minimum) {
            const snippet = text.slice(0, 72);
            add('contrast', `${selectorOf(element)} text="${snippet}" ratio=${ratio.toFixed(2)} required=${minimum}`);
          }
        }
      }
    }
    if (orangeCount > 3) add('orange-count', `first viewport visible elements using #F7931A: ${orangeCount}`);
    for (const button of document.querySelectorAll('button')) {
      if (!visible(button)) continue;
      const name = (button.getAttribute('aria-label') || button.innerText || '').trim();
      const words = localeCode === 'en' ? name.split(/\s+/).filter(Boolean) : (name.match(/[\u3400-\u9fff]/g) ?? []);
      if (words.length <= (localeCode === 'en' ? 1 : 2)) add('button-verb-object-review', `button text="${name}"`);
    }
    return findings;

    function selectorOf(element) {
      if (element.id) return `#${CSS.escape(element.id)}`;
      const classes = [...element.classList].slice(0, 2).map((name) => `.${CSS.escape(name)}`).join('');
      return `${element.tagName.toLowerCase()}${classes}`;
    }
    function isTextNodeElement(element) {
      return [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    }
    function findOpaqueBackground(element) {
      for (let current = element; current; current = current.parentElement) {
        const color = getComputedStyle(current).backgroundColor;
        const alpha = color?.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/)?.[1];
        if (color && color !== 'transparent' && (alpha === undefined || Number(alpha) === 1)) return color;
      }
      return 'rgb(0, 0, 0)';
    }
    function calculateContrast(first, second) {
      const luminance = (color) => {
        const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map((channel) => {
          const normalized = channel / 255;
          return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
        });
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      };
      const firstLuminance = luminance(first);
      const secondLuminance = luminance(second);
      return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05);
    }
  }, {
    localeCode: locale,
    deprecatedWords: deprecatedTerms.map((term) => term[locale] ?? term),
    exaggeratedWords: exaggerationTerms[locale],
  });
  const focusableCount = await page.locator(focusableSelector).evaluateAll((elements) => (
    elements.filter((element) => {
      const style = getComputedStyle(element);
      return element.getClientRects().length > 0
        && style.visibility !== 'hidden'
        && style.display !== 'none'
        && element.tabIndex >= 0;
    }).length
  ));
  await page.evaluate(() => document.body.focus());
  const focusOrder = [];
  const focusedElements = [];
  for (let step = 0; step < 30; step += 1) {
    await page.keyboard.press('Tab');
    focusedElements.push(await page.evaluate((selector) => {
      const element = document.activeElement;
      if (!element || element === document.body) return { role: 'body', name: '', focusVisible: false,
        inViewport: true, inDialog: false, dialogOpen: false, key: 'body:', target: 'body' };
      const style = getComputedStyle(element);
      const name = (element.getAttribute('aria-label') || element.innerText || element.textContent || '')
        .trim().slice(0, 100);
      const role = element.getAttribute('role') || element.tagName.toLowerCase();
      const rect = element.getBoundingClientRect();
      const focusables = [...document.querySelectorAll(selector)];
      const focusableIndex = focusables.indexOf(element);
      const key = element.id
        ? `${role}:#${element.id}`
        : `${role}:${focusableIndex}:${name}`;
      return {
        role,
        name,
        focusVisible: style.outlineStyle !== 'none' && style.outlineWidth !== '0px'
          || style.boxShadow !== 'none',
        inViewport: rect.width > 0 && rect.height > 0,
        inDialog: Boolean(element.closest('[role="dialog"]')),
        dialogOpen: [...document.querySelectorAll('[role="dialog"]')].some((dialog) => {
          const dialogStyle = getComputedStyle(dialog);
          return dialog.getClientRects().length > 0
            && dialogStyle.visibility !== 'hidden'
            && dialogStyle.display !== 'none';
        }),
        key,
        target: element.id ? `#${element.id}` : element.tagName.toLowerCase(),
      };
    }), focusableSelector);
  }
  for (const element of focusedElements) {
    focusOrder.push({ role: element.role, name: element.name });
  }
  const pageFocusSegments = [];
  let pageFocusSegment = [];
  for (const element of focusedElements) {
    if (element.dialogOpen || element.inDialog) {
      if (pageFocusSegment.length > 0) pageFocusSegments.push(pageFocusSegment);
      pageFocusSegment = [];
      continue;
    }
    pageFocusSegment.push(element);
  }
  if (pageFocusSegment.length > 0) pageFocusSegments.push(pageFocusSegment);
  const trapCycle = pageFocusSegments
    .map((segment) => findNonDialogFocusTrap(segment, focusableCount))
    .find(Boolean);
  const keyboardFindings = [];
  if (trapCycle) {
    keyboardFindings.push({ filename: fileName, check: 'keyboard-focus-trap',
      detail: `focus cycles through ${trapCycle.length} of ${focusableCount} focusable elements outside role=dialog` });
  }
  for (const item of focusedElements) {
    if (item.role === 'body' || !item.inViewport) continue;
    if (!item.focusVisible) keyboardFindings.push({ filename: fileName, check: 'keyboard-focus-indicator',
      detail: `${item.target} (${item.key}) has no outline or box-shadow` });
    if (!item.inViewport) keyboardFindings.push({ filename: fileName, check: 'keyboard-focus-not-visible',
      detail: `${item.target} (${item.key}) is outside visible geometry` });
  }
  return results.map((finding) => ({ ...finding, filename: fileName }))
    .concat(keyboardFindings, [{ filename: fileName, check: 'keyboard-focus-order', detail: focusOrder }]);
}

function findNonDialogFocusTrap(focusedElements, pageFocusableCount) {
  for (let cycleLength = 1; cycleLength <= Math.floor(focusedElements.length / 2); cycleLength += 1) {
    if (cycleLength >= pageFocusableCount) continue;
    const cycleStart = focusedElements.length - cycleLength * 2;
    const previousCycle = focusedElements.slice(cycleStart, cycleStart + cycleLength);
    const repeatedCycle = focusedElements.slice(cycleStart + cycleLength);
    const isRepeated = previousCycle.every((element, index) => (
      element.key === repeatedCycle[index].key
    ));
    const isDialogCycle = repeatedCycle.every((element) => element.inDialog);
    if (isRepeated && !isDialogCycle) return repeatedCycle;
  }
  return null;
}

function summarizeFindings(items) {
  return items.reduce((counts, item) => {
    counts[item.check] = (counts[item.check] ?? 0) + 1;
    return counts;
  }, {});
}
