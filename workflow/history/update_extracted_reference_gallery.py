from pathlib import Path
from zipfile import ZipFile


out = Path("outputs/inhabiting-perception-reference-translation")
studio = out / "Local Reference Studio"
files = [
    "dist/studio/index.html",
    "dist/assets/composition-review.css",
    "dist/assets/studio-spatial.js",
    "spatial-src/composition-review.mjs",
]
with ZipFile(out / "Local Reference Studio.zip") as previous:
    for filename in files:
        target = studio / filename
        updated = (Path("work/phase08-site") / filename).read_bytes()
        if target.is_file() and target.read_bytes() in (previous.read(filename), updated):
            target.write_bytes(updated)
            print("Updated " + filename)
        else:
            print("Preserved local changes or missing file in " + filename)
