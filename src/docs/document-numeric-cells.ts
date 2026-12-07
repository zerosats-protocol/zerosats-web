// Marks table cells that hold a number (any locale's digit grouping) so the stylesheet can right-align them.
export function markNumericTableCells(html: string): string {
  return html.replace(/<(td|th)([^>]*)>([\s\S]*?)<\/\1>/gu, addNumericTableCellClass);
}

function addNumericTableCellClass(
  cell: string,
  tag: string,
  attributes: string,
  content: string,
): string {
  const cellText = content.replace(/<[^>]*>/gu, '').replaceAll('&nbsp;', ' ').trim();
  if (!isNumericTableValue(cellText)) return cell;
  const existingClass = /\bclass="([^"]*)"/u.exec(attributes)?.[1];
  const nextClass = existingClass ? `${existingClass} doc-number` : 'doc-number';
  const nextAttributes = existingClass
    ? attributes.replace(/\bclass="[^"]*"/u, `class="${nextClass}"`)
    : `${attributes} class="doc-number"`;
  return `<${tag}${nextAttributes}>${content}</${tag}>`;
}

function isNumericTableValue(value: string): boolean {
  // Digit groups use "," (en, zh, ja, ko) or "." (vi, whose decimal separator is ",").
  const numericAmount = '[+-]?(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?)';
  const numericRange = `(?:\\s*[–-]\\s*${numericAmount})?`;
  const unitSuffix = '(?:\\s*(?:%|sats?|ZSAT|sats/ZSAT|blocks?|vB))?';
  return new RegExp(`^${numericAmount}${numericRange}${unitSuffix}$`, 'iu').test(value);
}
