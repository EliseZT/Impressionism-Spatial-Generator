from argparse import ArgumentParser
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
from shutil import copy2
import sqlite3

parser=ArgumentParser()
parser.add_argument("--target",type=Path,default=Path("D:/桌面/skills/workflow demo/Local Reference Studio"))
args=parser.parse_args()
target=args.target.resolve()
package=Path(__file__).resolve().parent
source=package/"Studio"
backup=target/("Production backup "+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
if not (source/"dist/data/production-catalogue.json").is_file() or target==source.resolve():
    raise SystemExit("Extract the complete production package outside the installation folder first.")
updates=json.loads((package/"update-files.json").read_text(encoding="utf8"))
if not (target/"dist/studio/index.html").is_file():
    updates=[path.relative_to(source).as_posix() for path in source.rglob("*") if path.is_file()]
actual=0
for name in sorted(updates):
    src=(source/name).resolve()
    dest=(target/name).resolve()
    if not src.is_relative_to(source.resolve()) or not dest.is_relative_to(target):
        raise SystemExit(f"Unexpected file location: {name}")
    if dest.is_file():
        if sha256(dest.read_bytes()).digest()==sha256(src.read_bytes()).digest():
            continue
        old=backup/name
        old.parent.mkdir(parents=True,exist_ok=True)
        copy2(dest,old)
    dest.parent.mkdir(parents=True,exist_ok=True)
    staged=dest.with_name(dest.name+".production-stage")
    copy2(src,staged)
    staged.replace(dest)
    actual+=1

seed=package/"Validation Projects.json"
if seed.is_file():
    rows=json.loads(seed.read_text(encoding="utf8"))
    storage=target/"studio-data"
    storage.mkdir(exist_ok=True)
    database=storage/"studio.sqlite3"
    if database.is_file():
        backup.mkdir(exist_ok=True)
        with sqlite3.connect(database) as old,sqlite3.connect(backup/"studio.sqlite3") as dest:
            old.backup(dest)
    with sqlite3.connect(database) as db:
        db.execute("CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, record TEXT NOT NULL)")
        db.executemany("INSERT OR IGNORE INTO projects VALUES (?,?)",
                       [(row["id"],json.dumps(row,ensure_ascii=False,allow_nan=False)) for row in rows])
print(f"Installed {actual} production files. Existing projects and assets were kept.")
print("Start Studio.cmd opens the installed local website.")
