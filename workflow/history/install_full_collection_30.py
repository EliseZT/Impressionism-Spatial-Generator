from pathlib import Path
from hashlib import sha256
from shutil import copy2
from datetime import datetime
import json
import os
import sqlite3

work=Path("work/full-collection-30").resolve()
source=work/"studio-data"
home=Path("D:/桌面/skills/workflow demo")
studio=home/"Local Reference Studio"
target=studio/"studio-data"
export=home/"Studio Collection - 30 Collages"
batch="full-catalogue-collection-30/v1"
collection=json.loads((work/"protocol.json").read_text(encoding="utf8"))
verification=json.loads((work/"Results/verification-results.json").read_text(encoding="utf8"))
assert len(verification["cases"])==30 and all(r["status"]=="passed" for r in verification["cases"])
assert len(collection["sourceCutouts"])==sum(r["layers"] for r in verification["cases"])
export.mkdir(exist_ok=True)

def digest(path):
    return sha256(path.read_bytes()).digest()

def copy_safe(source,path):
    if path.exists():
        if not path.is_file() or digest(source)!=digest(path):
            raise ValueError("Preserved an existing different file: "+str(path))
        return
    path.parent.mkdir(parents=True,exist_ok=True)
    partial=path.with_name(path.name+".collection-stage")
    copy2(source,partial)
    os.replace(partial,path)

db=target/"studio.sqlite3"
with sqlite3.connect(source/"studio.sqlite3") as draft:
    assets={id:json.loads(raw) for id,raw in draft.execute("SELECT id,record FROM assets")}
    pending={id:json.loads(raw) for id,raw in draft.execute("SELECT id,record FROM projects")}
assert set(assets)==set(collection["sourceCutouts"])
assert len(pending)==30
for identity,project in pending.items():
    assert identity.startswith("project_full_collection_")
    assert project["preview"] and project["spatial"]["review"]["display"]=="artistic"
    project["importBatch"]=batch
    assert project["collage"]["layers"] and {layer["fragmentId"] for layer in project["collage"]["layers"]}<=set(assets)
backup=studio/("Collection 30 backup "+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
backup.mkdir()
with sqlite3.connect(db,timeout=20) as current,sqlite3.connect(backup/"studio.sqlite3") as safe:
    current.backup(safe)
with sqlite3.connect(db,timeout=20) as current:
    current.execute("BEGIN IMMEDIATE")
    counts={}
    for table,rows in (("assets",assets),("projects",pending)):
        count=0
        for identity,row in rows.items():
            found=current.execute(f"SELECT record FROM {table} WHERE id=?",(identity,)).fetchone()
            if found:
                before=json.loads(found[0])
                assert before.get("importBatch")==batch,(table,identity)
                continue
            if table=="assets":
                for name in ("mask.png","fragment.png","thumbnail.png"):
                    copy_safe(source/"assets"/identity/name,target/"assets"/identity/name)
            raw=json.dumps(row,ensure_ascii=False,allow_nan=False)
            current.execute(f"INSERT INTO {table} VALUES (?,?)",(identity,raw))
            count+=1
        counts[table]=count

for path in sorted((work/"Results").rglob("*")):
    if path.is_file() and "Diagnostics" not in path.relative_to(work/"Results").parts:
        copy_safe(path,export/path.relative_to(work/"Results"))

with sqlite3.connect(backup/"studio.sqlite3") as old,sqlite3.connect(db) as current:
    for table in ("assets","projects"):
        previous=dict(old.execute(f"SELECT id,record FROM {table}"))
        installed=dict(current.execute(f"SELECT id,record FROM {table}"))
        assert all(installed.get(identity)==raw for identity,raw in previous.items())
        assert len(installed)==len(previous)+counts[table]
assert len(list((export/"Collages").glob("*.png")))==len(list((export/"Renders").glob("*.png")))==30
print(f"Studio registered {counts['projects']} projects and {counts['assets']} cutouts. Verified 60 exported PNGs and preservation of existing records.")
print(backup.name)
