"""Checks the screenshots of the examples (docs/assets/examples/<name>.jpg and <name>-dark.jpg, written by
scripts/screenshots.mjs), as committed: no network, only the files.

Each picture: a whole JPEG (not cut short), of the size the script takes, not mostly one flat colour (a page taken
before it rendered, a grey veil, an empty state), the light one light, the dark one clearly darker than its light
twin. Each card of docs/examples/_cards/ finds its two pictures, and each example page (scripts/example_pages.py) its
screenshot.

    python3 scripts/check_screenshots.py    # needs Pillow
"""
import re
import sys
from pathlib import Path

from PIL import Image, ImageStat

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / 'docs/assets/examples'
SIZE = (1200, 750)            # VIEWPORT of scripts/screenshots.mjs
MOST_FLAT_ROWS = 0.5          # the same thresholds as scripts/screenshots.mjs
MOST_ONE_COLOUR = 0.97
LIGHT_AT_LEAST = 150          # mean lightness, 0-255
DARKER_BY = 90                # a dark picture whose app keeps its own frame light (playground) is still far darker
# The examples of the outputs show the preview of a card or an email, which keeps the light colours of its app in the
# dark playground (scripts/screenshots.mjs checks that the playground around it is dark): less darker as a whole
PREVIEWS = 'outputs-'
PREVIEWS_DARKER_BY = 60


def problems_of(path):
    """What is wrong with a picture, and its mean lightness (None when it cannot be read)"""
    if not path.read_bytes().endswith(b'\xff\xd9'):
        return ['the JPEG is cut short (no end marker)'], None
    image = Image.open(path)
    if image.size != SIZE:
        return [f'{image.size[0]}x{image.size[1]}, not {SIZE[0]}x{SIZE[1]}'], None
    grey = image.convert('L')
    width, height = grey.size
    pixels = grey.load()
    rows = range(0, height, 2)
    flat = 0
    for y in rows:
        row = [pixels[x, y] for x in range(0, width, 2)]
        flat += max(row) - min(row) < 12
    problems = []
    if flat / len(rows) > MOST_FLAT_ROWS:
        problems.append(f'{flat / len(rows):.0%} of its rows are one flat colour: not rendered, veiled or empty')
    histogram = grey.reduce(4).histogram()
    buckets = [sum(histogram[i:i + 8]) for i in range(0, 256, 8)]
    if max(buckets) / sum(buckets) > MOST_ONE_COLOUR:
        problems.append(f'{max(buckets) / sum(buckets):.0%} of it is one colour')
    return problems, ImageStat.Stat(grey).mean[0]


def main():
    errors = []
    pictures = sorted(FOLDER.glob('*.jpg'))
    lightness = {}
    for path in pictures:
        problems, mean = problems_of(path)
        errors += [f'{path.name}: {problem}' for problem in problems]
        if mean is not None:
            lightness[path.name] = mean
    for name, mean in lightness.items():
        if name.endswith('-dark.jpg'):
            light = name.replace('-dark.jpg', '.jpg')
            margin = PREVIEWS_DARKER_BY if name.startswith(PREVIEWS) else DARKER_BY
            if light in lightness and mean > lightness[light] - margin:
                errors.append(f'{name}: not dark (mean lightness {mean:.0f}, {lightness[light]:.0f} for {light})')
        else:
            if mean < LIGHT_AT_LEAST:
                errors.append(f'{name}: not light (mean lightness {mean:.0f})')
    names = {path.name for path in pictures}
    for name in names:
        twin = name.replace('-dark.jpg', '.jpg') if name.endswith('-dark.jpg') else name.replace('.jpg', '-dark.jpg')
        if twin not in names:
            errors.append(f'{name}: no twin {twin}')
    for card in sorted((ROOT / 'docs/examples/_cards').glob('*.md')):
        for picture in re.findall(r'assets/examples/([\w.-]+\.jpg)', card.read_text()):
            if picture not in names:
                errors.append(f'{card.name}: {picture} is missing')
    sys.path.insert(0, str(ROOT / 'scripts'))
    from example_pages import PAGES
    for page, (_, picture, _, _) in sorted(PAGES.items()):
        if not (ROOT / 'docs/assets' / picture).is_file():
            errors.append(f'{page}: docs/assets/{picture} is missing')
    for error in errors:
        print(error, file=sys.stderr)
    print(f'{len(pictures)} screenshots checked, {len(errors)} problem(s)')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
