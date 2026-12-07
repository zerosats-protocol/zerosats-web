export function contrastRatio(foreground, background) {
  const luminance = (color) => {
    const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number);
    const linear = channels.map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

export function findCjkLatinSpacingIssues(text) {
  const issues = [];
  const pattern = /([\u3400-\u9fff])([A-Za-z0-9])|([A-Za-z0-9])([\u3400-\u9fff])/g;
  for (const match of text.matchAll(pattern)) {
    issues.push({ index: match.index, text: match[0] });
  }
  return issues;
}

export function containsEmoji(text) {
  const textWithoutArrows = text.replace(/[↗↘→←↑↓↖↙↔↕]/gu, '');
  return /[\p{Extended_Pictographic}\uFE0F]/u.test(textWithoutArrows);
}
