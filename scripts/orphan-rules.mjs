export function groupRectsIntoLines(characterRects) {
  const lines = [];
  const lineByCharacterIndex = new Map();
  characterRects.forEach((characterRect, index) => {
    if (!characterRect.rect || !characterRect.character.trim()) return;
    const matchingLine = lines.find((line) => line.rects.some((rect) => verticallyOverlaps(rect, characterRect.rect)));
    if (matchingLine) {
      addCharacterRect(matchingLine, characterRect, index);
      lineByCharacterIndex.set(index, matchingLine);
    } else {
      const line = createLine(characterRect, index);
      lines.push(line);
      lineByCharacterIndex.set(index, line);
    }
  });
  for (const [index, characterRect] of characterRects.entries()) {
    if (characterRect.rect || characterRect.character.trim()) continue;
    const previousLine = findNearbyLine(lineByCharacterIndex, index, -1, characterRects.length);
    const nextLine = findNearbyLine(lineByCharacterIndex, index, 1, characterRects.length);
    if (previousLine && nextLine && previousLine !== nextLine) continue;
    const matchingLine = previousLine ?? nextLine;
    if (matchingLine) matchingLine.characterEntries.push({ character: characterRect.character, index });
  }
  for (const line of lines) {
    line.characterEntries.sort((left, right) => left.index - right.index);
    line.characters = line.characterEntries.map((entry) => entry.character);
    delete line.characterEntries;
  }
  return lines.sort((left, right) => left.top - right.top);
}

function findNearbyLine(lineByCharacterIndex, currentIndex, direction, totalLength) {
  for (let index = currentIndex + direction; index >= 0 && index < totalLength; index += direction) {
    const line = lineByCharacterIndex.get(index);
    if (line) return line;
  }
  return null;
}

function verticallyOverlaps(firstRect, secondRect) {
  const overlapHeight = Math.min(firstRect.bottom, secondRect.bottom)
    - Math.max(firstRect.top, secondRect.top);
  const shorterHeight = Math.min(firstRect.height, secondRect.height);
  return overlapHeight >= shorterHeight * 0.5;
}

function createLine(characterRect, index) {
  return {
    top: characterRect.rect.top,
    bottom: characterRect.rect.bottom,
    left: characterRect.rect.left,
    right: characterRect.rect.right,
    width: characterRect.rect.width,
    rects: [characterRect.rect],
    characterEntries: [{ character: characterRect.character, index }],
  };
}

function addCharacterRect(line, characterRect, index) {
  const rect = characterRect.rect;
  line.top = Math.min(line.top, rect.top);
  line.bottom = Math.max(line.bottom, rect.bottom);
  line.left = Math.min(line.left, rect.left);
  line.right = Math.max(line.right, rect.right);
  line.width = line.right - line.left;
  line.rects.push(rect);
  line.characterEntries.push({ character: characterRect.character, index });
}

export function checkOrphanLine({ lastLineText, lastLineWidth, contentWidth }) {
  const cjkCharacterPattern = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\u31f0-\u31ff\uac00-\ud7af]/u;
  const punctuationPattern = /[\p{P}\p{S}\s]/u;
  const wordOrNumberPattern = /[\p{Script=Latin}]+(?:['’][\p{Script=Latin}]+)*|\p{N}+(?:[,.]\p{N}+)*%?/gu;
  const normalizedText = lastLineText.trim();
  if (!normalizedText) {
    return { failed: true, reason: 'measure-error' };
  }
  const wordsAndNumbers = normalizedText.match(wordOrNumberPattern) ?? [];
  const cjkCharacters = [...normalizedText].filter((character) => (
    cjkCharacterPattern.test(character) && !punctuationPattern.test(character)
  ));

  if (cjkCharacters.length > 0) {
    const lineUnits = cjkCharacters.length + wordsAndNumbers.length * 2;
    if (lineUnits <= 2) return { failed: true, reason: 'orphan-cjk' };
    return { failed: false, reason: null };
  }
  if (wordsAndNumbers.length === 1) {
    return { failed: true, reason: 'orphan-word' };
  }
  if (contentWidth > 0 && lastLineWidth / contentWidth < 0.2) {
    return { failed: true, reason: 'short-line' };
  }
  return { failed: false, reason: null };
}
