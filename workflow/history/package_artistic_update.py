from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import json

from PIL import Image, ImageDraw, ImageFont


site = Path("work/phase08-site")
target = Path("D:/桌面/skills/workflow demo/Local Reference Studio")
out = Path("outputs/inhabiting-perception-painterly-rendering")
files = [
    "dist/studio/index.html",
    "dist/assets/studio-spatial.css",
    "dist/assets/studio-spatial.js",
    "spatial-src/studio-spatial.mjs",
    "spatial-src/engine/hybrid-renderer.mjs",
    "spatial-src/artistic-ui.mjs",
    "spatial-src/engine/painterly.mjs",
]
manifest = {}
for name in files:
    original = target / name
    manifest[name] = {
        "before": sha256(original.read_bytes()).hexdigest() if original.is_file() else None,
        "after": sha256((site / name).read_bytes()).hexdigest(),
    }

installer = '''from argparse import ArgumentParser
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from shutil import copy2
import json
import os

here = Path(__file__).resolve().parent
parser = ArgumentParser()
parser.add_argument("--target",type=Path,default=Path("D:/桌面/skills/workflow demo/Local Reference Studio"))
target = parser.parse_args().target.resolve()
if not (target / "Start Studio.cmd").is_file():
    raise SystemExit("The selected directory does not contain the Local Reference Studio launcher.")
manifest=json.loads((here/"manifest.json").read_text(encoding="utf8"))
changes=[]
for name,info in manifest.items():
    current=(target/name).resolve()
    staged=here/"files"/name
    if not current.is_relative_to(target) or not current.parent.is_dir():
        raise SystemExit("Unexpected Studio path: "+str(current))
    digest=sha256(current.read_bytes()).hexdigest() if current.is_file() else None
    if sha256(staged.read_bytes()).hexdigest()!=info["after"]:
        raise SystemExit("A patch file failed its checksum: "+name)
    if digest==info["after"]:
        continue
    if digest!=info["before"]:
        raise SystemExit("Preserved a locally edited file. No changes were made: "+str(current))
    changes.append((name,current,staged,digest is not None))
if not changes:
    print("The painterly update is already installed.")
    raise SystemExit
backup=target/datetime.now().strftime("Painterly backup %Y%m%d-%H%M%S-%f")
for name,current,_,existed in changes:
    if existed:
        slot=backup/name
        slot.parent.mkdir(parents=True,exist_ok=True)
        copy2(current,slot)
done=[]
try:
    for name,current,staged,existed in changes:
        temporary=current.with_name("."+current.name+".painterly-staging")
        copy2(staged,temporary)
        os.replace(temporary,current)
        done.append((name,current,existed))
except OSError:
    for name,current,existed in reversed(done):
        if existed:
            copy2(backup/name,current)
        else:
            current.unlink()
    raise
print("Updated: "+str(target))
print("Backup: "+str(backup))
print("Refresh Studio with Ctrl+F5.")
'''
launcher = """@echo off
cd /d "%~dp0"
where py >nul 2>&1
if not errorlevel 1 (
  py -3 update-artistic-render.py
) else (
  python update-artistic-render.py
)
pause
"""
package = out / "Painterly Rendering Update.zip"
with ZipFile(package, "w", ZIP_DEFLATED, compresslevel=6) as archive:
    archive.writestr("Apply Painterly Update.cmd", launcher.replace("\n", "\r\n"))
    archive.writestr("update-artistic-render.py", installer)
    archive.writestr("manifest.json", json.dumps(manifest, indent=2))
    for name in files:
        archive.write(site / name, "files/" + name)
with ZipFile(package) as archive:
    assert archive.testzip() is None

panels = [
    ("Pure Composition", "pure-composition.png"),
    ("Hybrid Painting", "hybrid-painting.png"),
    ("Immersive Impressionism", "immersive-impressionism.png"),
]
font_root = Path("C:/Windows/Fonts")
large = ImageFont.truetype(font_root / "georgia.ttf", 35)
label = ImageFont.truetype(font_root / "segoeuib.ttf", 18)
description = ImageFont.truetype(font_root / "segoeui.ttf", 17)
board = Image.new("RGB", (1530, 498), "#f4f1e7")
draw = ImageDraw.Draw(board)
draw.text((20, 12), "Painterly rendering studies", font=large, fill="#263230")
draw.text((22, 57), "Same spatial geometry and view, three rendering presets", font=description, fill="#4c5a55")
for i, (heading, filename) in enumerate(panels):
    x = 20 + i * 500
    draw.text((x, 92), heading, font=label, fill="#263230")
    with Image.open(out / filename) as capture:
        board.paste(capture.convert("RGB").resize((488, 338), Image.Resampling.LANCZOS), (x, 121))
board.save(out / "painterly-preset-comparison.jpg", quality=92, subsampling=0)
