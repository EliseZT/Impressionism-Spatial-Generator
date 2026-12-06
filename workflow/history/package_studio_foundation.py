from pathlib import Path
from hashlib import sha256
from shutil import copy2,copytree
from zipfile import ZipFile,ZIP_DEFLATED
import json
import sqlite3

work=Path("work")
studio=work/"studio-foundation"
original=Path("D:/桌面/skills/workflow demo/Local Reference Studio")
review=work/"studio-foundation-review"
out=Path("outputs/Collage Studio Foundation")
out.mkdir(exist_ok=True)
check=json.loads((review/"verification.json").read_text(encoding="utf8"))
seed=studio/"studio-data"
seed.mkdir(exist_ok=True)
with sqlite3.connect(work/"studio-foundation-testdata/studio.sqlite3") as db:
    saved=db.execute("SELECT record FROM projects WHERE id=?",(check["projectId"],)).fetchone()[0]
    project=json.loads(saved)
    assets=[(identity,row) for identity in check["layerIds"]
            for (row,) in db.execute("SELECT record FROM assets WHERE id=?",(identity,))]
assert len(assets)==6 and len(project["collage"]["layers"])==7
with sqlite3.connect(seed/"studio.sqlite3") as db:
    for table in ("assets","projects","drafts"):
        db.execute(f"CREATE TABLE IF NOT EXISTS {table}(id TEXT PRIMARY KEY,record TEXT NOT NULL)")
    db.executemany("INSERT OR REPLACE INTO assets VALUES (?,?)",assets)
    db.execute("INSERT OR REPLACE INTO projects VALUES (?,?)",(project["id"],saved))
    db.execute("PRAGMA user_version=1")
for identity,row in assets:
    copytree(work/"studio-foundation-testdata/assets"/identity,seed/"assets"/identity,dirs_exist_ok=True)
paths=[p.relative_to(studio) for p in studio.rglob("*") if p.is_file()
       and "__pycache__" not in p.parts and p.suffix not in {".pyc",".sqlite3-wal",".sqlite3-shm"}]
updates=[p.as_posix() for p in sorted(paths) if p.parts[0]!="studio-data" and
         (not (original/p).is_file() or sha256((studio/p).read_bytes()).digest()!=sha256((original/p).read_bytes()).digest())]
(out/"Update Files.json").write_text(json.dumps(updates,indent=2)+"\n",encoding="utf8")
for filename in ("Harbour Through a Painted Window.png","Harbour Spatial Render.png",
                 "Studio Page.png","Fragment Editor.png","Editable Harbour Collage.json","verification.json"):
    if (review/filename).is_file():copy2(review/filename,out/filename)
(out/"Harbour Project.json").write_text(json.dumps(project,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
with ZipFile(out/"Collage Studio Foundation.zip","w",ZIP_DEFLATED,compresslevel=4) as archive:
    archive.writestr("update-files.json",json.dumps(updates,indent=2))
    for file in sorted(paths):
        archive.write(studio/file,(Path("Studio")/file).as_posix())
    for name in ("Install Studio Update.cmd","install-update.py"):
        archive.write(work/name,name)
    for name in ("README.md","Harbour Through a Painted Window.png","Harbour Spatial Render.png","Fragment Editor.png","verification.json"):
        if (out/name).is_file():archive.write(out/name,"Review/"+name)
with ZipFile(out/"Collage Studio Foundation.zip") as archive:
    assert archive.testzip() is None
    assert "Studio/studio-data/studio.sqlite3" in archive.namelist()
    assert "Studio/dist/assets/studio-projects.js" in archive.namelist()
print(f"{len(paths)} files, {len(updates)} updated files, one sample project and {len(assets)} reusable sample assets")
