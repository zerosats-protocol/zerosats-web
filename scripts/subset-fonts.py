from __future__ import annotations
import hashlib, json, re, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / 'src' / 'fonts'
ASSETS = FONTS / 'assets'
URL_CACHE_PATH = FONTS / 'download-map.json'
URL_CACHE = json.loads(URL_CACHE_PATH.read_text()) if URL_CACHE_PATH.exists() else {}
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
FONTS.mkdir(parents=True, exist_ok=True)
ASSETS.mkdir(parents=True, exist_ok=True)


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=60) as response:
        return response.read()


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for nested in value.values():
            yield from strings(nested)
    elif isinstance(value, list):
        for nested in value:
            yield from strings(nested)


def used_chars(paths):
    chars = set()
    for path in paths:
        for value in strings(json.loads(path.read_text())):
            chars.update(value)
    return chars


def parse_face_blocks(css: str):
    for block in re.findall(r'@font-face\s*\{([^}]+)\}', css, re.S):
        src = re.search(r'url\(([^)]+)\)', block)
        family = re.search(r"font-family:\s*'([^']+)'", block)
        weight = re.search(r'font-weight:\s*([^;]+)', block)
        unicode_range = re.search(r'unicode-range:\s*([^;]+)', block)
        if src and family and weight:
            yield {'src': src.group(1), 'family': family.group(1), 'weight': weight.group(1).strip(), 'range': unicode_range.group(1).strip() if unicode_range else None}


def matches(cp: int, descriptor: str | None) -> bool:
    if not descriptor:
        return False
    for token in descriptor.split(','):
        token = token.strip().upper().replace('U+', '')
        if '?' in token:
            low = int(token.replace('?', '0'), 16)
            high = int(token.replace('?', 'F'), 16)
        elif '-' in token:
            a, b = token.split('-', 1)
            low, high = int(a, 16), int(b, 16)
        else:
            low = high = int(token, 16)
        if low <= cp <= high:
            return True
    return False


def download_subset_faces(family_query: str, family_name: str, chars: set[str], css_path: Path, asset_prefix: str):
    css_url = 'https://fonts.googleapis.com/css2?family=' + family_query + '&display=swap'
    faces = list(parse_face_blocks(get(css_url).decode('utf8')))
    # Each weight is subset on its own: a family loaded at 400 and 700 needs both faces for every character.
    selected = []
    for weight in dict.fromkeys(face['weight'] for face in faces):
        remaining = {ord(ch) for ch in chars}
        for face in faces:
            if face['weight'] == weight and any(matches(cp, face['range']) for cp in remaining):
                selected.append(face)
                remaining = {cp for cp in remaining if not matches(cp, face['range'])}
        if remaining:
            print(f'Warning: {len(remaining)} glyphs unsupported by {family_name} {weight}')
    css_lines = []
    urls = list(dict.fromkeys(face['src'] for face in selected))
    def local_asset(url):
        if url in URL_CACHE and (ASSETS / URL_CACHE[url]).exists():
            return url, URL_CACHE[url]
        data = get(url)
        digest = hashlib.sha256(data).hexdigest()[:12]
        filename = f'{asset_prefix}-{digest}.woff2'
        (ASSETS / filename).write_bytes(data)
        return url, filename
    with ThreadPoolExecutor(max_workers=6) as pool:
        local_assets = dict(pool.map(local_asset, urls))
    URL_CACHE.update(local_assets)
    URL_CACHE_PATH.write_text(json.dumps(URL_CACHE, indent=2) + '\n')
    for face in selected:
        filename = local_assets[face['src']]
        css_lines.append('\n'.join([
            '@font-face {',
            f"  font-family: '{family_name}';",
            '  font-style: normal;',
            f"  font-weight: {face['weight']};",
            '  font-display: swap;',
            f"  src: url('./assets/{filename}') format('woff2');",
            *( [f"  unicode-range: {face['range']};"] if face['range'] else [] ),
            '}',
        ]))
    css_path.write_text('\n'.join(css_lines) + '\n')
    print(f'{css_path.relative_to(ROOT)}: {len(selected)} subset faces, {len(urls)} local font files')


en = ROOT / 'src' / 'i18n' / 'en.json'
for locale, family in [('zh-CN', 'Noto Sans SC'), ('zh-TW', 'Noto Sans TC'), ('ja', 'Noto Sans JP'), ('ko', 'Noto Sans KR')]:
    locale_file = ROOT / 'src' / 'i18n' / f'{locale}.json'
    chars = used_chars([en, locale_file])
    encoded = family.replace(' ', '+') + ':wght@400..700'
    download_subset_faces(encoded, family, chars, FONTS / f'{locale}.css', f'{locale.lower()}')

common_chars = {ch for ch in used_chars([ROOT / 'src' / 'i18n' / f'{locale}.json' for locale in ['en', 'zh-CN', 'zh-TW', 'ko', 'ja', 'vi']])
                if ord(ch) <= 0x024F or 0x2000 <= ord(ch) <= 0x206F or 0x20A0 <= ord(ch) <= 0x20CF}
for family, query, prefix in [
    ('Titillium Web', 'Titillium+Web:wght@400;700', 'titillium'),
    ('JetBrains Mono', 'JetBrains+Mono:wght@400..700', 'jetbrains'),
    ('Noto Sans', 'Noto+Sans:wght@400..700', 'noto-sans'),
]:
    download_subset_faces(query, family, common_chars, FONTS / f'{prefix}.css', prefix)

(ROOT / 'src' / 'fonts' / 'licenses.txt').write_text('''Font licensing\n\nTitillium Web, JetBrains Mono, and Noto Sans families are distributed under the SIL Open Font License 1.1.\nSource: https://openfontlicense.org/\nFont binaries are included as local, character-subsetted WOFF2 assets.\n''')
