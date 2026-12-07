"""Subset STIX Two Math to the characters of the docs formulas and rename it (SIL OFL 1.1: a modified font must not use the original
name). Keeps the OpenType MATH table so Chromium can stretch delimiters on systems without a math font.

Usage: python3 scripts/subset-math-font.py /System/Library/Fonts/Supplemental/STIXTwoMath.otf
"""
from __future__ import annotations
import hashlib
import subprocess
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'src' / 'fonts' / 'assets'
FAMILY = 'Zerosats Math'


def formula_text() -> str:
    """Every character the docs formulas render to (scripts/math-font-chars.mjs)."""
    return subprocess.run(['node', 'scripts/math-font-chars.mjs'], cwd=ROOT, check=True, capture_output=True,
                          text=True).stdout


def rename(font: TTFont) -> None:
    names = {1: FAMILY, 2: 'Regular', 3: f'{FAMILY} Regular (subset of STIX Two Math)', 4: f'{FAMILY} Regular',
             6: FAMILY.replace(' ', '') + '-Regular', 16: FAMILY, 17: 'Regular'}
    table = font['name']
    table.names = [record for record in table.names if record.nameID not in names]
    for name_id, value in names.items():
        table.setName(value, name_id, 3, 1, 0x409)
        table.setName(value, name_id, 1, 0, 0)


def main(source: str) -> None:
    options = subset.Options()
    options.layout_features = ['*']
    options.flavor = 'woff'
    options.name_IDs = ['*']
    font = subset.load_font(source, options)
    subsetter = subset.Subsetter(options)
    # The MATH table closure keeps the size variants and assembly parts of the stretchy delimiters.
    subsetter.populate(text=formula_text())
    subsetter.subset(font)
    if 'MATH' not in font:
        raise SystemExit('the subset lost its MATH table')
    rename(font)
    target = ASSETS / 'zerosats-math.woff'
    subset.save_font(font, str(target), options)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()[:12]
    final = ASSETS / f'zerosats-math-{digest}.woff'
    target.rename(final)
    print(final.relative_to(ROOT), final.stat().st_size)


if __name__ == '__main__':
    main(sys.argv[1])
