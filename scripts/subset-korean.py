"""Build the small web UI fallback with Python and fonttools[woff]."""
from pathlib import Path
import re
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

# Input and license from https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosanskr
# Run from the project root with the original NotoSansKR[wght].ttf as argument.
letters = set()
for path in Path("app").rglob("*.ts*"):
    if path.suffix in {".ts", ".tsx"} and ".test." not in path.name:
        letters.update(re.findall("[ㄱ-ㆎ가-힣]", path.read_text(encoding="utf-8")))
font = TTFont(sys.argv[1])
options = subset.Options()
options.hinting = False
options.name_IDs += [13, 14]
subsetter = subset.Subsetter(options=options)
subsetter.populate(text="".join(sorted(letters)))
subsetter.subset(font)
font = instantiateVariableFont(font, {"wght": 400}, inplace=True)
assert set(map(ord, letters)) <= set(font.getBestCmap())
font.flavor = "woff2"
font.save("public/fonts/dosbox-ui-ko.woff2")
print(len(letters), "Korean UI characters")

# Arbitrary account names and text input also need all modern syllables on
# browsers without a Korean system font. Leave those glyphs out of the UI font.
full = TTFont(sys.argv[1])
extra = subset.Subsetter(options=options)
extra.populate(unicodes=[*range(0x1100, 0x1200), *range(0x3130, 0x3190), *range(0xAC00, 0xD7A4)])
extra.subset(full)
full = instantiateVariableFont(full, {"wght": 400}, inplace=True)
assert set(range(0xAC00, 0xD7A4)) <= set(full.getBestCmap())
full.flavor = "woff2"
full.save("public/fonts/dosbox-hangul.woff2")
