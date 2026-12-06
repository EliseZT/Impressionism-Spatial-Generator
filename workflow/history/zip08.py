from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
source=Path("work/phase08-site")
target=Path("outputs/inhabiting-perception-phase-08/website-source.zip")
with ZipFile(target,"w",compression=ZIP_DEFLATED,compresslevel=4) as archive:
    files=[source/"README.md",source/"prepare_data.py",source/"screen_audio_site.py",source/"prepare_studio.py",*sorted((source/"dist").rglob("*"))]
    for file in files:
        if file.is_file():
            archive.write(file, file.relative_to(source).as_posix())
with ZipFile(target) as archive:
    assert archive.testzip() is None
    assert {"dist/index.html","dist/archive/index.html","dist/atlas/index.html","dist/data/atlas.json"}<=set(archive.namelist())
    print(f"Portable source verified: {len(archive.namelist())} files, {target.stat().st_size} bytes")


