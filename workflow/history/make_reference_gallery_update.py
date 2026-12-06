from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED
import json


source = Path("work/phase08-site")
destination = Path("D:/桌面/skills/workflow demo/Local Reference Studio")
outputs = Path("outputs/inhabiting-perception-reference-translation")
files = [
    "dist/studio/index.html",
    "dist/assets/composition-review.css",
    "dist/assets/studio-spatial.js",
    "dist/assets/studio.js",
    "spatial-src/composition-review.mjs",
    "spatial-src/studio-spatial.mjs",
]
installer = '''from argparse import ArgumentParser
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from shutil import copy2
import json
import os

here = Path(__file__).resolve().parent
parser = ArgumentParser()
parser.add_argument("--target", type=Path, default=Path("D:/桌面/skills/workflow demo/Local Reference Studio"))
target = parser.parse_args().target.resolve()
manifest = json.loads((here / "manifest.json").read_text(encoding="utf8"))
pending = []
for name, data in manifest.items():
    current = (target / name).resolve()
    staged = here / "files" / name
    if not current.is_relative_to(target) or not current.is_file():
        raise SystemExit("Missing expected Studio file: " + str(current))
    digest = sha256(current.read_bytes()).hexdigest()
    if sha256(staged.read_bytes()).hexdigest() != data["updated"]:
        raise SystemExit("The extracted patch failed its checksum: " + name)
    if digest == data["updated"]:
        continue
    if digest not in data["accepted"]:
        raise SystemExit("Preserved a locally edited file. No changes made: " + str(current))
    pending.append((name, current, staged))
if not pending:
    print("The Composition references update is already installed.")
    raise SystemExit
backup = target / datetime.now().strftime("Gallery backup %Y%m%d-%H%M%S-%f")
for name, current, _ in pending:
    saved = backup / name
    saved.parent.mkdir(parents=True, exist_ok=True)
    copy2(current, saved)
replaced = []
try:
    for name, current, staged in pending:
        temporary = current.with_name("." + current.name + ".gallery-update")
        copy2(staged, temporary)
        os.replace(temporary, current)
        replaced.append((name, current))
except OSError:
    for name, current in reversed(replaced):
        copy2(backup / name, current)
    raise
print("Updated: " + str(target))
print("Backup: " + str(backup))
print("Refresh Studio with Ctrl+F5.")
'''
launcher = """@echo off
cd /d "%~dp0"
where py >nul 2>&1
if not errorlevel 1 (
  py -3 update-gallery.py
) else (
  python update-gallery.py
)
pause
"""
with ZipFile(outputs / "Local Reference Studio.zip") as previous:
    manifest = {}
    for name in files:
        manifest[name] = {
            "accepted": sorted({sha256((destination / name).read_bytes()).hexdigest(), sha256(previous.read(name)).hexdigest()}),
            "updated": sha256((source / name).read_bytes()).hexdigest(),
        }
package = outputs / "Composition References Update.zip"
with ZipFile(package, "w", ZIP_DEFLATED, compresslevel=6) as archive:
    archive.writestr("Apply Update.cmd", launcher.replace("\n", "\r\n"))
    archive.writestr("update-gallery.py", installer)
    archive.writestr("manifest.json", json.dumps(manifest, indent=2))
    for name in files:
        archive.write(source / name, "files/" + name)
with ZipFile(package) as archive:
    assert archive.testzip() is None
